import type { Building } from '@/services/model/types';

/**
 * 섬 테마 팩 타입. 테마 하나 = `themes/<id>/` 폴더 하나(그림 + manifest.json + layout.*.json + index.ts).
 *
 * 좌표·크기 단위는 모두 **지도 px** — 홈 섬·집중섬 그림 1536×1024 의 픽셀이다. 화면에는 지도 배율(scale)을 곱해 그린다.
 * 소품·효과·방문 상인 그림 파일은 그리는 크기의 `scale`(=2)배 해상도다. 파일 크기를 읽지 말고 여기 적힌 w·h 로 그린다.
 */

/** 정적 require 결과(Metro 에셋 번호). RN `<Image source>` 와 Skia `useImage()` 가 그대로 받는다. */
export type ThemeAsset = number;

/** 전구 하나 `[x, y, r]` — 지도 px, 그 그림을 그리는 상자(w×h)의 왼쪽 위 기준. r 은 전구 알+안쪽 빛 반지름. */
export type Bulb = readonly [x: number, y: number, r: number];

/** 소품 한 종류(트리·가로등…). 배치(어디에 몇 개)는 {@link ThemeLayout} 이 정한다. */
export type ThemePropArt = {
  /** 그리는 크기(지도 px). 기준점은 그림 아래 가운데(발밑). 그림 파일은 이 크기의 scale 배. */
  w: number;
  h: number;
  day: ThemeAsset;
  night: ThemeAsset;
  /**
   * 밤에만 그림 위에 **더하기 합성**(Skia `blendMode="plus"`)으로 얹는 빛 그림. 검정 바탕 RGB, 낮·밤 그림과 같은 캔버스라
   * 같은 상자(w×h)에 그대로 겹친다. opacity 는 그 빛의 세기(시안: 트리 0.45, 가로등·랜턴 1). 빛이 없는 소품은 null.
   */
  glow: { image: ThemeAsset; opacity: number } | null;
  /**
   * 낱개로 반짝이게 할 전구 자리(트리). 시안은 glow 그림에서 전구마다 둘레(r 의 3배)를 잘라 서로 다른 박자로 밝혔다 줄이고,
   * 밝을 때 effects.sparkle 을 얹는다. 없으면 null.
   */
  bulbs: { bulbs: Bulb[]; star: Bulb | null } | null;
};

/** 배치 한 칸. x·y 는 발밑 가운데, w·h 는 그리는 크기(지도 px, 지금은 소품 종류의 w·h 와 같다). */
export type ThemePlacement = {
  /** {@link IslandThemePack.props} 의 키. */
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** 밤에 이 자리의 빛 그림을 더할지. */
  glow: boolean;
};

/** 소품 배치표. 앞뒤 순서는 발밑 y 로 정한다(고양이·건물과 같은 기준). */
export type ThemeLayout = { props: ThemePlacement[] };

/**
 * 건물 겨울판. 원본(`village-world/motion/<id>/frame-N.png`·`night-frame-N.png`, 게시판·축음기·우체통은
 * `village-world/facility/<id>-{day,night}.png`)과 **같은 비율·같은 발밑 좌표**라 원본을 그리던 자리
 * (`backgrounds/island/placement.json` rect = `TILE_FACILITIES`)에 그대로 바꿔 끼운다.
 */
export type ThemeBuildingArt = {
  /** 다 그려졌을 때의 프레임 수(회관·도서관·상점·전망대 4, 게시판·축음기·우체통 1). */
  frameCount: number;
  /**
   * 지금 있는 프레임(0번부터). 길이가 frameCount 보다 짧으면 아직 그림이 다 안 온 것 — 그동안은 0번을 정지 그림으로 쓴다.
   * 낮·밤 길이는 같다.
   */
  day: ThemeAsset[];
  night: ThemeAsset[];
};

/** 방문 상인 대화창 한 장면 — 아래 대화창(GuideBox)의 본문과 버튼. 값은 모두 i18n 키(렌더할 때 t()). */
export type ThemeMerchantDialog = {
  textKey: string;
  /** 왼쪽 보조 버튼(닫기 성격). 없으면 버튼 하나. */
  secondaryKey: string | null;
  primaryKey: string;
};

/** 걷기 6장 + 서기 1장. */
export type ThemeWalkFrames = { idle: ThemeAsset; walk: ThemeAsset[] };

/**
 * 시즌 동안 주민 화면에만 나타나 섬을 걸어 다니며 테마를 파는 방문 상인(크리스마스 = 루돌프).
 * 나타날지는 서버 `seasonalIslandThemes` 에 이 테마가 있는지로만 정한다(구경 온 사람에겐 안 보임).
 */
