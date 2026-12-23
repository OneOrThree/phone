import { Platform } from 'react-native';
import type { Bulb, IslandThemePack, ThemeAsset, ThemePropArt } from '../types';
import baked from './baked';
import { dayLights, nightLights } from './lights';
import layoutFocus from './layout.focus.json';
import layoutHome from './layout.home.json';
import manifest from './manifest.json';
import npcBulbs from './npc/bulbs.json';
import treeBulbs from './props/xmas-tree/bulbs.json';

// 크리스마스 섬 팩. 숫자·문구 키는 manifest.json·layout.*.json, 그림은 아래 정적 require(Metro 는 경로가 글자 그대로여야 번들에 싣는다).
// 그림 출처·크기 규칙: ../README.md.

const P = manifest.props;
const M = manifest.merchant;
const bulbs = (rows: number[][]) => rows.map(([x, y, r]): Bulb => [x, y, r]);
// 소품 한 종류 = manifest 의 크기·빛 세기 + 그림. 빛 그림이 있는 소품은 manifest 에 glowOpacity 가 있다(index.test.ts 가 검사).
const prop = (
  kind: keyof typeof P,
  day: ThemeAsset,
  night: ThemeAsset,
  glow: ThemeAsset | null = null,
): ThemePropArt => {
  const p: { w: number; h: number; glowOpacity?: number } = P[kind];
  return {
    w: p.w,
    h: p.h,
    day,
    night,
    glow: glow === null ? null : { image: glow, opacity: p.glowOpacity ?? 1 },
    bulbs: null,
  };
};

