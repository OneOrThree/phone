import { AdAlerts } from "./AdAlerts";
import { AdEconomics } from "./AdRevenuePanel";
import { dailyCapacity } from "./adEconomics";
import { useEffect, useState } from "react";
import { ApiError, request } from "./api";
import type { Session } from "./types";
import "./commerce.css";

type Price = {
  id: string;
  fish: number;
  won: number;
  rank: number;
  discount: number;
  ad: boolean;
  hidden: boolean;
  starts: string;
  ends: string;
};
type Product = {
  id: string;
  title: string;
  kind: string;
  fish: number | null;
  rank: number;
  owner_type: string;
};
type Policy = {
  attendance: boolean;
  starts: string;
  ends: string;
  slots: number[];
  items: string[];
  ads: boolean;
  limit: number;
  cooldown: number;
  adFish: number;
  products: Price[];
};
type Change =
  | { action: "policy"; policy: Policy; until: string; catalogVersion: number }
  | { action: "retry" | "refund"; orderId: string; reason: string };
type Draft = {
  id: string;
  revision: number;
  expectedRevision: number;
  change: Change;
  status: string;
  approvedBy?: string;
  error?: string;
  audit: { actor: string; at: string; action: string }[];
};
type Order = {
  id: string;
  user_id: string;
  amount: number;
  product_id: string;
  paid_at: string | null;
  compensation_required?: boolean;
  refunded_at: string | null;
  created_at: string;
  action: string | null;
  status: string | null;
};
type View = {
  revision: number;
  policy: Policy;
  until: string;
  catalogVersion: number;
  catalog: Product[];
  drafts: Draft[];
  orders: Order[];
  history: {
    user_id: string;
    reward_day: string;
    source: string;
    amount: number;
    item_id?: string;
    credited_island?: string;
  }[];
  purchasesBySize?: { residents: number; islands: number; orders: number }[];
  economy: {
    day: string;
    earned: number;
    spent: number;
    visits: number;
    viewers: number;
    grants: number;
  }[];
  stats: {
    day: string;
    source: string;
    total: number;
    users: number;
    fish: number;
  }[];
};
const labels: Record<string, string> = {
  draft: "작성 중",
  review: "검토 대기",
  approved: "승인 완료",
  published: "발행 완료",
  failed: "발행 실패",
  cancelled: "철회",
  approval_uncertain: "승인 재확인",
  uncertain: "발행 재확인",
  approve: "승인",
  publish: "발행",
  cancel: "철회",
  refund: "환불",
  retry: "미지급 재처리",
  policy: "정책 변경",
  create: "작성",
  run: "실행",
  approving: "승인 중",
  publishing: "발행 중",
};
const tabs = [
  "출석 보상",
  "광고 보상",
  "상점 상품",
  "주문·지급 이력",
  "변경안",
  "수익 알림",
];
const kst = (s: string) =>
  s ? new Date(Date.parse(s) + 32400000).toISOString().slice(0, 16) : "";
const utc = (s: string) => (s ? new Date(s + "+09:00").toISOString() : "");
const priceFor = (policy: Policy, p: Product) =>
  policy.products.find((row) => row.id === p.id) ?? {
    id: p.id,
    fish: p.fish ?? 0,
    rank: p.rank,
    won: 0,
    discount: 0,
    ad: true,
    hidden: false,
    starts: "",
    ends: "",
  };
const sold = (price: number, discount: number) =>
  price ? Math.max(1, Math.floor((price * (100 - discount)) / 100)) : 0;
