import test from "node:test";
import assert from "node:assert/strict";
import { estimateAds, dailyCapacity } from "../src/adEconomics.ts";
const input = {
  target: 300,
  earnings: 15000,
  impressions: 1000,
  grants: 1000,
  fish: 10,
  wonPerFish: 30,
  limit: 1,
  cooldown: 0,
};
test("300원어치 물고기와 300원 수입은 1회와 20회로 구분한다", () => {
  const r = estimateAds(input);
  assert.equal(r.playerGrants, 1);
  assert.equal(r.impressions, 20);
  assert.equal(r.grants, 20);
  assert.equal(r.days, 20);
  assert.equal(r.coverage, 5);
  assert.equal(r.grantsPerFish, 2);
  assert.equal(r.fishPerGrant, 0.5);
});
test("노출과 보상 건수를 분리하고 횟수와 소요일을 올림한다", () => {
  const r = estimateAds({ ...input, earnings: 12000, grants: 750, limit: 3 });
  assert.equal(r.perGrant, 16);
  assert.equal(r.impressions, 25);
  assert.equal(r.grants, 19);
  assert.equal(r.days, 7);
  assert.equal(dailyCapacity(30, 720), 2);
  assert.equal(dailyCapacity(30, 1440), 1);
  assert.equal(dailyCapacity(30, 0), 30);
});
test("실적 누락이나 0원에 임의 단가를 적용하지 않는다", () => {
  assert.equal(estimateAds({ ...input, grants: null }).grants, null);
  assert.equal(estimateAds({ ...input, earnings: 0 }).impressions, null);
  assert.equal(estimateAds({ ...input, impressions: 0 }), null);
  assert.equal(estimateAds({ ...input, grants: 1001 }), null);
  assert.equal(estimateAds({ ...input, earnings: NaN }), null);
  assert.equal(estimateAds({ ...input, fish: 0 }), null);
});