export type ThemeMerchant = {
  nameKey: string;
  /** 지도에 그리는 정사각 크기(지도 px). 그림은 그 2배(192×192). */
  size: number;
  /** 발바닥 높이 = 그림 위에서부터 size × footY. 발밑 좌표가 (x, y) 면 그림 왼쪽 위는 (x − size/2, y − size·footY). */
  footY: number;
  /** 걷기 프레임 속도(장/초)와 걷는 속도(지도 px/초). 시안 값. */
  walkFps: number;
  speed: number;
  /** 그림은 오른쪽을 본다. 왼쪽으로 걸을 때 좌우 뒤집는다(빛·전구 좌표도 같이). */
  day: ThemeWalkFrames;
  night: ThemeWalkFrames;
  /** 밤 뿔 전구 빛(검정 바탕 RGB, 프레임과 같은 캔버스, 더하기 합성). 프레임마다 다른 파일. */
  glow: ThemeWalkFrames;
  /** 프레임별 전구 자리(지도 px, size×size 상자 기준). walk[i] 는 walk 프레임 i. */
  bulbs: { idle: Bulb[]; walk: Bulb[][] };
  /** 대화창 얼굴(512×512, 몽돌 GuideBox 얼굴과 같은 규격). */
  portrait: { day: ThemeAsset; night: ThemeAsset };
  /** 머리 위 말풍선 문구(i18n 키). 이 섬이 아직 이 테마가 아니면 sell, 이미 켜져 있으면 owned 를 차례로 번갈아 말한다. */
  bubbles: { sell: string[]; owned: string[] };
  bubbleIntervalMs: number;
  /** sell = 누르면(이 섬이 아직 이 테마가 아닐 때), done = 받기 뒤, owned = 이미 이 테마인 섬에서 누르면. */
  dialogs: { sell: ThemeMerchantDialog; done: ThemeMerchantDialog; owned: ThemeMerchantDialog };
  /** 전용 장터 화면 그림. backdrop = 폰 세로 배경(804×1748, cover), showcase = 파는 물건(스노볼), keeper = 가게의 상인. */
  shop: { backdrop: ThemeAsset; showcase: ThemeAsset; keeper: ThemeAsset };
};

/** 겨울 연출 재료. 움직임은 코드가 만든다(저사양 기기·모션 줄이기에서 끌 수 있게). */
export type ThemeEffects = {
  /** 떨어지는 눈송이 그림들(48×48). size = 그리는 최대 크기(지도 px). 시안은 9~22px 로 섞어 그렸다. */
  snow: { flakes: ThemeAsset[]; size: number } | null;
  /** 눈길 고양이 발자국 한 쌍(위로 걷는 방향, 가운데 기준). size = 그리는 크기(지도 px). */
  footprints: { day: ThemeAsset; night: ThemeAsset; size: number } | null;
  /**
   * 하늘을 지나가는 썰매 4프레임(오른쪽으로 나는 그림, 가운데 기준). 밤에는 night[i] 위에 glow[i] 를 더하기 합성.
   * w×h = 그리는 크기(지도 px), fps = 프레임 속도.
   */
  sleigh: {
    day: ThemeAsset[];
    night: ThemeAsset[];
    glow: ThemeAsset[];
    w: number;
    h: number;
    fps: number;
  } | null;
  /** 4갈래 반짝임(검정 바탕 RGB, 더하기 합성). 전구 반짝임에 쓴다. size = 최대 그리는 크기(지도 px). */
  sparkle: { image: ThemeAsset; size: number } | null;
};

/**
 * 미리 구운 연출 재료(`baked/`, scripts/build-theme-effects.py 생성물). 앱은 이것을 RN 이미지로 얹고 네이티브 드라이버
 * opacity·transform 만 돌린다(프레임마다 JS·캔버스 다시 그리기 없음).
 * 빛 그림은 검정 바탕을 알파로 정리한 것(a = max(r,g,b))이라 블렌드 모드 없이 보통 합성으로 얹는다 — 더하기 합성에 가깝다.
 */
