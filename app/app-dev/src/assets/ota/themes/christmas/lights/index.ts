import type { IslandThemePack } from '../../types';

// 홀수 칸은 밤 원화에 들어 있다. 짝수 칸으로 바뀌는 픽셀만 자른 상자(지도 px).
export const nightLights: NonNullable<IslandThemePack['nightLights']> = {
  buildings: {
    hall: { image: require('./hall.png'), x: 19.6667, y: 119.333, w: 211, h: 40 },
    board: { image: require('./board.png'), x: 17, y: 15.5, w: 52.25, h: 18 },
    gram: { image: require('./gram.png'), x: 7.25, y: 15, w: 31, h: 26 },
    library: { image: require('./library.png'), x: 11, y: 93.3333, w: 216.667, h: 37.3333 },
    mail: { image: require('./mail.png'), x: 17.25, y: 10, w: 27.25, h: 14.75 },
    tower: { image: require('./tower.png'), x: 6.25, y: 72.5, w: 84.5, h: 19 },
    shop: { image: require('./shop.png'), x: 8.66667, y: 60.6667, w: 139.667, h: 40.3333 },
  },
  props: {
    'xmas-tree': { image: require('./tree.png'), x: 19.3333, y: 74, w: 128.667, h: 193.667 },
  },
};
