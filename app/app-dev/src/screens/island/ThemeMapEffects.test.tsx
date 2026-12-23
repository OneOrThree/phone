// 겨울 연출(단위 L) — 눈 판·썰매·발자국·반짝임이 언제 돌고 언제 멈추는지(배터리: 백그라운드·가려짐·모션 줄이기·저사양).
import React from 'react';
import { Animated, AppState, StyleSheet } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { initialState } from '@/services/model';
import { getIslandThemePack } from '@/assets/ota/themes';
import {
  createFootprintFeed,
  FOOTPRINT_MAX,
  FootprintLayer,
  themeEffectTier,
  THEME_EFFECT_TIERS,
  useBulbPhase,
} from './ThemeMapEffects';

jest.mock('@/utils/layout', () => ({
  useAppLayout: () => ({
    width: 402,
    height: 874,
    fontScale: 1,
    compact: false,
    landscape: false,
    tablet: false,
    contentWidth: 402,
    gutter: 20,
    modalWidth: 340,
    insets: { top: 52, bottom: 32, left: 0, right: 0 },
  }),
}));
jest.mock('./TileTerrainCanvas', () => {
  const { View } = require('react-native');
  return {
    ...jest.requireActual('./TileTerrainCanvas'),
    TileTerrainCanvas: (props: object) => <View testID="tile-terrain" {...props} />,
  };
});
const mockDevice = { totalMemory: null as number | null, deviceYearClass: null as number | null };
jest.mock('expo-device', () => ({
  get totalMemory() {
    return mockDevice.totalMemory;
  },
  get deviceYearClass() {
    return mockDevice.deviceYearClass;
  },
}));

// 절전 모드 — 처음 값과 켜고 끌 때의 알림을 테스트가 정한다.
const mockBattery = { low: false, listeners: new Set<(e: { lowPowerMode: boolean }) => void>() };
jest.mock('expo-battery', () => ({
  isLowPowerModeEnabledAsync: async () => mockBattery.low,
  addLowPowerModeListener: (l: (e: { lowPowerMode: boolean }) => void) => {
    mockBattery.listeners.add(l);
    return { remove: () => mockBattery.listeners.delete(l) };
  },
}));

const { FinalIsland } = require('./WorldMap') as typeof import('./WorldMap');
const { forgetShownIslandThemes } = require('./WorldMap') as typeof import('./WorldMap');
// 홈이 마지막으로 그린 테마 기억(모듈 수준)은 테스트마다 비운다 — 앞 테스트의 섬이 「돌아온 홈」으로 재생되지 않게.
beforeEach(() => forgetShownIslandThemes());
const pack = getIslandThemePack('christmas')!;
const HIDDEN = { includeHiddenElements: true } as const;

const winterState = (reduceMotion = false) => {
  const state = initialState(true);
  state.settings.reduceMotion = reduceMotion;
  const home = state.islands.find((x) => x.id === state.islandId)!;
  home.buildings = ['hall', 'board'];
  home.theme = 'christmas';
  return state;
};
const island = (props: Partial<React.ComponentProps<typeof FinalIsland>> = {}) => (
  <FinalIsland state={winterState()} dayNight="night" go={jest.fn()} build={jest.fn()} {...props} />
);

