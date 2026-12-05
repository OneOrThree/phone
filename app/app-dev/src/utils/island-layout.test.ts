import { legacyLayoutOffsets } from './island-layout';

describe('legacyLayoutOffsets', () => {
  // 서버 기본 템플릿 — placement.json rect 발밑에서 유도한 셀과 같다.
  const defaults = {
    hall: { x: 69, y: 25 },
    board: { x: 58, y: 23 },
    gram: { x: 23, y: 46 },
    library: { x: 80, y: 59 },
    mail: { x: 20, y: 56 },
    tower: { x: 13, y: 21 },
    shop: { x: 38, y: 76 },
  } as const;
  const layoutOf = (cells: Partial<Record<keyof typeof defaults, { x: number; y: number }>>) => ({
    schemaVersion: 1,
    templateVersion: 2,
    mapId: 'home',
    buildings: Object.entries(cells).map(([id, cell]) => ({
      id: id as keyof typeof defaults,
      cell,
    })),
  });

  it('오프셋 기준(placement.json canvas)과 그리는 기준(world-v2 home 격자)이 같은 px 크기다', () => {
    const placement = require('@/assets/backgrounds/island/placement.json');
    const grids = require('@/constants/world-v2.json');
    expect(placement.canvas).toEqual([grids.home.w, grids.home.h]);
  });

  it('기본 템플릿이면 모든 건물 이동량이 정확히 0', () => {
    const out = legacyLayoutOffsets(layoutOf(defaults));
    expect(Object.keys(out)).toHaveLength(7);
    for (const o of Object.values(out)) expect(o).toEqual({ x: 0, y: 0 });
  });

  it('옮긴 셀은 셀 차 × (15.36, 10.24) px 만큼 이동한다', () => {
    const out = legacyLayoutOffsets(layoutOf({ ...defaults, hall: { x: 71, y: 31 } }));
    expect(out.hall!.x).toBeCloseTo(2 * 15.36, 6);
    expect(out.hall!.y).toBeCloseTo(6 * 10.24, 6);
    expect(out.shop).toEqual({ x: 0, y: 0 });
  });

  it.each([
    ['layout 없음', undefined],
    [
      'templateVersion 없음(구 새마을 템플릿 행)',
      { ...layoutOf({ hall: { x: 71, y: 31 } }), templateVersion: undefined },
    ],
    ['schemaVersion 2', { ...layoutOf({ hall: { x: 71, y: 31 } }), schemaVersion: 2 }],
    ['mapId 다름', { ...layoutOf({ hall: { x: 71, y: 31 } }), mapId: 'other' }],
    ['cell 범위 밖', layoutOf({ hall: { x: 100, y: 31 } })],
  ])('%s 이면 이동 없음(빈 객체)', (_name, layout) => {
    expect(legacyLayoutOffsets(layout)).toEqual({});
  });
});
