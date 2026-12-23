import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { adAlerts } from "../server/ad-alerts.mjs";

function setup(t, override = {}) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const calls = [],
    events = [];
  let now = Date.parse("2026-12-23T23:55:00+09:00");
  const options = {
    db,
    webhook: "https://discord.com/api/webhooks/123/fake",
    clock: () => now,
    read: async (_, since) => events.filter((r) => r.at >= since),
    post: async (_, req) => {
      calls.push(JSON.parse(req.body));
      return { ok: true };
    },
    ...override,
  };
  const alerts = adAlerts(options);
  return {
    alerts,
    calls,
    options,
    advance: (ms) => (now += ms),
    enable: (patch = {}) =>
      alerts.configure(
        { ...alerts.view(), enabled: true, ...patch },
        "member-1",
      ),
    add: (micros = 10000) =>
      events.push({
        at: now * 1000,
        id: "attempt-" + events.length,
        platform: "ios",
        micros,
        currency: "USD",
        fish: 30,
      }),
  };
}

test("웹훅 미설정 또는 다른 호스트는 발송 불가", async (t) => {
  const { enable, alerts, calls } = setup(t, {
    webhook: "https://example.com/123",
  });
  assert.throws(() => enable());
  await alerts.tick();
  assert.deepEqual(calls, []);
});
test("중복 조회와 재시작 뒤에도 1회 발송하고 개인 정보는 포함하지 않는다", async (t) => {
  const { enable, alerts, calls, options, add } = setup(t);
  enable();
  add();
  await alerts.tick();
  await adAlerts(options).tick();
  assert.equal(calls.length, 1);
  assert.match(calls[0].content, /14원/);
  assert.match(calls[0].content, /30마리/);
  assert.deepEqual(calls[0].allowed_mentions, { parse: [] });
  assert.doesNotMatch(
    JSON.stringify([calls, alerts.view()]),
    /member-1|attempt-|fake/,
  );
});
test("누적 간격을 넘을 때만 알리고 자정 뒤 전날을 요약한다", async (t) => {
  const { enable, alerts, calls, add, advance } = setup(t);
  enable({ mode: "threshold", threshold: 20 });
  add();
  await alerts.tick();
  assert.equal(calls.length, 0);
  advance(11000);
  add();
  await alerts.tick();
  assert.match(calls[0].content, /20원 달성/);
  advance(360000);
  await alerts.tick();
  assert.match(calls[1].content, /2026-12-23.*일일 집계/);
  assert.match(calls[1].content, /28원/);
});
test("Discord 요청 제한은 대기하고 결과 불명은 재발송하지 않는다", async (t) => {
  let attempts = 0;
  const { enable, alerts, advance, add } = setup(t, {
    post: async () => {
      if (++attempts === 1)
        return { status: 429, headers: new Headers({ "Retry-After": "10" }) };
      throw new Error("private");
    },
  });
  enable();
  add();
  await alerts.tick();
  advance(8000);
  await alerts.tick();
  assert.equal(attempts, 1);
  advance(3000);
  await alerts.tick();
  advance(35000);
  await alerts.tick();
  assert.equal(attempts, 2);
  assert.equal(alerts.view().uncertain, 1);
  assert.doesNotMatch(JSON.stringify(alerts.view()), /private/);
});
test("단가 급락과 로딩 실패는 시간당 한 번씩 경고", async (t) => {
  const { enable, alerts, calls, advance, add } = setup(t);
  enable({ mode: "off", daily: false });
  for (let i = 0; i < 20; i++) add();
  await alerts.tick();
  advance(960000);
  for (let i = 0; i < 20; i++) {
    add(1000);
    add(null);
  }
  await alerts.tick();
  await alerts.tick();
  advance(11000);
  await alerts.tick();
  assert.equal(calls.length, 2);
  assert.match(calls[0].content, /로딩 실패/);
  assert.match(calls[1].content, /평균 단가/);
});

test("결제만 켜면 승인·환불을 한 번씩 처리하고 다음 날 환불을 차감한다", async (t) => {
  let adReads = 0;
  const rows = [];
  const { alerts, enable, calls, options, advance } = setup(t, {
    read: async () => {
      adReads++;
      return [];
    },
    readPayments: async () => rows,
  });
  enable({ enabled: false, payments: true });
  const sale = {
    id: "paid-private",
    title: "산타 모자 @everyone",
    at: options.clock() * 1000,
    amount: 900,
    refund: false,
  };
  rows.push(sale, { ...sale, id: "refund-private", refund: true });
  await alerts.tick();
  await alerts.tick();
  advance(11000);
  await alerts.tick();
  assert.equal(adReads, 0);
  assert.equal(calls.length, 2);
  assert.match(calls[0].content, /결제 승인.*\n산타 모자.*900원/);
  assert.match(calls[1].content, /환불 완료/);
  assert.match(calls[1].content, /환불 차감액 \*\*0원/);
  assert.doesNotMatch(JSON.stringify(calls), /private|@everyone/);
  advance(360000);
  await alerts.tick();
  assert.match(calls[2].content, /결제 일일 집계/);
  assert.match(calls[2].content, /승인 1건 900원 · 환불 1건 900원/);
});
test("상품 미지급은 환불 대상으로 알리고 결제 알림을 끄면 광고 대기열은 보존한다", async (t) => {
  const rows = [];
  const { alerts, enable, add, options, calls } = setup(t, {
    readPayments: async () => rows,
  });
  enable({ payments: true });
  const row = {
    id: "paid-one",
    title: "테마",
    amount: 900,
    at: options.clock() * 1000,
    refund: false,
    compensation: true,
  };
  rows.push(row, { ...row, id: "paid-two" });
  add();
  await alerts.tick();
  assert.match(calls[0].content, /환불 대상/);
  assert.equal(alerts.view().pending, 2);
  enable({ payments: false });
  assert.equal(alerts.view().pending, 1);
  await alerts.tick();
  assert.match(calls[1].content, /보상형 광고/);
});
test("결제 조회 실패가 광고 알림을 막지 않는다", async (t) => {
  const { alerts, enable, add, calls } = setup(t, {
    readPayments: async () => {
      throw new Error("private");
    },
  });
  enable({ payments: true });
  add();
  await alerts.tick();
  assert.match(calls[0].content, /보상형 광고/);
  assert.equal(alerts.view().error, "결제 데이터 조회 실패");
});
