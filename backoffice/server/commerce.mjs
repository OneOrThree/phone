import { createHash } from "node:crypto";
import { ApprovalWorkflowStore } from "./approval-workflow.mjs";
import { requireValue } from "./store.mjs";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const id = /^[a-z0-9._-]{1,80}$/;
const integer = (x, min, max) => Number.isInteger(x) && x >= min && x <= max;
const date = (x) => typeof x === "string" && Number.isFinite(Date.parse(x));
const localCatalog = [
  ["cust.head.bear", "곰돌이 인형", "head", 450],
  ["cust.neck.bell", "버터 방울 목걸이", "neck", 90],
  ["cust.head.chick", "병아리 인형", "head", 180],
  ["cust.head.seal", "잠자는 물범 인형", "head", 900],
  ["strawberry-roof", "마을회관 딸기 테마", "building_theme", 450],
  ["christmas", "크리스마스 섬", "island_theme", 0],
  ["winter.lantern", "크리스마스 랜턴", "decor", 90],
  ["winter.gifts", "선물 상자 세트", "decor", 180],
  ["winter.snowcat", "눈고양이", "decor", 180],
  ["winter.tree", "미니 크리스마스 트리", "decor", 450],
].map(([id, title, kind, fish], i) => ({
  id,
  title,
  kind,
  fish,
  rank: i + 1,
  owner_type: kind === "building_theme" ? "island" : "user",
}));
const defaults = {
  attendance: true,
  slots: [20, 20, 30, 30, 40, 40, 60],
  items: Array(7).fill(""),
  starts: "",
  ends: "",
  ads: true,
  adFish: 30,
  limit: 5,
  cooldown: 5,
  products: localCatalog.map(({ id, fish, rank, owner_type }) => ({
    id,
    fish,
    rank,
    won:
      owner_type === "user" && id !== "christmas" && !id.startsWith("winter.")
        ? { 90: 900, 180: 1500, 450: 2900, 900: 4900, 1800: 7900 }[fish]
        : 0,
    discount: 0,
    ad: true,
    hidden: false,
    starts: "",
    ends: "",
  })),
};

export function validateCommerce(c) {
  requireValue(
    c && ["policy", "refund", "retry"].includes(c.action),
    "작업을 확인하세요.",
  );
  if (c.action !== "policy") {
    requireValue(
      uuid.test(c.orderId) &&
        typeof c.reason === "string" &&
        c.reason.trim() &&
        c.reason.length <= 200,
      "주문 번호와 사유를 확인하세요.",
    );
    return { action: c.action, orderId: c.orderId, reason: c.reason.trim() };
  }
  const p = c.policy;
  requireValue(
    p && date(c.until) && integer(c.catalogVersion, 0, Number.MAX_SAFE_INTEGER),
    "시즌 종료 시각과 상품 버전을 확인하세요.",
  );
  requireValue(
    typeof p.attendance === "boolean" &&
      typeof p.ads === "boolean" &&
      Array.isArray(p.slots) &&
      p.slots.length === 7 &&
      p.slots.every((x) => integer(x, 1, 100)) &&
      Array.isArray(p.items) &&
      p.items.length === 7 &&
      p.items.every((x) => typeof x === "string" && (!x || id.test(x))),
    "7일치 보상을 확인하세요. 물고기는 1~100마리입니다.",
  );
  requireValue(
    [p.starts, p.ends].every((x) => x === "" || date(x)) &&
      (!p.starts || !p.ends || Date.parse(p.starts) < Date.parse(p.ends)),
    "출석 종료 시각은 시작 이후여야 합니다.",
  );
  requireValue(
    integer(p.adFish, 1, 100) &&
      integer(p.limit, 1, 30) &&
      integer(p.cooldown, 0, 1440),
    "광고 보상 1~100마리, 하루 1~30회, 대기 0~1440분 범위로 입력하세요.",
  );
  requireValue(
    Array.isArray(p.products) &&
      p.products.length <= 500 &&
      p.products.every(
        (x) =>
          x &&
          id.test(x.id) &&
          typeof x.ad === "boolean" &&
          typeof x.hidden === "boolean" &&
          (x.starts === "" || date(x.starts)) &&
          (x.ends === "" || date(x.ends)) &&
          (!x.starts || !x.ends || Date.parse(x.starts) < Date.parse(x.ends)) &&
          integer(x.fish, 0, 1000000) &&
          integer(x.won, 0, 10000000) &&
          integer(x.rank, 1, 1000000) &&
          integer(x.discount, 0, 99),
      ) &&
      new Set(p.products.map((x) => x.id)).size === p.products.length,
    "상품 ID, 가격, 순서와 할인율(0~99)을 확인하세요.",
  );
  const {
    attendance,
    slots,
    items,
    starts,
    ends,
    ads,
    adFish,
    limit,
    cooldown,
  } = p;
  return {
    action: "policy",
    catalogVersion: c.catalogVersion,
    until: c.until,
    policy: {
      attendance,
      slots,
      items,
      starts,
      ends,
      ads,
      adFish,
      limit,
      cooldown,
      products: p.products.map(
        ({ id, fish, won, rank, discount, ad, hidden, starts, ends }) => ({
          id,
          fish,
          won,
          rank,
          discount,
          ad,
          hidden,
          starts,
          ends,
        }),
      ),
    },
  };
}

