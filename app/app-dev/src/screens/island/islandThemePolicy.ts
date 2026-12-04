import { ISLAND_THEME_PACKS, getIslandThemePack, type IslandThemePack } from '@/assets/ota/themes';

// 섬 테마 화면 판정(방문 상인·회관 「섬 꾸미기」). 테마 이름을 모르고 서버 값 + 등록표(팩)로만 정한다.

export type VisitingMerchantPick = {
  /** merchant 가 있는 팩. */
  pack: IslandThemePack & { merchant: NonNullable<IslandThemePack['merchant']> };
  /** owned = 이 섬이 이미 그 테마, sell = 아니다(산 사람이어도 이 섬이 그 테마가 아니면 sell). */
  mode: 'sell' | 'owned';
};

/**
 * 주민 홈에 나타날 방문 상인. 구경 온 사람·소속 섬 없음(resident=false)·시즌 밖(claimUntil 지남)·
 * 모르는 테마·상인이 없는 팩이면 null. 시즌 테마가 여럿이면 서버 순서대로 첫 것.
 */
export function visitingMerchantFor({
  seasonal,
  resident,
  currentThemeId,
  now,
}: {
  seasonal: readonly { themeId: string; claimUntil: string }[];
  resident: boolean;
  currentThemeId: string | null | undefined;
  now: number;
}): VisitingMerchantPick | null {
  if (!resident) return null;
  for (const item of seasonal) {
    const until = Date.parse(item.claimUntil);
    if (!(until > now)) continue;
    const pack = getIslandThemePack(item.themeId);
    if (!pack?.merchant) continue;
    return {
      pack: pack as VisitingMerchantPick['pack'],
      mode: currentThemeId === pack.id ? 'owned' : 'sell',
    };
  }
  return null;
}

export type DecorOption = {
  /** 'default' 또는 테마 ID. */
  id: string;
  /** 기본 섬이면 null. */
  pack: IslandThemePack | null;
  applied: boolean;
};

/**
 * 회관 「섬 꾸미기」 목록 — 「기본 섬」 + 내가 개인 보유한 테마 + 이 섬이 공동 보유한 테마 중 팩이 있는 것(등록표 순서).
 * 안 가진 테마는 남이 이 섬에 켜 두었어도 목록에 없다. 지금 켜진 것만 applied.
 */
export function decorOptions(
  mine: readonly string[],
  islandOwned: readonly string[],
  currentThemeId: string | null | undefined,
): DecorOption[] {
  const current = currentThemeId || 'default';
  const owned = new Set([...mine, ...islandOwned]);
  const themes = ISLAND_THEME_PACKS.filter((pack) => owned.has(pack.id));
  return [
    { id: 'default', pack: null, applied: current === 'default' },
    ...themes.map((pack) => ({ id: pack.id, pack, applied: current === pack.id })),
  ];
}
