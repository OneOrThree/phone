import fs from 'node:fs';
import path from 'node:path';
import grids from '@/constants/world-v2.json';
import { onLand } from '@/utils/world-grid';
import { loadNav, navPath } from '@/utils/nav-path';
import { cellCenterToWorld, imageToWorld, worldToImage } from '@/utils/worldCoords';
import home from './home.map.json';
import nav from './nav.json';
import legacyDoorCoords from '@/constants/legacy-doors.json';
const {
  build,
  center,
  edgeOpen,
  TREE_POT_BLOCKED,
  GRAM_OLD_SITE_OPENED,
} = require('../../../../scripts/build-nav-fixture.cjs');

// 문 좌표 정본은 WorldMap 과 fixture 스크립트가 같이 읽는 legacy-doors.json.
const DOORS = legacyDoorCoords.doors;
const open = (cx: number, cy: number) => nav.walkable[cy * nav.columns + cx] === '1';
const size = { imageWidth: 1536, imageHeight: 1024 };

describe('v1 nav fixture (기존 마을)', () => {
  it('legacy-doors.json 의 문 키가 WorldMap 이 만드는 문 키와 같다', () => {
    const { legacyDoors: built } = require('@/screens/island/WorldMap');
    expect(Object.keys(built).sort()).toEqual(Object.keys(legacyDoorCoords.doors).sort());
  });

  it('스키마 모양', () => {
    expect(home).toMatchObject({
      mapId: 'home',
      coordinateVersion: 1,
      imageWidth: grids.home.w,
      imageHeight: grids.home.h,
      nav: { columns: 100, rows: 100 },
    });
    expect(home).not.toHaveProperty('objectsCatalog');
    expect(nav.walkable).toHaveLength(10000);
    expect(nav.traversalCost).toHaveLength(10000);
  });

  it('통행 셀은 셀 중심에서 onLand(grids.home) 와 같다(트리 화분 막은 칸·옛 축음기 자리 연 칸만 예외)', () => {
    let n = 0;
    for (let cy = 0; cy < 100; cy++)
      for (let cx = 0; cx < 100; cx++) {
        const p = { x: ((cx + 0.5) * 1536) / 100, y: ((cy + 0.5) * 1024) / 100 };
        const potBlocked = TREE_POT_BLOCKED.some(([bx, by]: number[]) => bx === cx && by === cy);
        if (potBlocked) {
          expect(open(cx, cy)).toBe(false);
          expect(onLand(grids.home, p)).toBe(true); // 원래 걷던 칸만 막았다
          continue;
        }
        const gramOpened = GRAM_OLD_SITE_OPENED.some(
          ([bx, by]: number[]) => bx === cx && by === cy,
        );
        if (gramOpened) {
          expect(open(cx, cy)).toBe(true);
          expect(onLand(grids.home, p)).toBe(false); // 원래 축음기가 막던 칸만 열었다
          n++;
          continue;
        }
        expect(open(cx, cy)).toBe(onLand(grids.home, p));
        if (open(cx, cy)) n++;
      }
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(10000);
    expect(open(0, 0)).toBe(false); // 바다
  });

  it('길은 원화에 그려져 비용은 전 셀 잔디 27 하나', () => {
    expect(new Set(nav.traversalCost)).toEqual(new Set([27]));
  });

  it('buildingCells 는 건물 7종 모두 빈 배열(기존 격자는 건설로 바뀌지 않는다)', () => {
    expect(nav.buildingCells).toEqual({
      hall: [],
      library: [],
      shop: [],
      tower: [],
      board: [],
      gram: [],
      mail: [],
    });
  });

  it('입구 7곳·스폰은 걸을 수 있고 스폰에서 전부 도달한다', () => {
    const g = loadNav(nav as any);
    const spawn = nav.spawns.character;
    expect(open(spawn.cx, spawn.cy)).toBe(true);
    const from = cellCenterToWorld(spawn);
    expect(Object.keys(nav.entrances).sort()).toEqual(
      ['board', 'gram', 'hall', 'library', 'mail', 'shop', 'tower'],
    );
    for (const en of Object.values(nav.entrances)) {
      expect(open(en.cx, en.cy)).toBe(true);
      const route = navPath(g, from, cellCenterToWorld(en));
      expect(route[route.length - 1]).toEqual(cellCenterToWorld(en));
    }
  });

  it('입구 셀은 문 px(화면에서 옮겨 그리는 건물은 옮긴 문) 에서 한 셀 대각 거리 안이다', () => {
    const offsets = legacyDoorCoords.drawOffsets as Record<string, { x: number; y: number }>;
    for (const [id, door] of Object.entries(DOORS).filter(([id]) => id in nav.entrances)) {
      const o = offsets[id] ?? { x: 0, y: 0 };
      const d = { x: door.x + o.x, y: door.y + o.y };
      const c = worldToImage(cellCenterToWorld((nav.entrances as any)[id]), size);
      expect(Math.hypot(c.x - d.x, c.y - d.y)).toBeLessThan(Math.hypot(15.36, 10.24) * 2);
    }
  });

  it('스폰에서 부두 끝(뗏목 문)까지 걸어간다', () => {
    const g = loadNav(nav as any);
    const route = navPath(
      g,
      cellCenterToWorld(nav.spawns.character),
      imageToWorld(DOORS.raft, size),
    );
    const end = worldToImage(route[route.length - 1], size);
    expect(Math.hypot(end.x - DOORS.raft.x, end.y - DOORS.raft.y)).toBeLessThan(20);
  });

  it('blockedEdges 는 선분 내부 31점 재계산과 같다', () => {
    const found: number[][] = [];
    for (let i = 0; i < 10000; i++) {
      const cx = i % 100,
        cy = Math.floor(i / 100);
      if (!open(cx, cy)) continue;
      if (cx < 99 && open(cx + 1, cy) && !edgeOpen(center(cx, cy), center(cx + 1, cy)))
        found.push([i, i + 1]);
      if (cy < 99 && open(cx, cy + 1) && !edgeOpen(center(cx, cy), center(cx, cy + 1)))
        found.push([i, i + 100]);
    }
    expect(found).toEqual(nav.blockedEdges);
  });

  it('두 번 생성해도, 커밋된 파일과도 바이트가 같다', () => {
    const a = build();
    expect(build()).toEqual(a);
    expect(Object.keys(a).sort()).toEqual(['home.map.json', 'nav.json']);
    for (const f of Object.keys(a))
      expect(fs.readFileSync(path.join(__dirname, f), 'utf8')).toBe(a[f]);
    expect(fs.existsSync(path.join(__dirname, 'objects.json'))).toBe(false);
  });
});