beforeEach(() => {
  jest.useFakeTimers();
  mockBattery.low = false;
  mockBattery.listeners.clear();
  mockDevice.totalMemory = null;
  mockDevice.deviceYearClass = null;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('저사양 판정은 메모리 3GB 미만 또는 2018년 이하 연식, 모르면 full', () => {
  expect(themeEffectTier(2 * 1024 ** 3, 2023)).toBe('low');
  expect(themeEffectTier(8 * 1024 ** 3, 2017)).toBe('low');
  expect(themeEffectTier(8 * 1024 ** 3, 2023)).toBe('full');
  expect(themeEffectTier(null, null)).toBe('full');
  expect(THEME_EFFECT_TIERS.low.snowLayers).toBeLessThan(THEME_EFFECT_TIERS.full.snowLayers);
  expect(THEME_EFFECT_TIERS.low.sleigh).toBe(false);
});

it('겨울 섬이면 눈 판(겹 3장)·밤 빛·전구 반짝임 루프를 그리고, 썰매는 4초 뒤 날아와 지나가면 떼어 낸다', async () => {
  const screen = await render(island());
  const snow = screen.getByTestId('theme-snow', HIDDEN);
  expect(snow.props.pointerEvents).toBe('none');
  expect(snow.children).toHaveLength(pack.baked!.snow.length);
  expect(screen.queryAllByTestId('theme-glow', HIDDEN).length).toBeGreaterThan(0);
  // 완공한 회관·게시판과 트리만 같은 전구 박자를 받는다.
  expect(screen.getAllByTestId('theme-bulb-patch', HIDDEN)).toHaveLength(3);
  expect(screen.queryByTestId('theme-sleigh')).toBeNull();
  await act(async () => jest.advanceTimersByTime(4000));
  expect(screen.getByTestId('theme-sleigh')).toBeTruthy();
  // 1536 + 300 지도 px 를 170 px/초로 가로지르면(≈10.8초) 뷰를 떼어 낸다.
  await act(async () => jest.advanceTimersByTime(11_500));
  expect(screen.queryByTestId('theme-sleigh')).toBeNull();
  await screen.unmount();
});

it('썰매는 지도 안의 모든 것 위 — 팻말·이름표가 든 지도 층과 눈 판보다 뒤 형제다(zIndex 없음)', async () => {
  const screen = await render(island());
  await act(async () => jest.advanceTimersByTime(4000));
  // 호스트 트리(JSON)에서 지도 뿌리 View 의 바로 아래 자식 순서를 본다 — 형제 순서가 곧 그리는 순서다.
  type J = { props: Record<string, any>; children: (J | string)[] | null };
  const find = (node: J | J[] | string | null, testID: string): J | null => {
    if (!node || typeof node === 'string') return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const hit = find(n, testID);
        if (hit) return hit;
      }
      return null;
    }
    if (node.props.testID === testID) return node;
    return find(node.children as J[], testID);
  };
  const root = find(screen.toJSON() as J, 'final-island-world')!;
  const kids = (root.children ?? []).filter((c): c is J => typeof c !== 'string');
  const indexOf = (testID: string) => kids.findIndex((c) => !!find(c, testID));
  const map = indexOf('facility-sign-overlay'), // 지도 손가락 변환 층(건물·소품·고양이·이름표·팻말)
    snow = indexOf('theme-snow'),
    sleigh = indexOf('theme-sleigh-layer');
  expect(map).toBeGreaterThanOrEqual(0);
  expect(snow).toBeGreaterThan(map);
  expect(sleigh).toBeGreaterThan(snow);
  // 레이아웃 전용 View 가 평탄화돼 지도 안 zIndex(소품·고양이·팻말)가 썰매와 형제가 돼도 썰매가 위다.
  const zOf = (n: J) => StyleSheet.flatten(n.props.style)?.zIndex as number | undefined;
  const allZ = (n: J | string): number[] =>
    typeof n === 'string' ? [] : [zOf(n) ?? 0, ...(n.children ?? []).flatMap(allZ)];
  const sleighZ = zOf(kids[sleigh])!;
  expect(sleighZ).toBeGreaterThan(Math.max(...allZ(kids[map]), ...allZ(kids[snow])));
  expect(kids[sleigh].props.collapsable).toBe(false);
  expect(screen.getByTestId('theme-sleigh')).toBeTruthy();
  await screen.unmount();
});

