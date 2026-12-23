import christmas from './christmas';
import type { IslandThemePack } from './types';

export type * from './types';

/**
 * 섬 테마 등록표 — 테마 하나에 import 한 줄 + 아래 목록 한 칸. 화면 코드는 테마 이름을 모르고 이 표·팩 값으로만 그린다.
 * 새 테마 추가 방법은 README.md.
 */
export const ISLAND_THEME_PACKS: readonly IslandThemePack[] = [christmas];

const byId = new Map(ISLAND_THEME_PACKS.map((pack) => [pack.id, pack]));

/**
 * 섬 외양의 islandThemeId → 테마 팩. 'default'(기본 섬)·모르는 ID·빈 값은 null — 호출부는 null 이면 기본 섬을 그린다.
 * 서버에만 먼저 생긴 테마(옛 앱)도 null 이라 기본 섬으로 보인다.
 */
export function getIslandThemePack(id: string | null | undefined): IslandThemePack | null {
  return (id && byId.get(id)) || null;
}
