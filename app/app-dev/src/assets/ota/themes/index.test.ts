// 섬 테마 등록표 검사 — 등록된 모든 팩이 필수 그림을 갖고, 그림 크기가 manifest 와 맞고, 배치·문구 키가 맞는지.
// 픽셀 검사(해안선·소품이 바다/건물 위에 없음)는 scripts/test-theme-pack.py, 아틀라스 최신 여부는 build-tile-atlas.py --check.
import fs from 'fs';
import path from 'path';
import en from '@/i18n/locales/en.json';
import ko from '@/i18n/locales/ko.json';
import { TILE_FACILITIES } from '@/screens/island/tileFacilities';
import bundledTileset from '@/assets/village-world/v1/tileset.json';
import {
  ISLAND_THEME_PACKS,
  getIslandThemePack,
  type IslandThemePack,
  type BulbPatchArt,
} from './index';

const APP = path.join(__dirname, '../../../..');
// jest 의 require(그림) 는 { testUri } 다. node_modules 위치에 따라 앞의 ../ 개수가 달라 src/assets/ 부터 잘라 쓴다.
const fileOf = (asset: unknown) => {
  const uri = (asset as { testUri: string }).testUri;
  return path.join(APP, uri.slice(uri.indexOf('src/assets/')));
};
// PNG 머리(IHDR)의 너비·높이.
const pngSize = (asset: unknown) => {
  const buf = fs.readFileSync(fileOf(asset));
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
};
// PNG·WebP(VP8X — 알파가 있는 WebP 는 늘 이 머리다) 머리의 너비·높이.
const imageSize = (asset: unknown) => {
  const buf = fs.readFileSync(fileOf(asset));
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 12, 16) === 'VP8X')
    return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  return pngSize(asset);
};
// 팩 안의 그림(require 결과) 전부 — { testUri } 객체를 모은다.
const assetsOf = (node: unknown): unknown[] => {
  if (!node || typeof node !== 'object') return [];
  if ('testUri' in node) return [node];
  return Object.values(node).flatMap(assetsOf);
};
const folderOf = (pack: IslandThemePack) => path.dirname(fileOf(pack.card)).replace(/\/hall$/, '');
const lookup = (table: unknown, key: string) =>
  key.split('.').reduce((node: any, part) => node?.[part], table);
const BUILDINGS = ['hall', 'board', 'tower', 'mail', 'gram', 'shop', 'library'];

it('기본 섬·모르는 ID·빈 값은 팩이 없다', () => {
  for (const id of ['default', 'no-such-theme', '', null, undefined])
    expect(getIslandThemePack(id)).toBeNull();
});

it('등록표의 ID 는 겹치지 않고 default 가 아니며 폴더 이름과 같다', () => {
  const ids = ISLAND_THEME_PACKS.map((p) => p.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).not.toContain('default');
  for (const pack of ISLAND_THEME_PACKS) {
    expect(getIslandThemePack(pack.id)).toBe(pack);
    expect(path.basename(folderOf(pack))).toBe(pack.id);
  }
});

