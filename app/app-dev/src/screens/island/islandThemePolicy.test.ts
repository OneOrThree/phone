/**
 * 섬 테마 화면 판정 — 방문 상인이 나올 조건(주민·구경꾼·시즌 밖·이미 그 테마)과 회관 「섬 꾸미기」 목록(보유·미보유·적용 중).
 */
import { ISLAND_THEME_PACKS } from '@/assets/ota/themes';
import {
  decorOptions,
  islandThemeFromEvent,
  visitingMerchantFor,
} from '@/screens/island/islandThemePolicy';
import { homeIsland, reducer, viewIsland } from '@/services/model';
import { initialState } from '@/services/model/fixtures';

// 테마 이름을 하드코딩하지 않는다 — 등록표에서 상인이 있는 첫 팩을 쓴다.
const pack = ISLAND_THEME_PACKS.find((p) => p.merchant)!;
const NOW = Date.parse('2026-12-10T12:00:00+09:00');
const season = [{ themeId: pack.id, claimUntil: '2027-01-21T00:00:00+09:00' }];

describe('visitingMerchantFor', () => {
  it('시즌 중 주민 홈이면 나오고, 이 섬이 아직 그 테마가 아니면 sell', () => {
    const pick = visitingMerchantFor({
      seasonal: season,
      resident: true,
      currentThemeId: 'default',
      now: NOW,
    });
    expect(pick?.pack.id).toBe(pack.id);
    expect(pick?.mode).toBe('sell');
  });

  it('구경 온 사람(주민 아님)에게는 나오지 않는다', () => {
    expect(
      visitingMerchantFor({ seasonal: season, resident: false, currentThemeId: pack.id, now: NOW }),
    ).toBeNull();
  });

  it('1월 20일 마지막 밀리초까지 루돌프가 나타나고 다음 자정에 사라진다', () => {
    const at = (now: number) =>
      visitingMerchantFor({ seasonal: season, resident: true, currentThemeId: 'default', now });
    const end = Date.parse('2027-01-21T00:00:00+09:00');
    expect(at(end - 1)?.pack.id).toBe(pack.id);
    expect(at(end)).toBeNull();
  });

  it('시즌 밖(claimUntil 지남·목록 없음)이면 나오지 않는다', () => {
    expect(
      visitingMerchantFor({
        seasonal: season,
        resident: true,
        currentThemeId: 'default',
        now: Date.parse('2027-01-21T00:00:01+09:00'),
      }),
    ).toBeNull();
    expect(
      visitingMerchantFor({ seasonal: [], resident: true, currentThemeId: 'default', now: NOW }),
    ).toBeNull();
  });

  it('등록표에 없는 테마는 건너뛴다', () => {
    expect(
      visitingMerchantFor({
        seasonal: [{ themeId: 'unknown-theme', claimUntil: '2027-01-21T00:00:00+09:00' }],
        resident: true,
        currentThemeId: 'default',
        now: NOW,
      }),
    ).toBeNull();
  });

  it('이 섬이 이미 그 테마면 owned', () => {
    expect(
      visitingMerchantFor({ seasonal: season, resident: true, currentThemeId: pack.id, now: NOW })
        ?.mode,
    ).toBe('owned');
  });
});

describe('decorOptions', () => {
  it('이전 소다 섬이 적용된 경우에도 기본 테마 한 개만 표시한다', () => {
    expect(decorOptions([], ['soda-theme'], 'soda-theme')).toEqual([
      { id: 'default', applied: true, pack: null },
    ]);
  });
  it('안 가진 테마는 남이 켜 두었어도 목록에 없다 — 기본 섬만, 적용 중 표시도 없다', () => {
    const options = decorOptions([], [], pack.id);
    expect(options.map((o) => [o.id, o.applied])).toEqual([['default', false]]);
  });

  it('개인 보유 테마는 기본 섬 뒤에 나오고 지금 켜진 것만 applied', () => {
    expect(decorOptions([pack.id], [], 'default').map((o) => [o.id, o.applied])).toEqual([
      ['default', true],
      [pack.id, false],
    ]);
    expect(decorOptions([pack.id], [], pack.id).map((o) => [o.id, o.applied])).toEqual([
      ['default', false],
      [pack.id, true],
    ]);
  });

  it('섬 공동 보유 테마도 쓰고, 팩이 없는 테마·중복은 뺀다', () => {
    expect(decorOptions([pack.id, 'pine'], [pack.id], null).map((o) => o.id)).toEqual([
      'default',
      pack.id,
    ]);
  });
});

