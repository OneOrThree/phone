import test from "node:test";
import assert from "node:assert/strict";
import { Store } from "../server/store.mjs";
import { CommerceStore } from "../server/commerce.mjs";

test("보상 변경은 별도 운영자가 발행한 뒤 적용되고 지급 범위를 검증한다", async () => {
  const store = new CommerceStore(new Store(":memory:"));
  const run = (path = "", input, actor = "member-1") =>
    store.handle({
      url: new URL("http://localhost/api/commerce" + path),
      method: input ? "POST" : "GET",
      input,
      actor,
      local: true,
      lock: (_, fn) => fn(),
    });
  const { policy, until, catalogVersion } = await run();
  assert.equal(policy.adFish, 30);
  const change = {
    action: "policy",
    policy: { ...policy, limit: 2 },
    until,
    catalogVersion,
  };
  await assert.rejects(
    run("/drafts", {
      expectedRevision: 1,
      change: { ...change, policy: { ...policy, limit: 0 } },
    }),
  );
  let draft = await run("/drafts", { expectedRevision: 1, change });
  const action = (verb, actor) =>
    run(
      "/drafts/" + draft.id + "/" + verb,
      { revision: draft.revision },
      actor,
    );
  draft = await action("review");
  draft = await action("approve");
  assert.equal((await run()).policy.limit, 5);
  await assert.rejects(action("publish"));
  await action("publish", "member-2");
  assert.equal((await run()).policy.limit, 2);
});

test("상품의 공개 여부와 판매 기간을 승인 문서에 보존한다", async () => {
  const store = new CommerceStore(new Store(":memory:"));
  const { policy, until, catalogVersion } = store.local();
  const product = {
    id: "cust.head.bear",
    fish: 50,
    won: 1500,
    rank: 1,
    discount: 10,
    ad: true,
    hidden: false,
    starts: "2026-12-01T00:00:00Z",
    ends: until,
  };
  const change = {
    action: "policy",
    policy: { ...policy, products: [product] },
    until,
    catalogVersion,
  };
  const create = () =>
    store.handle({
      url: new URL("http://localhost/api/commerce/drafts"),
      method: "POST",
      input: { expectedRevision: 1, change },
      actor: "member-1",
      local: true,
    });
  assert.deepEqual((await create()).change.policy.products, [product]);
  product.starts = until;
  await assert.rejects(create());
});
