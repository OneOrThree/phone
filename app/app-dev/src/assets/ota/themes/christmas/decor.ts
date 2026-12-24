import type { IslandThemePack } from '../types';

export const winterDecor = [
  {
    id: 'winter.lantern',
    kind: 'lantern',
    name: 'islandThemes.ui.winterLantern',
    price: 90,
    positions: [
      [658, 482, 48, 38],
      [882, 482, 48, 38],
    ],
  },
  {
    id: 'winter.gifts',
    kind: 'gift-stack',
    name: 'islandThemes.ui.winterGifts',
    price: 180,
    positions: [[819, 520, 64, 56]],
  },
  {
    id: 'winter.snowcat',
    kind: 'snow-cat',
    name: 'islandThemes.ui.winterSnowcat',
    price: 180,
    positions: [[944, 778, 64, 72]],
  },
  {
    id: 'winter.tree',
    kind: 'xmas-tree',
    name: 'islandThemes.ui.winterTree',
    price: 450,
    positions: [[497, 689, 74, 142]],
  },
] as const;

export function withWinterDecor(pack: IslandThemePack | null, owned: readonly string[]) {
  if (pack?.id !== 'christmas') return pack;
  const added = winterDecor
    .filter((item) => owned.includes(item.id))
    .flatMap((item) =>
      item.positions.map(([x, y, w, h]) => ({
        kind: item.kind,
        x,
        y,
        w,
        h,
        glow: item.kind === 'lantern' || item.kind === 'xmas-tree',
      })),
    );
  if (!added.length) return pack;
  const home = pack.home;
  return {
    ...pack,
    home: { ...home, layout: { ...home.layout, props: [...home.layout.props, ...added] } },
  };
}