export class CommerceStore extends ApprovalWorkflowStore {
  constructor(store) {
    super(store, {
      prefix: "commerce",
      noun: "운영 변경안",
      verb: "발행",
      run: "publishing",
      done: "published",
      idName: "publicationId",
      content: (item) => validateCommerce(item.change),
      digest: (value) =>
        createHash("sha256").update(JSON.stringify(value)).digest("hex"),
      request: (item, approvalId, content) => ({
        approvalId,
        expectedRevision: item.expectedRevision,
        document: JSON.stringify(content),
      }),
      matches: (a, r) =>
        a.approvalId === r.approvalId && a.document === r.document,
    });
  }
  local() {
    const latest = this.list()
      .filter((x) => x.status === "published" && x.change.action === "policy")
      .sort((a, b) => b.expectedRevision - a.expectedRevision)[0];
    return {
      revision: latest?.receipt.revision ?? 1,
      policy: latest?.change.policy ?? defaults,
      until: latest?.change.until ?? "2027-01-20T15:00:00Z",
      catalogVersion: 1,
      catalog: localCatalog,
      stats: [],
      economy: [],
      orders: [],
      history: [],
    };
  }
  async handle({ url, method, input, actor, operator, upstream, local, lock }) {
    const call = (verb, path, body, key) =>
      upstream.dataCall(verb, "commerce" + path, actor, operator, body, key);
    const path = url.pathname.slice("/api/commerce".length);
    if (!path && method === "GET") {
      const user = url.searchParams.get("user");
      requireValue(!user || uuid.test(user), "사용자 UUID를 확인하세요.");
      const state = local
        ? this.local()
        : await call("GET", user ? "?user=" + user : "");
      return { ...state, drafts: this.list() };
    }
    requireValue(method === "POST", "허용되지 않은 요청입니다.", 405);
    if (path === "/drafts") {
      requireValue(
        integer(input.expectedRevision, 1, Number.MAX_SAFE_INTEGER),
        "현재 버전을 확인하세요.",
      );
      const change = validateCommerce(input.change);
      requireValue(
        !local || change.action === "policy",
        "로컬에서는 실제 주문을 처리할 수 없습니다.",
      );
      return this.insert(
        { expectedRevision: input.expectedRevision, change },
        actor,
      );
    }
    const match = path.match(
      /^\/drafts\/([a-f0-9-]+)\/(review|approve|publish|cancel)$/,
    );
    requireValue(match, "없는 작업입니다.", 404);
    const [, id, action] = match,
      rev = input.revision;
    return lock(id, async () => {
      if (action === "cancel") {
        const approval = this.changeRequest(id, rev);
        if (approval && !local) await call("DELETE", "/approvals/" + approval);
        return this.cancel(id, rev, actor);
      }
      if (action === "review") return this.transition(id, rev, actor, "review");
      if (action === "approve") {
        const req = this.beginApproval(id, rev, actor);
        try {
          const response = local
            ? {
                ...req,
                approvedBy: actor,
                approvedAt: new Date().toISOString(),
              }
            : await call(
                "POST",
                "/approvals/" + req.approvalId,
                req,
                req.approvalId,
              );
          return this.transition(id, rev, actor, "approve", response);
        } catch (err) {
          return this.failApproval(id, err);
        }
      }
      const item = this.transition(id, rev, actor, "run");
      const { publicationId, approvalId, expectedRevision } = item;
      try {
        if (local && expectedRevision !== this.local().revision)
          throw Object.assign(
            new Error("최신 설정을 기준으로 다시 작성하세요."),
            { definite: true },
          );
        const receipt = local
          ? {
              publicationId,
              approvalId,
              revision: expectedRevision + 1,
              local: true,
            }
          : await call(
              "PUT",
              "/publications/" + publicationId,
              {
                approvalId,
                expectedRevision,
                document: JSON.stringify(item.approvedContent),
              },
              publicationId,
            );
        requireValue(
          receipt?.publicationId === publicationId &&
            receipt.approvalId === approvalId &&
            receipt.revision === expectedRevision + 1,
          "발행 결과를 재확인하세요.",
          502,
        );
        return this.finish(id, receipt);
      } catch (err) {
        return this.finish(id, null, err);
      }
    });
  }
}