it('낮과 밤 모두 트리·처마는 해당 시간대 전구만 쓰고, 가로등은 밤 빛을 유지한다', async () => {
  const screen = await render(island());
  const glows = screen.getAllByTestId('theme-glow', HIDDEN);
  expect(glows.some((g) => String(g.props.source.testUri).includes('glow-xmas-tree'))).toBe(false);
  expect(glows.some((g) => String(g.props.source.testUri).includes('glow-lamp-post'))).toBe(true);
  expect(screen.queryByTestId('theme-twinkle-0', HIDDEN)).toBeNull();
  await screen.rerender(island({ dayNight: 'day' }));
  const patches = screen.getAllByTestId('theme-bulb-patch', HIDDEN);
  expect(patches).toHaveLength(3);
  expect(patches.every((p) => String(p.props.source.testUri).includes('/lights/day/'))).toBe(true);
  expect(screen.queryByTestId('theme-twinkle-0', HIDDEN)).toBeNull();
  await screen.rerender(island({ dayNight: 'day', state: winterState(true) }));
  expect(screen.queryByTestId('theme-bulb-patch', HIDDEN)).toBeNull();
  await screen.unmount();
});

it('홀짝 전환은 850ms마다 공용 값 하나만 바꾸고 React를 다시 렌더하지 않는다', async () => {
  let renders = 0;
  let clock: Animated.Value | null = null;
  function Probe({ running }: { running: boolean }) {
    renders++;
    clock = useBulbPhase(running);
    return null;
  }
  const screen = await render(<Probe running />);
  const writes = jest.spyOn(clock!, 'setValue');
  const initial = renders;
  await act(async () => jest.advanceTimersByTime(1700));
  expect(writes.mock.calls).toEqual([[1], [0]]);
  expect(renders).toBe(initial);
  await screen.rerender(<Probe running={false} />);
  writes.mockClear();
  await act(async () => jest.advanceTimersByTime(2550));
  expect(writes).not.toHaveBeenCalled();
  await screen.unmount();
});

it('모션 줄이기면 눈·썰매를 그리지 않고 반짝임은 고정 밝기로 서 있다', async () => {
  const screen = await render(island({ state: winterState(true) }));
  expect(screen.queryByTestId('theme-snow', HIDDEN)).toBeNull();
  await act(async () => jest.advanceTimersByTime(5000));
  expect(screen.queryByTestId('theme-sleigh')).toBeNull();
  expect(screen.queryByTestId('theme-bulb-patch', HIDDEN)).toBeNull();
  await screen.unmount();
});

it('앱이 백그라운드로 가면 눈 판을 떼어 내고, 돌아오면 다시 붙인다', async () => {
  const listeners: ((s: string) => void)[] = [];
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, cb) => {
    listeners.push(cb as (s: string) => void);
    return { remove: jest.fn() } as never;
  });
  const listener = (s: string) => listeners.forEach((l) => l(s));
  const screen = await render(island());
  expect(screen.getByTestId('theme-snow', HIDDEN)).toBeTruthy();
  await act(async () => listener('background'));
  expect(screen.queryByTestId('theme-snow', HIDDEN)).toBeNull();
  await act(async () => listener('active'));
  expect(screen.getByTestId('theme-snow', HIDDEN)).toBeTruthy();
  await screen.unmount();
});

it('절전 모드(저전력·배터리 세이버)면 눈을 떼고 반짝임을 세우며, 켜고 끌 때 바로 바뀐다', async () => {
  mockBattery.low = true;
  const screen = await render(island());
  await act(async () => {});
  expect(screen.queryByTestId('theme-snow', HIDDEN)).toBeNull();
  expect(screen.queryByTestId('theme-bulb-patch', HIDDEN)).toBeNull();
  await act(async () => mockBattery.listeners.forEach((l) => l({ lowPowerMode: false })));
  expect(screen.getByTestId('theme-snow', HIDDEN)).toBeTruthy();
  await act(async () => mockBattery.listeners.forEach((l) => l({ lowPowerMode: true })));
  expect(screen.queryByTestId('theme-snow', HIDDEN)).toBeNull();
  await screen.unmount();
});