describe('SHOP_SYNC 개인 섬 테마', () => {
  const inventory = {
    clothes: [],
    decor: [],
    hulls: ['raft'],
    islandThemes: [pack.id],
    seasonalIslandThemes: season,
    inventoryVersion: 1,
    equipped: { clothes: null, decor: null, hull: 'raft', position: 'front', version: 1 },
  };

  it('내 보유·시즌 테마를 state 에 옮기고, 로그아웃하면 버린다', () => {
    const synced = reducer(initialState(), { type: 'SHOP_SYNC', myInventory: inventory } as any);
    expect(synced.islandThemes).toEqual([pack.id]);
    expect(synced.seasonalIslandThemes).toEqual(season);
    const out = reducer(synced, { type: 'LOGOUT' } as any);
    expect(out.islandThemes).toBeUndefined();
    expect(out.seasonalIslandThemes).toBeUndefined();
  });

  it('옛 서버(키 없음)면 비운다', () => {
    const { islandThemes: _a, seasonalIslandThemes: _b, ...old } = inventory;
    const synced = reducer(initialState(), { type: 'SHOP_SYNC', myInventory: old } as any);
    expect(synced.islandThemes).toEqual([]);
    expect(synced.seasonalIslandThemes).toEqual([]);
  });
});

describe('서버 섬의 island.theme', () => {
  const ISLAND = '11111111-2222-4333-8444-555555555555';
  const summary = (id: string, themeId: string | null) => ({
    id,
    name: '섬',
    intro: '',
    visibility: 'public',
    approvalRequired: false,
    memberCount: 1,
    maxMembers: 10,
    membershipStatus: 'member',
    joinRequestId: null,
    growthStage: null,
    themeId,
  });
  const state = (themeId: string | null, visit?: ReturnType<typeof summary>) =>
    ({
      ...initialState(true),
      visitingIslandId: visit?.id ?? null,
      serverIslands: {
        memberships: [summary(ISLAND, themeId)],
        currentIslandId: ISLAND,
        lossReason: null,
        candidates: [],
        nextCursor: null,
        visit: visit ? { island: visit, buildings: [] } : null,
        joinRequests: [],
        requestStatus: [],
      },
    }) as any;

  it('응답의 island.themeId 로 채우고, 옛 서버(null)는 기본 섬', () => {
    expect(homeIsland(state(pack.id)).theme).toBe(pack.id);
    expect(homeIsland(state('default')).theme).toBe('default');
    expect(homeIsland(state(null)).theme).toBe('default');
  });

  it('구경 온 섬도 그 섬 themeId 를 쓴다', () => {
    const other = summary('22222222-2222-4333-8444-555555555555', pack.id);
    expect(viewIsland(state('default', other)).theme).toBe(pack.id);
  });
});

describe('islandThemeFromEvent', () => {
  const ISLAND = '11111111-2222-4333-8444-555555555555';
  const event = (over: Record<string, unknown> = {}, payload: Record<string, unknown> = {}) => ({
    eventId: 'e1',
    schemaVersion: 1,
    type: 'island.appearance.updated',
    islandId: ISLAND,
    aggregateVersion: 6,
    occurredAt: '2026-12-05T00:00:00Z',
    payload: {
      islandThemeId: pack.id,
      buildingThemes: {},
      version: 6,
      islandThemeAppliedBy: 'u1',
      ...payload,
    },
    ...over,
  });

  it('이 섬의 공동 외양 사건이면 지금 테마 ID', () => {
    expect(islandThemeFromEvent(event(), ISLAND)).toBe(pack.id);
    expect(islandThemeFromEvent(event({}, { islandThemeId: 'default' }), ISLAND)).toBe('default');
  });

  it('다른 섬·다른 사건·모양 불량은 null', () => {
    expect(islandThemeFromEvent(event(), 'other')).toBeNull();
    expect(islandThemeFromEvent(event({ type: 'member.appearance.updated' }), ISLAND)).toBeNull();
    expect(islandThemeFromEvent(event({ schemaVersion: 2 }), ISLAND)).toBeNull();
    expect(islandThemeFromEvent(event({}, { islandThemeId: null }), ISLAND)).toBeNull();
    expect(islandThemeFromEvent(null, ISLAND)).toBeNull();
  });
});
