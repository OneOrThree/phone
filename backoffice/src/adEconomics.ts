export function dailyCapacity(limit: number, cooldown: number) {
  return cooldown > 0 ? Math.min(limit, Math.ceil(1440 / cooldown)) : limit;
}

// 노출 수와 지급 건수는 같은 기간·광고 단위의 서로 다른 관측값이다.
export function estimateAds(input: {
  target: number;
  earnings: number;
  impressions: number;
  grants: number | null;
  fish: number;
  wonPerFish: number;
  limit: number;
  cooldown: number;
}) {
  const {
    target,
    earnings,
    impressions,
    grants,
    fish,
    wonPerFish,
    limit,
    cooldown,
  } = input;
  const count = (x: number) => Number.isSafeInteger(x) && x > 0 && x <= 1e9;
  if (
    ![target, impressions, fish, wonPerFish, limit].every(count) ||
    !Number.isFinite(earnings) ||
    earnings < 0 ||
    earnings > 1e9 ||
    !Number.isInteger(cooldown) ||
    cooldown < 0 ||
    cooldown > 1440 ||
    limit > 30 ||
    fish > 100 ||
    (grants !== null && (!count(grants) || grants > impressions))
  )
    return null;
  const capacity = dailyCapacity(limit, cooldown);
  const value = fish * wonPerFish;
  const playerGrants = Math.ceil(target / value);
  const needed = (n: number, goal: number) =>
    earnings > 0 ? Math.ceil((goal * n) / earnings) : null;
  const neededGrants = grants ? needed(grants, target) : null;
  return {
    ecpm: (earnings * 1000) / impressions,
    perImpression: earnings / impressions,
    impressions: needed(impressions, target),
    perGrant: grants ? earnings / grants : null,
    grants: neededGrants,
    days: neededGrants ? Math.ceil(neededGrants / capacity) : null,
    value,
    playerGrants,
    playerDays: Math.ceil(playerGrants / capacity),
    coverage: grants ? (earnings / (grants * value)) * 100 : null,
    fishPerGrant: grants ? earnings / (grants * wonPerFish) : null,
    grantsPerFish: grants ? needed(grants, wonPerFish) : null,
    grantsPerReward: grants ? needed(grants, value) : null,
  };
}
