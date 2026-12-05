// 홈 섬 테마 그리기의 순수 계산(앞뒤 순서·건물 프레임·방문 상인 걷기) — 화면 부품(ThemeMapLayers·VisitingMerchant·
// ThemeMapEffects)과 WorldMap 이 같이 쓴다. 좌표는 모두 지도 px(1536×1024 섬 그림 px).
import type { Building } from '@/services/model/types';
import type {
  IslandThemePack,
  ThemeAsset,
  ThemeBuildingArt,
  ThemePlacement,
} from '@/assets/ota/themes';
import { tilePath, type NavGrid } from '@/utils/nav-path';
import { imageToWorld, worldToCell, worldToImage, cellCenterToWorld } from '@/utils/worldCoords';

type Point = { x: number; y: number };

/**
 * 테마 그림을 상자에 꽉 채우는 Image 스타일. iOS RN Image 는 require 그림의 원래 크기를 style 앞에 {width,height} 로 넣어서
 * left/right/top/bottom 만 있는 StyleSheet.absoluteFill 로는 원래 크기가 이겨 상자 밖으로 넘친다 — width·height 를 꼭 준다.
 */
export const THEME_FILL = {
  position: 'absolute',
  left: 0,
  top: 0,
  width: '100%',
  height: '100%',
} as const;

/**
 * 앞뒤 순서의 바닥 zIndex — 테마가 없을 때 내 고양이가 쓰던 값(25)이다. 소품·고양이·상인은 이 위에서 띠 번호로 쌓이고,
 * 공사 그림(zIndex = 발밑 y, 200 이상)은 지금처럼 늘 그 위다.
 */
export const DEPTH_BASE_Z = 25;

/** 발밑 y → zIndex. 테마 소품이 없으면 null(기존 zIndex 그대로). */
export type DepthZ = { actor: (footY: number) => number; prop: (footY: number) => number };

/**
 * 소품 발밑 y 를 띠(작은 것부터, 중복 없이)로 나눠 앞뒤를 정한다(GROMO-2371 에서 뺀 위치별 정렬을 띠 단위로 되살림).
 * 소품 k 번째 띠는 BASE + 2k + 1, 걷는 것은 자기보다 위(y 가 작은)에 선 소품 띠 수 b 로 BASE + 2b — 그래서 고양이는
 * 발밑이 트리 발밑보다 위면 트리 뒤, 아래면 앞이다. 걷는 동안 zIndex 는 띠를 넘을 때만 바뀐다.
 * extraFootYs 는 소품이 아니어도 고양이와 앞뒤를 맞출 그림의 발밑 y(모닥불 위로 옮긴 축음기) — 테마가 없어도 띠가 된다.
 */
export function makeDepthZ(
  props: readonly ThemePlacement[],
  extraFootYs: readonly number[] = [],
): DepthZ | null {
  if (!props.length && !extraFootYs.length) return null;
  const bands = [...new Set([...props.map((p) => p.y), ...extraFootYs])].sort((a, b) => a - b);
  return {
    actor: (footY) => {
      let b = 0;
      while (b < bands.length && bands[b] < footY) b++;
      return DEPTH_BASE_Z + 2 * b;
    },
    prop: (footY) => DEPTH_BASE_Z + 2 * Math.max(0, bands.indexOf(footY)) + 1,
  };
}

/**
 * 렌더 없이 발밑 y 를 알리는 작은 신호. 걷는 쪽이 구간마다 set 하고, 앞뒤 순서를 쥔 뷰만 구독해 zIndex 가 바뀔 때만
 * 자기만 다시 그린다(지도 전체 리렌더 없음).
 */
export type DepthTrack = {
  get: () => number;
  set: (footY: number) => void;
  subscribe: (listener: (footY: number) => void) => () => void;
};
export function createDepthTrack(initial: number): DepthTrack {
  let y = initial;
  const listeners = new Set<(footY: number) => void>();
  return {
    get: () => y,
    set: (next) => {
      if (next === y) return;
      y = next;
      listeners.forEach((l) => l(next));
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/**
 * 건물 겨울판 프레임을 원래 모션 프레임 수(count)에 맞춘다. 그림이 다 오면(길이 ≥ frameCount) 그대로 돌고, 아직 0번만
 * 있으면 0번을 count 장 채워 같은 모션 시간표로 돌아도 움직임 없이 그 한 장이 보인다.
 */
export function themeBuildingFrames(
  art: ThemeBuildingArt,
  night: boolean,
  count: number,
): readonly ThemeAsset[] {
  const frames = night ? art.night : art.day;
  if (frames.length >= art.frameCount && frames.length >= count) return frames;
  return Array.from({ length: count }, () => frames[0]);
}

/** 켜진 테마 팩의 건물 겨울판(없으면 null = 원래 그림). */
export const themeBuilding = (pack: IslandThemePack | null, b: Building) =>
  pack?.buildings[b] ?? null;

const SIZE = { imageWidth: 1536, imageHeight: 1024 };

/** 지도 px 점에서 가장 가까운 걷는 칸 가운데(지도 px). 걷는 칸이 하나도 없으면 null. */
export function nearestWalkable(nav: NavGrid, at: Point, region?: number): Point | null {
  let best = -1,
    bestD = Infinity;
  for (let i = 0; i < nav.walkable.length; i++) {
    if (!nav.walkable[i] || (region !== undefined && nav.region[i] !== region)) continue;
    const c = worldToImage(
      cellCenterToWorld({ cx: i % nav.cols, cy: Math.floor(i / nav.cols) }),
      SIZE,
    );
    const d = (c.x - at.x) ** 2 + (c.y - at.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best < 0
    ? null
    : worldToImage(
        cellCenterToWorld({ cx: best % nav.cols, cy: Math.floor(best / nav.cols) }),
        SIZE,
      );
}

/** 그 점이 속한 걷는 칸 연결 영역(-1 = 못 걷는 칸). */
export function regionAt(nav: NavGrid, at: Point) {
  const c = worldToCell(imageToWorld(at, SIZE));
  return nav.region[c.cy * nav.cols + c.cx] ?? -1;
}

/** 시안 makeWalker 의 행선지 고르기: 지금 자리에서 minHop~maxHop(지도 px) 떨어진 걷는 칸을 40번 안에 찾는다. */
export const MERCHANT_WALK = { minHop: 120, maxHop: 420, tries: 40 } as const;
/** 시안 makeWalker 의 쉬는 시간(2.5~6초). */
export const merchantPauseMs = (random: () => number) => 2500 + random() * 3500;

/** 다음 걷기 경로(지도 px, 출발점 포함) — 시안 pickTarget. 못 찾으면 null(다음 쉼 뒤 다시). */
export function pickMerchantPath(nav: NavGrid, from: Point, random: () => number): Point[] | null {
  const region = regionAt(nav, from);
  for (let i = 0; i < MERCHANT_WALK.tries; i++) {
    const cell = Math.floor(random() * nav.walkable.length);
    if (!nav.walkable[cell] || (region >= 0 && nav.region[cell] !== region)) continue;
    const to = worldToImage(
      cellCenterToWorld({ cx: cell % nav.cols, cy: Math.floor(cell / nav.cols) }),
      SIZE,
    );
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    if (d < MERCHANT_WALK.minHop || d > MERCHANT_WALK.maxHop) continue;
    const path = tilePath(nav, from, to, SIZE);
    if (path.length > 2) return path;
  }
  return null;
}
