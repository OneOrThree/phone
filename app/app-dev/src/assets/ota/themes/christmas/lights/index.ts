import type { ThemeBulbLayout } from '../../types';

// 홀수 칸은 밤 원화에 들어 있다. 짝수 칸으로 바뀌는 픽셀만 자른 상자(지도 px).
export const nightLights: ThemeBulbLayout = {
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

export const dayLights: ThemeBulbLayout = {
  buildings: {
    library: { image: require('./day/library.png'), x: 14.6667, y: 99.6667, w: 208.667, h: 26 },
    tower: { image: require('./day/tower.png'), x: 7.5, y: 73.75, w: 79.75, h: 14 },
    board: { image: require('./day/board.png'), x: 19, y: 17.75, w: 48.25, h: 13.25 },
    mail: { image: require('./day/mail.png'), x: 19.75, y: 12.5, w: 23.75, h: 10.5 },
    gram: { image: require('./day/gram.png'), x: 6.75, y: 15.25, w: 29.25, h: 24 },
    hall: { image: require('./day/hall.png'), x: 23.6667, y: 123, w: 203.333, h: 32.6667 },
    shop: { image: require('./day/shop.png'), x: 12.6667, y: 66, w: 131, h: 29.3333 },
  },
  props: {
    'xmas-tree': { image: require('./day/tree.png'), x: 19.3333, y: 73.6667, w: 129, h: 193 },
  },
};