describe.each(ISLAND_THEME_PACKS.map((p) => [p.id, p] as const))('%s', (_id, pack) => {
  const dir = folderOf(pack);
  const assets = assetsOf(pack);

  it('그림은 모두 자기 폴더에 있고, 폴더의 그림은 모두 팩이 쓴다(require 를 빠뜨린 그림 없음)', () => {
    const used = new Set(assets.map(fileOf));
    for (const file of used)
      expect(file.startsWith(dir + path.sep) && fs.existsSync(file)).toBe(true);
    const onDisk: string[] = [];
    const walk = (d: string) =>
      fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(png|jpe?g|webp)$/.test(e.name)) onDisk.push(p);
      });
    walk(dir);
    // 웹 빌드는 아틀라스를 빼므로(home.atlas = null) 디스크 쪽만 남는 것은 그 두 장뿐이어야 한다.
    const unused = onDisk.filter((f) => !used.has(f)).map((f) => path.relative(dir, f));
    expect(unused).toEqual(pack.home.atlas ? [] : ['home/atlas-day.png', 'home/atlas-night.png']);
  });

  it('홈 아틀라스는 v1 격자와 같은 크기다', () => {
    expect(pack.home.atlas).not.toBeNull();
    for (const image of Object.values(pack.home.atlas!))
      expect(pngSize(image)).toEqual({
        w: bundledTileset.imagewidth,
        h: bundledTileset.imageheight,
      });
  });

  it('소품 그림은 그리는 크기의 scale 배이고, 빛·전구 자리가 맞다', () => {
    for (const [kind, art] of Object.entries(pack.props)) {
      const want = { w: art.w * pack.scale, h: art.h * pack.scale };
      if (art.glow) expect(pngSize(art.glow.image)).toEqual(want);
      for (const time of ['day', 'night'] as const) {
        const size = pngSize(art[time]);
        const density = pack.lights?.[time]?.props[kind] ? size.w / art.w : pack.scale;
        expect(density).toBeGreaterThanOrEqual(pack.scale);
        expect(Number.isInteger(density)).toBe(true);
        expect(size).toEqual({ w: art.w * density, h: art.h * density });
      }
      if (art.glow) expect(art.glow.opacity).toBeGreaterThan(0);
      for (const [x, y] of [
        ...(art.bulbs?.bulbs ?? []),
        ...(art.bulbs?.star ? [art.bulbs.star] : []),
      ]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(art.w);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(art.h);
      }
    }
  });

  it('배치표의 소품은 등록된 종류이고 크기·빛 여부가 종류와 같으며 지도 안에 있다', () => {
    const layouts = [pack.home.layout, ...(pack.focus ? [pack.focus.layout] : [])];
    for (const layout of layouts)
      for (const p of layout.props) {
        const art = pack.props[p.kind];
        expect([p.kind, !!art]).toEqual([p.kind, true]);
        expect([p.kind, p.w, p.h]).toEqual([p.kind, art.w, art.h]);
        if (p.glow) expect([p.kind, !!art.glow]).toEqual([p.kind, true]);
        expect(p.x - p.w / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w / 2).toBeLessThanOrEqual(1536);
        expect(p.y - p.h).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(1024);
      }
  });

  it('집중섬 땅은 1536×1024 다', () => {
    if (pack.focus) expect(pngSize(pack.focus.ground)).toEqual({ w: 1536, h: 1024 });
  });

  it('전환 단계 섬 그림은 1536×1024 이고 단계 길이가 양수다', () => {
    if (!pack.transition) return;
    expect(pack.transition.stepMs).toBeGreaterThan(0);
    for (const stage of pack.transition.stages)
      for (const image of [stage.day, stage.night])
        expect(imageSize(image)).toEqual({ w: 1536, h: 1024 });
  });

  it('건물 겨울판은 원래 건물 자리(placement.json rect)와 같은 크기이고 프레임 수가 맞다', () => {
    for (const [id, art] of Object.entries(pack.buildings)) {
      expect(BUILDINGS).toContain(id);
      const rect = TILE_FACILITIES[id];
      expect(art!.day.length).toBe(art!.night.length);
      expect(art!.day.length).toBeGreaterThanOrEqual(1);
      expect(art!.day.length).toBeLessThanOrEqual(art!.frameCount);
      for (const image of [...art!.day, ...art!.night]) {
        const { w, h } = pngSize(image);
        const density = w / rect.w;
        expect(Number.isInteger(density)).toBe(true);
        expect(density).toBeGreaterThanOrEqual(1);
        expect(h).toBe(rect.h * density);
      }
    }
  });

  it.each(['day', 'night'] as const)(
    '%s 전구 조각은 해당 원화의 좌표와 픽셀 밀도에 맞다',
    (time) => {
      const check = (patch: BulbPatchArt, base: number, box: { w: number; h: number }) => {
        const scale = pngSize(base).w / box.w;
        expect(pngSize(patch.image)).toEqual({
          w: Math.round(patch.w * scale),
          h: Math.round(patch.h * scale),
        });
        expect(patch.x).toBeGreaterThanOrEqual(0);
        expect(patch.y).toBeGreaterThanOrEqual(0);
        expect(patch.x + patch.w).toBeLessThanOrEqual(box.w);
        expect(patch.y + patch.h).toBeLessThanOrEqual(box.h);
      };
      const layout = pack.lights?.[time];
      if (!layout) return;
      for (const [id, patch] of Object.entries(layout.buildings)) {
        const art = pack.buildings[id as keyof typeof pack.buildings];
        expect(art).toBeDefined();
        check(patch!, art![time][0], TILE_FACILITIES[id]);
      }
      for (const [id, patch] of Object.entries(layout.props)) {
        const art = pack.props[id];
        expect(art).toBeDefined();
        check(patch!, art[time], art);
      }
    },
  );

  it('방문 상인 그림 수·크기와 전구 자리가 맞다', () => {
    const m = pack.merchant;
    if (!m) return;
    const frame = { w: m.size * pack.scale, h: m.size * pack.scale };
    for (const set of [m.day, m.night, m.glow]) {
      expect(set.walk).toHaveLength(m.bulbs.walk.length);
      for (const image of [set.idle, ...set.walk]) expect(pngSize(image)).toEqual(frame);
    }
    for (const image of Object.values(m.portrait))
      expect(pngSize(image)).toEqual({ w: 512, h: 512 });
    for (const [x, y] of [...m.bulbs.idle, ...m.bulbs.walk.flat()]) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(m.size);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(m.size);
    }
    expect(m.bubbles.sell.length).toBeGreaterThan(0);
    expect(m.bubbles.owned.length).toBeGreaterThan(0);
    expect(m.footY).toBeGreaterThan(0);
    expect(m.footY).toBeLessThanOrEqual(1);
  });

  it('효과 그림은 그리는 크기의 scale 배다', () => {
    const { snow, footprints, sleigh, sparkle } = pack.effects;
    const square = (size: number) => ({ w: size * pack.scale, h: size * pack.scale });
    for (const image of snow?.flakes ?? []) expect(pngSize(image)).toEqual(square(snow!.size));
    for (const image of footprints ? [footprints.day, footprints.night] : [])
      expect(pngSize(image)).toEqual(square(footprints!.size));
    if (sleigh) {
      expect(sleigh.day).toHaveLength(sleigh.night.length);
      expect(sleigh.glow).toHaveLength(sleigh.night.length);
      for (const image of [...sleigh.day, ...sleigh.night, ...sleigh.glow])
        expect(pngSize(image)).toEqual({ w: sleigh.w * pack.scale, h: sleigh.h * pack.scale });
    }
    if (sparkle) expect(pngSize(sparkle.image)).toEqual(square(sparkle.size));
  });

  it('문구 키가 ko·en 에 모두 있다', () => {
    const m = pack.merchant;
    const keys = [
      pack.nameKey,
      pack.descriptionKey,
      ...(m
        ? [
            m.nameKey,
            ...m.bubbles.sell,
            ...m.bubbles.owned,
            ...Object.values(m.dialogs).flatMap((d) => [d.textKey, d.primaryKey, d.secondaryKey]),
          ]
        : []),
    ].filter((key): key is string => !!key);
    for (const key of keys) {
      expect([key, typeof lookup(ko, key)]).toEqual([key, 'string']);
      expect([key, typeof lookup(en, key)]).toEqual([key, 'string']);
    }
  });
});