function Amount({
  title,
  value,
  onChange,
  min = 0,
  max,
  disabled = false,
}: {
  title: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max: number;
  disabled?: boolean;
}) {
  return (
    <label>
      {title}
      <input
        type="number"
        disabled={disabled}
        min={min}
        max={max}
        value={Number.isNaN(value) ? "" : value}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    </label>
  );
}
function PickDate({
  title,
  value,
  onChange,
}: {
  title: string;
  value: string;
  onChange: (d: string) => void;
}) {
  return (
    <label>
      {title}
      <input
        type="datetime-local"
        value={kst(value)}
        onChange={(e) => onChange(utc(e.target.value))}
      />
    </label>
  );
}
export function CommercePanel({
  session,
  onDirtyChange,
  onUnauthorized,
}: {
  session: Session;
  onDirtyChange: (x: boolean) => void;
  onUnauthorized: () => void;
}) {
  const [view, setView] = useState<View>(),
    [p, set] = useState<Policy>(),
    [until, setUntil] = useState(""),
    [tab, select] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [user, filter] = useState(""),
    [search, find] = useState("");
  const dirty =
    !!view &&
    (JSON.stringify(p) !== JSON.stringify(view.policy) || until !== view.until);
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);
  async function run(path = "", body?: unknown) {
    if (busy) return;
    wait(true);
    fail("");
    try {
      if (path) {
        const result = await request<Draft>("/api/commerce/" + path, {
          method: "POST",
          body,
          csrfToken: session.csrfToken,
        });
        if (result.error) fail(result.error);
        select(4);
      }
      const data = await request<View>(
        "/api/commerce" +
          (user.trim() ? "?user=" + encodeURIComponent(user.trim()) : ""),
      );
      setView(data);
      set(data.policy);
      setUntil(data.until);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) onUnauthorized();
      else fail(e instanceof Error ? e.message : "요청 실패");
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void run();
  }, []);
  const reload = () => {
    if (!dirty || confirm("작성 중인 변경을 버리고 다시 불러올까요?"))
      void run();
  };
  if (!view || !p)
    return (
      <section className="policy-card">
        {error || "설정을 불러오는 중입니다."}
        <button className="button secondary" onClick={reload}>
          다시 불러오기
        </button>
      </section>
    );
  const update = (patch: Partial<Policy>) => set({ ...p, ...patch });
  const create = (change: Change) =>
    run("drafts", { expectedRevision: view.revision, change });
  const title = (id: string) =>
    view.catalog.find((x) => x.id === id)?.title ?? id;
  function summary(c: Change) {
    if (c.action !== "policy")
      return (
        <p>
          {c.orderId} · {c.reason}
        </p>
      );
    const v = c.policy;
    return (
      <>
        <p>
          출석 {v.attendance ? "사용" : "중지"} ·{" "}
          {kst(v.starts) || "시작 제한 없음"} ~ {kst(v.ends) || "상시"} ·{" "}
          {v.slots
            .map((n, i) => n + (v.items[i] ? " + " + title(v.items[i]) : ""))
            .join(" / ")}
        </p>
        <p>
          광고 {v.ads ? "사용" : "중지"} · {v.adFish}마리 × {v.limit}회 · 대기{" "}
          {v.cooldown}분 · 시즌 종료 {kst(c.until)}
        </p>
        {v.products.map((x) => (
          <p key={x.id}>
            {title(x.id)} · {x.fish}마리 / {x.won}원 · {x.discount}% 할인 · 순서{" "}
            {x.rank} · {x.hidden ? "비공개" : "공개"} ·{" "}
            {kst(x.starts) || "시작 제한 없음"} ~ {kst(x.ends) || "상시"} · 광고{" "}
            {x.ad ? "표시" : "숨김"}
          </p>
        ))}
      </>
    );
  }
  return (
    <div className="policy-workspace commerce">
      <header className="workspace-header">
        <div>
          <h1>보상·상점 관리</h1>
          <p>
            적용 버전 {view.revision} · 한국 시간 기준 ·{" "}
            {session.mode === "local"
              ? "로컬 모의 데이터"
              : "연결 환경 " + session.environment}
          </p>
        </div>
        <div className="action-buttons">
          <button className="button secondary" disabled={busy} onClick={reload}>
            새로고침
          </button>
          <button
            className="button primary"
            disabled={!dirty || busy}
            onClick={() =>
              create({
                action: "policy",
                policy: p,
                until,
                catalogVersion: view.catalogVersion,
              })
            }
          >
            변경안 저장
          </button>
        </div>
      </header>
      <div className="view-switch">
        {tabs.map((name, i) => (
          <button
            className={tab === i ? "active" : ""}
            key={name}
            aria-pressed={tab === i}
            onClick={() => select(i)}
          >
            {name}
          </button>
        ))}
      </div>
      {error && (
        <p className="error-banner" role="alert">
          {error}
        </p>
      )}
      {dirty && (
        <p className="callout">
          저장 전입니다. 보상·상점 정책은 승인 후 다른 운영자가 발행할 때
          적용됩니다.
        </p>
      )}
      <fieldset disabled={busy}>
        {tab === 5 && <AdAlerts csrfToken={session.csrfToken} />}
        {tab === 0 && (
          <>
            <section className="policy-card">
              <div className="section-heading">
                <h2>주간 출석판</h2>
                <label>
                  <input
                    type="checkbox"
                    checked={p.attendance}
                    onChange={(e) => update({ attendance: e.target.checked })}
                  />{" "}
                  출석 사용
                </label>
              </div>
              <p>
                매일 오전 9시에 갱신 · 일요일 새 출석판 · 빈 날짜는 제한 없음
              </p>
              <div className="co-row">
                <PickDate
                  title="시작"
                  value={p.starts}
                  onChange={(starts) => update({ starts })}
                />
                <PickDate
                  title="종료 (해당 시각 제외)"
                  value={p.ends}
                  onChange={(ends) => update({ ends })}
                />
              </div>
              <div className="co-week">
                {p.slots.map((n, i) => (
                  <div key={i}>
                    <strong>{i + 1}일차</strong>
                    <Amount
                      title="물고기"
                      value={n}
                      min={1}
                      max={100}
                      onChange={(value) =>
                        update({
                          slots: p.slots.map((v, j) => (i === j ? value : v)),
                        })
                      }
                    />
                    <label>
                      추가 아이템
                      <select
                        value={p.items[i]}
                        onChange={(e) =>
                          update({
                            items: p.items.map((v, j) =>
                              i === j ? e.target.value : v,
                            ),
                          })
                        }
                      >
                        <option value="">없음</option>
                        {view.catalog
                          .filter((x) => ["head", "neck"].includes(x.kind))
                          .map((x) => (
                            <option value={x.id} key={x.id}>
                              {x.title}
                            </option>
                          ))}
                      </select>
                    </label>
                  </div>
                ))}
              </div>
              <p>
                아이템은 개인에게 지급하며 이미 가진 아이템은 중복 지급하지
                않습니다.
              </p>
            </section>
            <section className="policy-card">
              <h2>출석판 미리보기</h2>
              <div className="co-preview">
                {p.slots.map((n, i) => (
                  <div key={i}>
                    {i + 1}일차<strong>+{n || 0}마리</strong>
                    {title(p.items[i])}
                  </div>
                ))}
              </div>
              <p>
                7일 모두 출석하면 물고기{" "}
                {p.slots.reduce((a, x) => a + (x || 0), 0)}마리
              </p>
            </section>
          </>
        )}
        <div hidden={tab !== 1}>
          <section className="policy-card">
            <div className="section-heading">
              <h2>보상형 광고</h2>
              <label>
                <input
                  type="checkbox"
                  checked={p.ads}
                  onChange={(e) => update({ ads: e.target.checked })}
                />{" "}
                광고 사용
              </label>
            </div>
            <div className="co-row">
              <Amount
                title="한 편당 물고기"
                min={1}
                max={100}
                value={p.adFish}
                onChange={(adFish) => update({ adFish })}
              />
              <Amount
                title="하루 최대 횟수"
                min={1}
                max={30}
                value={p.limit}
                onChange={(limit) => update({ limit })}
              />
              <Amount
                title="대기 시간 (분)"
                max={1440}
                value={p.cooldown}
                onChange={(cooldown) => update({ cooldown })}
              />
            </div>
            <p>
              일반 광고만 보면 하루 최대{" "}
              {p.ads ? dailyCapacity(p.limit, p.cooldown) * p.adFish : 0}
              마리입니다. 출석 광고는 같은 한도를 쓰며 오늘 출석 보상과 일반
              광고 보상 중 큰 금액을 한 번 더 지급합니다. 추가 아이템은 중복
              지급하지 않습니다.
            </p>
            <p>
              매일 출석하고 한도를 모두 쓸 때 7일간 최대{" "}
              <b>
                {(p.attendance ? p.slots.reduce((n, x) => n + x, 0) : 0) +
                  (p.ads
                    ? dailyCapacity(p.limit, p.cooldown) * p.adFish * 7
                    : 0) +
                  (p.ads && p.attendance
                    ? p.slots.reduce((n, x) => n + Math.max(0, x - p.adFish), 0)
                    : 0)}
                마리
              </b>{" "}
              · 운영 기간 전체가 활성화된 경우입니다.
            </p>
          </section>
          <AdEconomics
            csrfToken={
              session.mode === "connected" ? session.csrfToken : undefined
            }
            fish={p.adFish}
            limit={p.limit}
            cooldown={p.cooldown}
            enabled={p.ads}
            reported={view.stats
              .filter((r) => r.source === "AD")
              .reduce((sum, r) => sum + Number(r.total), 0)}
          />
          <section className="policy-card">
            <h2>최근 14일 광고 참여와 섬 통장</h2>
            <p>
              한국 시각 오전 9시 기준으로 갱신합니다. 참여율은 당일 보상판을
              조회한 계정 중 광고 보상을 받은 비율입니다. 적립·지출에는 집중과
              상점 등 섬 통장의 모든 거래가 포함됩니다.
            </p>
            {!!view.purchasesBySize?.length && (
              <details>
                <summary>현재 주민 수별 개인 상품 구매 · 최근 14일</summary>
                <p>
                  섬 통장 물고기로 구매한 건만 집계합니다. 섬 구성은 조회 시점
                  기준입니다.
                </p>
                {view.purchasesBySize.map((row) => (
                  <p key={row.residents}>
                    {row.residents}인 섬 {row.islands}개 · {row.orders}건 · 섬당
                    하루 {(row.orders / row.islands / 14).toFixed(2)}건
                  </p>
                ))}
              </details>
            )}
            {view.economy?.length > 0 && (
              <div style={{ overflowX: "auto" }}>
                <table className="co-performance">
                  <thead>
                    <tr>
                      {[
                        "날짜 (UTC)",
                        "보상판 조회",
                        "광고 참여율",
                        "참여자당 지급",
                        "적립",
                        "지출",
                        "순증감",
                      ].map((label) => (
                        <th key={label}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {view.economy.map((d) => (
                      <tr key={d.day}>
                        <td>{d.day}</td>
                        <td>{d.visits}명</td>
                        <td>
                          {d.visits
                            ? ((d.viewers / d.visits) * 100).toFixed(1) + "%"
                            : "—"}
                        </td>
                        <td>
                          {d.viewers
                            ? (d.grants / d.viewers).toFixed(1) + "회"
                            : "—"}
                        </td>
                        <td>{d.earned.toLocaleString()}</td>
                        <td>{d.spent.toLocaleString()}</td>
                        <td>{(d.earned - d.spent).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <h3>광고 보상 지급 내역</h3>
            {!view.stats.some((r) => r.source === "AD") && (
              <p>지급 내역이 없습니다.</p>
            )}
            {view.stats
              .filter((r) => r.source === "AD")
              .map((r) => (
                <p key={r.day}>
                  {r.day} · {r.users}명 · {r.total}건 · {r.fish}마리
                </p>
              ))}
          </section>
        </div>
        {tab === 2 && (
          <section className="policy-card">
            <h2>판매 설정</h2>
            <div className="co-row">
              <PickDate
                title="크리스마스 섬 광고 획득·장식 판매 종료 (해당 시각 제외)"
                value={until}
                onChange={setUntil}
              />
              <label>
                상품 검색
                <input
                  type="search"
                  placeholder="상품명 또는 ID"
                  value={search}
                  onChange={(e) => find(e.target.value)}
                />
              </label>
            </div>
            <p>
              0은 해당 결제 수단을 끕니다. 처음 수정하기 전의 원화 가격은 서버
              기본 설정을 따릅니다. 크리스마스 섬은 광고 2편으로 받고, 한정
              장식은 물고기로만 구매합니다.
            </p>
            {view.catalog
              .filter((x) =>
                (x.title + x.id)
                  .toLowerCase()
                  .includes(search.trim().toLowerCase()),
              )
              .map((a) => {
                const theme = a.id === "christmas";
                const decoration = a.id.startsWith("winter.");
                const row = priceFor(p, a);
                const patch = (change: Partial<Price>) =>
                  update({
                    products: [
                      ...p.products.filter((v) => v.id !== a.id),
                      { ...row, ...change },
                    ].sort((a, b) => a.id.localeCompare(b.id)),
                  });
                return (
                  <article key={a.id} className="co-product">
                    <div>
                      <strong>{a.title}</strong>
                      <small>{a.id}</small>
                      <label>
                        <input
                          type="checkbox"
                          checked={!row.hidden}
                          onChange={(e) => patch({ hidden: !e.target.checked })}
                        />{" "}
                        상점 공개
                      </label>
                    </div>
                    {!theme && (
                      <Amount
                        title="물고기"
                        value={row.fish}
                        max={1000000}
                        onChange={(fish) => patch({ fish })}
                      />
                    )}
                    {!theme && !decoration && (
                      <Amount
                        title="원화"
                        disabled={a.owner_type !== "user"}
                        value={row.won}
                        max={10000000}
                        onChange={(won) => patch({ won })}
                      />
                    )}
                    {!theme && (
                      <Amount
                        title="할인 %"
                        value={row.discount}
                        max={99}
                        onChange={(discount) => patch({ discount })}
                      />
                    )}
                    <Amount
                      title="노출 순서"
                      min={1}
                      max={1000000}
                      value={row.rank}
                      disabled={theme || decoration}
                      onChange={(rank) => patch({ rank })}
                    />
                    <label>
                      <input
                        type="checkbox"
                        disabled={decoration}
                        checked={row.ad && !decoration}
                        onChange={(e) => patch({ ad: e.target.checked })}
                      />{" "}
                      광고
                    </label>
                    <small>
                      {theme ? (
                        p.ads && row.ad ? (
                          "광고 2편 · 영구 소장"
                        ) : (
                          "광고 획득 중지"
                        )
                      ) : (
                        <>
                          {sold(row.fish, row.discount)}마리
                          {!decoration && (
                            <> · {sold(row.won, row.discount)}원</>
                          )}
                        </>
                      )}
                      {!theme && row.fish > 0 && p.ads && p.adFish > 0 && (
                        <small>
                          광고{" "}
                          {Math.ceil(sold(row.fish, row.discount) / p.adFish)}편
                          · 혼자 최소{" "}
                          {Math.ceil(
                            sold(row.fish, row.discount) /
                              p.adFish /
                              dailyCapacity(p.limit, p.cooldown),
                          )}
                          일 · 4명이 공동 적립하면 최소{" "}
                          {Math.ceil(
                            sold(row.fish, row.discount) /
                              (4 *
                                p.adFish *
                                dailyCapacity(p.limit, p.cooldown)),
                          )}
                          일
                        </small>
                      )}
                    </small>
                    <details style={{ gridColumn: "1 / -1" }}>
                      <summary>
                        판매 기간 · {kst(row.starts) || "시작 제한 없음"} ~{" "}
                        {kst(row.ends) || "종료 제한 없음"} (KST)
                      </summary>
                      <div className="co-row">
                        <PickDate
                          title="판매 시작"
                          value={row.starts}
                          onChange={(starts) => patch({ starts })}
                        />
                        <PickDate
                          title="판매 종료 (해당 시각 제외)"
                          value={row.ends}
                          onChange={(ends) => patch({ ends })}
                        />
                      </div>
                    </details>
                  </article>
                );
              })}
          </section>
        )}
        {tab === 3 && (
          <section className="policy-card">
            <div className="co-row">
              <label>
                사용자 UUID
                <input
                  value={user}
                  onChange={(e) => filter(e.target.value)}
                  placeholder="비우면 전체 조회"
                />
              </label>
              <button className="button secondary" onClick={reload}>
                조회
              </button>
            </div>
            <h2>카드 주문 · 최근 100건</h2>
            {!view.orders.length && <p>주문이 없습니다.</p>}
            {view.orders.map((o) => (
              <article key={o.id}>
                <strong>
                  {title(o.product_id)} · {o.amount.toLocaleString()}원
                </strong>{" "}
                {o.refunded_at
                  ? "환불 완료"
                  : o.compensation_required
                    ? "상품 미지급 · 전액 취소 필요"
                    : o.paid_at
                      ? "결제 완료"
                      : "승인 확인 필요"}
                <small>
                  {kst(o.created_at)} · {o.user_id} · {o.id}
                </small>
                {o.status && (
                  <span>
                    {labels[o.action!]} ·{" "}
                    {o.status === "requested"
                      ? "처리 대기"
                      : o.status === "completed"
                        ? "완료"
                        : "확인 필요"}
                  </span>
                )}
                {!o.refunded_at && o.status !== "requested" && (
                  <button
                    className="button secondary"
                    disabled={dirty}
                    onClick={() => {
                      const reason = prompt(
                        "처리 사유를 입력하세요. 승인 후 발행하면 처리 요청이 등록됩니다.",
                      );
                      if (reason)
                        void create({
                          action: o.paid_at ? "refund" : "retry",
                          orderId: o.id,
                          reason,
                        });
                    }}
                  >
                    {o.paid_at ? "환불 요청" : "미지급 재처리 요청"}
                  </button>
                )}
              </article>
            ))}
            <h2>보상 지급 · 최근 100건</h2>
            {!view.history.length && <p>지급 내역이 없습니다.</p>}
            {view.history.map((r, i) => (
              <article key={i}>
                {r.reward_day} · {r.source === "AD" ? "광고" : "출석"} ·{" "}
                {r.amount}마리 {r.item_id && title(r.item_id)} ·{" "}
                {r.credited_island ? "지급" : "보관"}
                <small>{r.user_id}</small>
              </article>
            ))}
          </section>
        )}
        {tab === 4 && (
          <section className="policy-card">
            <h2>변경안과 처리 기록</h2>
            <p>
              승인자와 발행자는 달라야 합니다. 수정이 필요하면 철회 후 새
              변경안을 작성하세요.
            </p>
            {!view.drafts.length && <p>저장된 변경안이 없습니다.</p>}
            {view.drafts.map((d) => (
              <article key={d.id}>
                <strong>
                  {labels[d.change.action]} · {labels[d.status]} · 기준 버전{" "}
                  {d.expectedRevision}
                </strong>
                {summary(d.change)}
                <small>
                  {d.audit
                    .map(
                      (a) =>
                        kst(a.at) +
                        " " +
                        a.actor +
                        " " +
                        (labels[a.action] ?? a.action),
                    )
                    .join(" → ")}
                </small>
                {d.error && <p role="alert">{d.error}</p>}
                <div className="action-buttons">
                  {(
                    {
                      draft: ["review", "cancel"],
                      review: ["approve", "cancel"],
                      approved: ["publish", "cancel"],
                      uncertain: ["publish"],
                      approval_uncertain: ["approve", "cancel"],
                      failed: ["cancel"],
                    } as Record<string, string[]>
                  )[d.status]?.map((a) => (
                    <button
                      className={
                        "button " + (a === "cancel" ? "secondary" : "primary")
                      }
                      disabled={
                        dirty ||
                        (a === "publish" && session.actor === d.approvedBy)
                      }
                      key={a}
                      onClick={() => {
                        if (confirm(labels[a] + " 작업을 진행할까요?"))
                          void run("drafts/" + d.id + "/" + a, {
                            revision: d.revision,
                          });
                      }}
                    >
                      {a === "review" ? "검토 요청" : labels[a]}
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </section>
        )}
      </fieldset>
    </div>
  );
}