it('시트 뒤에 깔린 홈(showActions=false)은 멈추고, 테마 미리보기면 그대로 돈다', async () => {
  const hidden = await render(island({ showActions: false }));
  expect(hidden.queryByTestId('theme-snow', HIDDEN)).toBeNull();
  await hidden.unmount();
  const preview = await render(
    island({ state: { ...winterState() }, showActions: false, themePreviewId: 'christmas' }),
  );
  expect(preview.getByTestId('theme-snow', HIDDEN)).toBeTruthy();
  await preview.unmount();
});

it('저사양 기기는 눈 판 1장, 썰매 없음', async () => {
  mockDevice.totalMemory = 2 * 1024 ** 3;
  const screen = await render(island());
  expect(screen.getByTestId('theme-snow', HIDDEN).children).toHaveLength(1);
  await act(async () => jest.advanceTimersByTime(5000));
  expect(screen.queryByTestId('theme-sleigh')).toBeNull();
  await screen.unmount();
});

describe('눈길 발자국', () => {
  const art = pack.effects.footprints!;

  it('13px 넘게 걸을 때마다 찍고, 6초 뒤 옅어져 사라지며, 동시에 남는 수는 상한까지', async () => {
    const feed = createFootprintFeed();
    const screen = await render(<FootprintLayer feed={feed} art={art} scale={1} night={false} />);
    await act(async () => feed.emit({ x: 600, y: 600 }, { x: 605, y: 600 }));
    expect(screen.queryAllByTestId('theme-footprint')).toHaveLength(0);
    await act(async () => feed.emit({ x: 605, y: 600 }, { x: 620, y: 600 }));
    expect(screen.queryAllByTestId('theme-footprint')).toHaveLength(1);
    for (let i = 0; i < FOOTPRINT_MAX + 10; i++)
      await act(async () => feed.emit({ x: 600, y: 600 + i * 15 }, { x: 600, y: 615 + i * 15 }));
    expect(screen.queryAllByTestId('theme-footprint')).toHaveLength(FOOTPRINT_MAX);
    await act(async () => jest.advanceTimersByTime(6500));
    expect(screen.queryAllByTestId('theme-footprint')).toHaveLength(0);
    await screen.unmount();
  });

  it('모닥불 가까이는 더 옅게 찍는다', async () => {
    const feed = createFootprintFeed();
    const screen = await render(<FootprintLayer feed={feed} art={art} scale={1} night />);
    await act(async () => feed.emit({ x: 460, y: 470 }, { x: 475, y: 483 }));
    await act(async () => feed.emit({ x: 900, y: 700 }, { x: 915, y: 700 }));
    const [near, far] = screen
      .getAllByTestId('theme-footprint')
      .map((n) => StyleSheet.flatten(n.props.style).opacity as number);
    expect(near).toBeCloseTo(0.8 * 0.4, 1);
    expect(far).toBeCloseTo(0.8, 1);
    await screen.unmount();
  });

  it('홈 고양이가 걸으면 지도에 발자국이 찍힌다', async () => {
    // 고양이 걸음(ValueXY)만 95ms 타이머로 끝내 세그먼트마다 콜백이 돌게 한다(다른 애니메이션은 멈춘 채로 둔다).
    jest.spyOn(Animated, 'timing').mockImplementation(
      (value, config) =>
        ({
          start: (callback?: Animated.EndCallback) => {
            if (!(value instanceof Animated.ValueXY)) return;
            setTimeout(() => {
              value.setValue(config.toValue as never);
              callback?.({ finished: true });
            }, 95);
          },
          stop: jest.fn(),
          reset: jest.fn(),
        }) as unknown as Animated.CompositeAnimation,
    );
    const screen = await render(island());
    await act(async () => jest.advanceTimersByTime(300));
    const { fireEvent } = require('@testing-library/react-native');
    const { buildingNames } = require('@/services/model');
    await fireEvent.press(screen.getByLabelText(buildingNames.board));
    for (let i = 0; i < 20; i++) await act(async () => jest.advanceTimersByTime(100));
    expect(screen.queryAllByTestId('theme-footprint').length).toBeGreaterThan(0);
    await screen.unmount();
  });
});
