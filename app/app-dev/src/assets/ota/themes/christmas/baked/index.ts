// 생성물 — scripts/build-theme-effects.py 가 만든다. 손으로 고치지 말고 스크립트를 다시 돌린다.
import type { ThemeBakedEffects } from '../../types';

const baked: ThemeBakedEffects = {
  propGlow: {
    'lamp-post': require('./glow-lamp-post.png'),
    lantern: require('./glow-lantern.png'),
    'xmas-tree': require('./glow-xmas-tree.png'),
  },
  twinkle: {
    kind: 'xmas-tree',
    groups: [
      { glow: require('./twinkle-0.png'), sparkle: require('./twinkle-sparkle-0.png') },
      { glow: require('./twinkle-1.png'), sparkle: require('./twinkle-sparkle-1.png') },
      { glow: require('./twinkle-2.png'), sparkle: require('./twinkle-sparkle-2.png') },
    ],
    star: require('./twinkle-star.png'),
  },
  merchantGlow: {
    idle: require('./merchant-glow-idle.png'),
    walk: [
      require('./merchant-glow-walk-0.png'),
      require('./merchant-glow-walk-1.png'),
      require('./merchant-glow-walk-2.png'),
      require('./merchant-glow-walk-3.png'),
      require('./merchant-glow-walk-4.png'),
      require('./merchant-glow-walk-5.png'),
    ],
  },
  sleighGlow: [
    require('./sleigh-glow-0.png'),
    require('./sleigh-glow-1.png'),
    require('./sleigh-glow-2.png'),
    require('./sleigh-glow-3.png'),
  ],
  snow: [
    { image: require('./snow-far.png'), size: 512, speed: 18 },
    { image: require('./snow-mid.png'), size: 512, speed: 26 },
    { image: require('./snow-near.png'), size: 512, speed: 35 },
  ],
};

export default baked;
