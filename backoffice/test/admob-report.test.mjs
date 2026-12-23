import test from "node:test";
import assert from "node:assert/strict";
import { createAdReport } from "../server/admob-report.mjs";

const env = {
  ADMOB_REPORT_PUBLISHER: "pub-123",
  ADMOB_REPORT_UNITS: "ca-app-pub-123/321",
  ADMOB_REPORT_CLIENT_ID: "test",
  ADMOB_REPORT_CLIENT_SECRET: "test",
  ADMOB_REPORT_REFRESH_TOKEN: "test",
  ADMOB_REPORT_TIMEZONE: "Asia/Seoul",
};
test("AdMob은 전날까지 14일간 지정한 광고 단위만 읽고 원화와 노출 수만 반환한다", async () => {
  let calls = 0;
  const report = createAdReport(
    env,
    async (url, opts) => {
      calls++;
      if (url.includes("oauth2"))
        return Response.json({ access_token: "dummy" });
      const { reportSpec } = JSON.parse(opts.body);
      assert.deepEqual(reportSpec.dimensionFilters[0].matchesAny.values, [
        env.ADMOB_REPORT_UNITS,
      ]);
      assert.equal(opts.headers.Authorization, "Bearer dummy");
      return Response.json([
        { header: { localizationSettings: { currencyCode: "KRW" } } },
        {
          row: {
            metricValues: {
              IMPRESSIONS: { integerValue: "20" },
              ESTIMATED_EARNINGS: { microsValue: "300500000" },
            },
          },
        },
        { footer: {} },
      ]);
    },
    () => Date.parse("2026-12-22T16:45Z"),
  );
  const r = await report();
  assert.equal(r.start, "2026-12-09");
  assert.equal(r.end, "2026-12-22");
  assert.equal(r.earnings, 300.5);
  assert.equal(r.impressions, 20);
  assert.deepEqual(await report(), r);
  assert.equal(calls, 2);
  assert.ok(!JSON.stringify(r).includes("dummy"));
});
test("연결되지 않은 계정과 확인할 수 없는 통화는 임의 수익으로 대체하지 않는다", async () => {
  await assert.rejects(createAdReport({})(), /연결 설정/);
  await assert.rejects(
    createAdReport(env, async (url) =>
      Response.json(
        url.includes("oauth2")
          ? { access_token: "test" }
          : [
              { header: { localizationSettings: { currencyCode: "USD" } } },
              { footer: {} },
            ],
      ),
    )(),
    /확인하지 못했습니다/,
  );
});

test("부분 집계와 실제 0원, 누락된 지표를 구분한다", async () => {
  const read = (amount, warnings = []) =>
    createAdReport(env, async (url) =>
      Response.json(
        url.includes("oauth2")
          ? { access_token: "test" }
          : [
              { header: { localizationSettings: { currencyCode: "KRW" } } },
              {
                row: {
                  metricValues: {
                    IMPRESSIONS: { integerValue: "8" },
                    ESTIMATED_EARNINGS: { microsValue: amount },
                  },
                },
              },
              { footer: { warnings } },
            ],
      ),
    )();
  assert.equal((await read("0")).earnings, 0);
  assert.match(
    (await read("1500000", [{ type: "PARTIAL_DATA" }])).warning,
    /PARTIAL_DATA/,
  );
  await assert.rejects(read(null), /누락/);
});