export type ThemeBakedEffects = {
  /** 소품 종류별 밤 빛(props/<kind>/glow.png 와 같은 캔버스·같은 상자). */
  propGlow: Record<string, ThemeAsset>;
  /**
   * 전구가 반짝이는 소품(kind, 트리) — 전구를 위상 묶음으로 나눈 층. 묶음마다 빛(glow)·반짝임(sparkle) 한 장씩이고 별 빛(star)은
   * 따로다. 모두 그 소품 그림과 같은 캔버스라 같은 상자에 겹친다.
   */
  twinkle: {
    kind: string;
    groups: { glow: ThemeAsset; sparkle: ThemeAsset }[];
    star: ThemeAsset | null;
  } | null;
  /** 방문 상인 뿔 전구 빛(프레임별, 상인 그림과 같은 캔버스). 밤에만 얹는다. */
  merchantGlow: ThemeWalkFrames | null;
  /** 썰매 코 빛(sleigh 프레임과 같은 캔버스). 밤에만 얹는다. */
  sleighGlow: ThemeAsset[] | null;
  /**
   * 눈 판(먼 겹부터). 판은 위아래·좌우로 이어 붙는 정사각이고, size = 한 변(지도 px), speed = 내리는 속도(지도 px/초).
   * 그림 해상도는 size × 1.5.
   */
  snow: { image: ThemeAsset; size: number; speed: number }[];
};

export type BulbPatchArt = {
  image: ThemeAsset;
  /** 시설·소품 왼쪽 위 기준 지도 px. */
  x: number;
  y: number;
  w: number;
  h: number;
};

export type ThemeBulbLayout = {
  buildings: Partial<Record<Building, BulbPatchArt>>;
  props: Partial<Record<string, BulbPatchArt>>;
};

/**
 * 이 섬 홈을 보는 동안 섬 테마 값이 바뀔 때(받기·회관 적용·다른 주민이 바꿈) 섬 바닥이 단계별로 바뀌는 전환.
 * stages = 기본 섬 → 이 테마 순서의 중간 단계 섬 그림(1536×1024, 알파 = 기본 홈 섬 `backgrounds/island/ocean/home-*.png`,
 * 낮·밤). 테마 → 기본 섬은 같은 단계를 거꾸로 지난다. 0개면 기본 섬 그림과 크로스페이드 한 번.
 * stepMs = 한 단계의 선형 크로스페이드 길이(단계 사이 멈춤 없음).
 */
export type ThemeTransition = {
  stepMs: number;
  stages: { day: ThemeAsset; night: ThemeAsset }[];
};

export type IslandThemePack = {
  /** 각 시간대의 기본 그림에 첫 박자가 들어 있다. 두 번째 박자에 전구 조각을 겹친다. */
  lights?: Partial<Record<'day' | 'night', ThemeBulbLayout>>;
  /** 서버 islandThemeId 와 같은 문자열. 'default' 는 팩이 아니다(기본 섬). */
  id: string;
  /** 테마 이름·한 줄 설명 i18n 키(「섬 꾸미기」 목록·장터 화면). */
  nameKey: string;
  descriptionKey: string;
  /** 소품·효과·상인 그림 파일 해상도 = 그리는 크기 × scale. */
  scale: number;
  home: {
    /**
     * 홈 섬 땅 아틀라스(4096×2048). 격자는 번들 `village-world/v1/tileset.json`·`tilemap.json` 과 같다 —
     * 화면 스냅샷이 캐시(mapAssets)여도 테마 아틀라스는 번들 v1 격자로 자른다. 해안선 알파도 v1 과 같다
     * (`build-tile-atlas.py --theme`). 웹은 타일 섬을 그리지 않아 번들에서 빼느라 null.
     */
    webGround?: { day: ThemeAsset; night: ThemeAsset };
    atlas: { day: ThemeAsset; night: ThemeAsset } | null;
    layout: ThemeLayout;
  };
  /** 집중섬. ground = 땅 그림(1536×1024, 낮만, 원본 `ocean/focus-day.png` 와 같은 알파). */
  focus: { ground: ThemeAsset; layout: ThemeLayout } | null;
  props: Record<string, ThemePropArt>;
  /** 겨울판이 있는 건물만. 없는 건물은 원래 그림을 쓴다. */
  buildings: Partial<Record<Building, ThemeBuildingArt>>;
  merchant: ThemeMerchant | null;
  effects: ThemeEffects;
  /** 미리 구운 빛·반짝임·눈 판. 없으면 그 연출을 빼고 그린다. */
  baked: ThemeBakedEffects | null;
  /** 회관 「섬 꾸미기」 목록·카드용 섬 그림(640×400 JPEG). */
  card: ThemeAsset;
  /** 켜고 끌 때 섬 바닥 전환. null 이면 전환 없이 바로 바꾼다. */
  transition: ThemeTransition | null;
};