const pack: IslandThemePack = {
  id: manifest.id,
  nameKey: manifest.nameKey,
  descriptionKey: manifest.descriptionKey,
  scale: manifest.scale,
  home: {
    // 웹 지도는 타일 아틀라스 대신 같은 크기의 낮·밤 원화를 사용한다.
    webGround:
      Platform.OS === 'web'
        ? {
            day: require('../../../../../scripts/source-art/themes/christmas/home-day.png'),
            night: require('../../../../../scripts/source-art/themes/christmas/home-night.png'),
          }
        : undefined,
    // 웹은 타일 섬을 그리지 않는다. Platform.OS 를 require 바로 옆에 둬야 웹 배포 빌드가 접어서 15MB 를 뺀다(TileTerrainCanvas 와 같은 이유).
    atlas:
      Platform.OS === 'web'
        ? null
        : {
            day: require('./home/atlas-day.png'),
            night: require('./home/atlas-night.png'),
          },
    layout: layoutHome,
  },
  focus: {
    ground: require('./focus/day.png'),
    layout: layoutFocus,
  },
  props: {
    'xmas-tree': {
      ...prop(
        'xmas-tree',
        require('./props/xmas-tree/day.png'),
        require('./props/xmas-tree/night.png'),
        require('./props/xmas-tree/glow.png'),
      ),
      bulbs: { bulbs: bulbs(treeBulbs.bulbs), star: bulbs([treeBulbs.star])[0] },
    },
    'lamp-post': prop(
      'lamp-post',
      require('./props/lamp-post/day.png'),
      require('./props/lamp-post/night.png'),
      require('./props/lamp-post/glow.png'),
    ),
    lantern: prop(
      'lantern',
      require('./props/lantern/day.png'),
      require('./props/lantern/night.png'),
      require('./props/lantern/glow.png'),
    ),
    'gift-stack': prop(
      'gift-stack',
      require('./props/gift-stack/day.png'),
      require('./props/gift-stack/night.png'),
    ),
    'gift-box': prop(
      'gift-box',
      require('./props/gift-box/day.png'),
      require('./props/gift-box/night.png'),
    ),
    'snow-cat': prop(
      'snow-cat',
      require('./props/snow-cat/day.png'),
      require('./props/snow-cat/night.png'),
    ),
    'cocoa-mug': prop(
      'cocoa-mug',
      require('./props/cocoa-mug/day.png'),
      require('./props/cocoa-mug/night.png'),
    ),
    'cookie-plate': prop(
      'cookie-plate',
      require('./props/cookie-plate/day.png'),
      require('./props/cookie-plate/night.png'),
    ),
    'marshmallow-stick': prop(
      'marshmallow-stick',
      require('./props/marshmallow-stick/day.png'),
      require('./props/marshmallow-stick/night.png'),
    ),
  },
  // 프레임 n = buildings/<id>/{day,night}-<n>.png(원래 건물과 같은 지도 좌표). 상점 3번은 원본처럼 0번과 같은 그림이다.
  lights: { day: dayLights, night: nightLights },
  buildings: {
    hall: {
      ...manifest.buildings.hall,
      day: [
        require('./buildings/hall/day-0.png'),
        require('./buildings/hall/day-1.png'),
        require('./buildings/hall/day-2.png'),
        require('./buildings/hall/day-3.png'),
      ],
      night: [
        require('./buildings/hall/night-0.png'),
        require('./buildings/hall/night-1.png'),
        require('./buildings/hall/night-2.png'),
        require('./buildings/hall/night-3.png'),
      ],
    },
    library: {
      ...manifest.buildings.library,
      day: [
        require('./buildings/library/day-0.png'),
        require('./buildings/library/day-1.png'),
        require('./buildings/library/day-2.png'),
        require('./buildings/library/day-3.png'),
      ],
      night: [
        require('./buildings/library/night-0.png'),
        require('./buildings/library/night-1.png'),
        require('./buildings/library/night-2.png'),
        require('./buildings/library/night-3.png'),
      ],
    },
    shop: {
      ...manifest.buildings.shop,
      day: [
        require('./buildings/shop/day-0.png'),
        require('./buildings/shop/day-1.png'),
        require('./buildings/shop/day-2.png'),
        require('./buildings/shop/day-3.png'),
      ],
      night: [
        require('./buildings/shop/night-0.png'),
        require('./buildings/shop/night-1.png'),
        require('./buildings/shop/night-2.png'),
        require('./buildings/shop/night-3.png'),
      ],
    },
    tower: {
      ...manifest.buildings.tower,
      day: [
        require('./buildings/tower/day-0.png'),
        require('./buildings/tower/day-1.png'),
        require('./buildings/tower/day-2.png'),
        require('./buildings/tower/day-3.png'),
      ],
      night: [
        require('./buildings/tower/night-0.png'),
        require('./buildings/tower/night-1.png'),
        require('./buildings/tower/night-2.png'),
        require('./buildings/tower/night-3.png'),
      ],
    },
    board: {
      ...manifest.buildings.board,
      day: [require('./buildings/board/day-0.png')],
      night: [require('./buildings/board/night-0.png')],
    },
    gram: {
      ...manifest.buildings.gram,
      day: [require('./buildings/gram/day-0.png')],
      night: [require('./buildings/gram/night-0.png')],
    },
    mail: {
      ...manifest.buildings.mail,
      day: [require('./buildings/mail/day-0.png')],
      night: [require('./buildings/mail/night-0.png')],
    },
  },
  merchant: {
    nameKey: M.nameKey,
    size: M.size,
    footY: M.footY,
    walkFps: M.walkFps,
    speed: M.speed,
    day: {
      idle: require('./npc/day-idle.png'),
      walk: [
        require('./npc/day-walk-0.png'),
        require('./npc/day-walk-1.png'),
        require('./npc/day-walk-2.png'),
        require('./npc/day-walk-3.png'),
        require('./npc/day-walk-4.png'),
        require('./npc/day-walk-5.png'),
      ],
    },
    night: {
      idle: require('./npc/night-idle.png'),
      walk: [
        require('./npc/night-walk-0.png'),
        require('./npc/night-walk-1.png'),
        require('./npc/night-walk-2.png'),
        require('./npc/night-walk-3.png'),
        require('./npc/night-walk-4.png'),
        require('./npc/night-walk-5.png'),
      ],
    },
    glow: {
      idle: require('./npc/glow-idle.png'),
      walk: [
        require('./npc/glow-walk-0.png'),
        require('./npc/glow-walk-1.png'),
        require('./npc/glow-walk-2.png'),
        require('./npc/glow-walk-3.png'),
        require('./npc/glow-walk-4.png'),
        require('./npc/glow-walk-5.png'),
      ],
    },
    bulbs: { idle: bulbs(npcBulbs.idle), walk: npcBulbs.walk.map(bulbs) },
    portrait: {
      day: require('./npc/portrait-day.png'),
      night: require('./npc/portrait-night.png'),
    },
    bubbles: M.bubbles,
    bubbleIntervalMs: M.bubbleIntervalMs,
    dialogs: M.dialogs,
    shop: {
      backdrop: require('./merchant/backdrop.jpg'),
      showcase: require('./merchant/showcase.png'),
      keeper: require('./merchant/keeper.png'),
    },
  },
  effects: {
    snow: {
      flakes: [
        require('./effects/snow-0.png'),
        require('./effects/snow-1.png'),
        require('./effects/snow-2.png'),
        require('./effects/snow-3.png'),
        require('./effects/snow-4.png'),
        require('./effects/snow-5.png'),
      ],
      size: manifest.effects.snowFlakeSize,
    },
    footprints: {
      day: require('./effects/paw-day.png'),
      night: require('./effects/paw-night.png'),
      size: manifest.effects.footprintSize,
    },
    sleigh: {
      ...manifest.effects.sleigh,
      day: [
        require('./effects/sleigh/day-0.png'),
        require('./effects/sleigh/day-1.png'),
        require('./effects/sleigh/day-2.png'),
        require('./effects/sleigh/day-3.png'),
      ],
      night: [
        require('./effects/sleigh/night-0.png'),
        require('./effects/sleigh/night-1.png'),
        require('./effects/sleigh/night-2.png'),
        require('./effects/sleigh/night-3.png'),
      ],
      glow: [
        require('./effects/sleigh/glow-0.png'),
        require('./effects/sleigh/glow-1.png'),
        require('./effects/sleigh/glow-2.png'),
        require('./effects/sleigh/glow-3.png'),
      ],
    },
    sparkle: { image: require('./effects/sparkle.png'), size: manifest.effects.sparkleSize },
  },
  card: require('./hall/card.jpg'),
  // 빛·반짝임·눈 판(scripts/build-theme-effects.py 생성물).
  baked,
  // 눈이 쌓여 가는 중간 단계 섬(코덱스, 기본 섬 → 1단계 → 2단계 → 겨울). PNG 를 WebP(품질 90, 알파 무손실)로만 바꿨다.
  transition: {
    stepMs: manifest.transition.stepMs,
    stages: [
      {
        day: require('./transition/stage1-day.webp'),
        night: require('./transition/stage1-night.webp'),
      },
      {
        day: require('./transition/stage2-day.webp'),
        night: require('./transition/stage2-night.webp'),
      },
    ],
  },
};

export default pack;
