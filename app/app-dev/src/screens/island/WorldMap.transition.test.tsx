// 섬 테마 바닥 전환 — 이 섬 홈을 보는 동안 테마 값이 바뀔 때만 단계별로 재생하고, 방향·단계 순서·아틀라스 교체 시점·끝난 뒤
// 덮개 없음·모션 줄이기·저사양·미리보기·섬 바꿈에는 바로 바뀌는지 본다. 지형 캔버스는 받은 props 만 드러내는 호스트 뷰다.
import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { initialState } from '@/services/model';
import { getIslandThemePack } from '@/assets/ota/themes';
import { islandTerrain } from './IslandOcean';
import { planThemeTransition } from './themeMap';
import { TRANSITION_PRELOAD_MS, TRANSITION_READY_FALLBACK_MS } from './ThemeTransitionCover';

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
    floatingWidth: 362,
    insets: { top: 52, bottom: 32, left: 0, right: 0 },
  }),
}));
// 지형 캔버스가 새로 떴는지(옛 아틀라스를 놓았는지) 세려고 마운트 수를 센다.
let mockTerrainMounts = 0;
jest.mock('./TileTerrainCanvas', () => {
  const { View } = require('react-native');
  const { useEffect } = require('react');
  return {
    ...jest.requireActual('./TileTerrainCanvas'),
    TileTerrainCanvas: (props: object) => {
      useEffect(() => {
        mockTerrainMounts++;
      }, []);
      return <View testID="tile-terrain" {...props} />;
    },
  };
});
const mockDevice = { totalMemory: null as number | null };
jest.mock('expo-device', () => ({
  get totalMemory() {
    return mockDevice.totalMemory;
  },
  deviceYearClass: null,
}));

const { FinalIsland } = require('./WorldMap') as typeof import('./WorldMap');
const { forgetShownIslandThemes } = require('./WorldMap') as typeof import('./WorldMap');
// 홈이 마지막으로 그린 테마 기억(모듈 수준)은 테스트마다 비운다 — 앞 테스트의 섬이 「돌아온 홈」으로 재생되지 않게.
beforeEach(() => forgetShownIslandThemes());
const pack = getIslandThemePack('christmas')!;
const STEP = pack.transition!.stepMs;
const HIDDEN = { includeHiddenElements: true } as const;

const stateWith = (theme: string, reduceMotion = false) => {
  const state = initialState(true);
  state.settings.reduceMotion = reduceMotion;
  state.islands.find((x) => x.id === state.islandId)!.theme = theme;
  return state;
};
type Screen = Awaited<ReturnType<typeof render>>;
const island = (state: ReturnType<typeof initialState>, extra: object = {}) => (
  <FinalIsland state={state} dayNight="day" go={jest.fn()} build={jest.fn()} {...extra} />
);
const terrain = (screen: Screen) => screen.getByTestId('tile-terrain').props;
const cover = (screen: Screen) => screen.queryByTestId('theme-transition', HIDDEN);
const frames = (screen: Screen) =>
  screen.queryAllByTestId(/^theme-transition-frame-/, HIDDEN).map((n) => n.props.source);
const props = (screen: Screen) => screen.queryAllByTestId(/^theme-prop-/, HIDDEN);
const advance = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  mockDevice.totalMemory = null;
  // 네이티브 드라이버 애니메이션을 그 길이 뒤에 끝나는 타이머로 바꿔 단계마다 콜백이 결정적으로 돈다.
  jest.spyOn(Animated, 'timing').mockImplementation(
    (value, config) =>
      ({
        start: (callback?: Animated.EndCallback) => {
          setTimeout(() => {
            (value as Animated.Value).setValue(config.toValue as never);
            callback?.({ finished: true });
          }, config.duration ?? 0);
        },
        stop: jest.fn(),
        reset: jest.fn(),
      }) as unknown as Animated.CompositeAnimation,
  );
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('전환 계획(planThemeTransition)', () => {
  const stages = pack.transition!.stages;
  it('기본 섬 → 테마는 단계 순서대로, 건물·소품은 마지막 단계에서 나타난다', () => {
    const plan = planThemeTransition('default', 'christmas', false, islandTerrain)!;
    expect(plan.frames).toEqual(stages.map((s) => s.day));
    expect(plan).toMatchObject({
      startOpaque: false,
      endMatchesTarget: false,
      objectsAt: 'final',
      propsFade: 'in',
      stepMs: STEP,
    });
  });
  it('테마 → 기본 섬은 같은 단계를 거꾸로, 소품은 첫 단계에서 사라진다(밤이면 밤 그림)', () => {
    const plan = planThemeTransition('christmas', 'default', true, islandTerrain)!;
    expect(plan.frames).toEqual(stages.map((s) => s.night).reverse());
    expect(plan).toMatchObject({ objectsAt: 'covered', propsFade: 'out' });
  });
  it('테마 → 다른 테마·모르는 테마·같은 값은 전환이 없다(바로 바꾼다)', () => {
    expect(planThemeTransition('christmas', 'christmas', false, islandTerrain)).toBeNull();
    expect(planThemeTransition('default', 'no-such', false, islandTerrain)).toBeNull();
    expect(planThemeTransition('default', 'default', false, islandTerrain)).toBeNull();
  });
  it('단계가 0개면 기본 섬 그림 한 장으로 크로스페이드 한 번', () => {
    const saved = pack.transition;
    (pack as { transition: unknown }).transition = { stepMs: STEP, stages: [] };
    try {
      expect(planThemeTransition('default', 'christmas', false, islandTerrain)).toMatchObject({
        frames: [islandTerrain.day],
        startOpaque: true,
        endMatchesTarget: false,
      });
      expect(planThemeTransition('christmas', 'default', false, islandTerrain)).toMatchObject({
        frames: [islandTerrain.day],
        startOpaque: false,
        endMatchesTarget: true,
      });
    } finally {
      (pack as { transition: unknown }).transition = saved;
    }
  });
});

it('섬에 들어올 때(첫 렌더)는 재생하지 않고 바로 테마 섬이다', async () => {
  const screen = await render(island(stateWith('christmas')));
  expect(cover(screen)).toBeNull();
  expect(terrain(screen).themeAtlas).toBe(pack.home.atlas);
  expect(props(screen).length).toBe(pack.home.layout.props.length);
  await screen.unmount();
});

it('기본 섬 → 테마: 1단계가 덮은 뒤 아틀라스를 바꾸고, 마지막 단계에서 소품이 나타나며, 끝나면 덮개가 없다', async () => {
  const screen = await render(island(stateWith('default')));
  const mounts = mockTerrainMounts;
  await screen.rerender(island(stateWith('christmas')));
  // 덮개가 단계 그림을 순서대로 쥐고, 덮기 전에는 아직 옛 바닥·옛 소품이다. 지도는 막힌다.
  expect(cover(screen)).not.toBeNull();
  expect(frames(screen)).toEqual(pack.transition!.stages.map((s) => s.day));
  expect(terrain(screen).themeAtlas).toBeNull();
  expect(props(screen)).toHaveLength(0);
  expect(screen.getByTestId('final-island-world').props.pointerEvents).toBe('none');
  // 전환 동안에도 눈 판은 내린다(소품·건물은 아직 기본 섬이어도).
  expect(screen.queryByTestId('theme-snow', HIDDEN)).not.toBeNull();
  // 그림 디코드 대기(테스트에선 onLoad 가 없어 대기 상한) → 1단계 덮기 → 아틀라스 교체(지형 캔버스를 새로 띄움).
  await advance(TRANSITION_PRELOAD_MS + STEP);
  expect(terrain(screen).themeAtlas).toBe(pack.home.atlas);
  expect(mockTerrainMounts).toBe(mounts + 1);
  expect(props(screen)).toHaveLength(0);
  // 2단계 → 마지막 단계 시작: 건물·소품이 새 테마로(소품은 opacity 0 에서 나타난다).
  await advance(STEP);
  expect(props(screen).length).toBe(pack.home.layout.props.length);
  expect(StyleSheet.flatten(props(screen)[0].props.style).opacity).toBe(0);
  // 새 아틀라스가 뜨면 덮개를 흐려 걷는다.
  await act(async () => terrain(screen).onImageReady());
  await advance(STEP);
  expect(cover(screen)).toBeNull();
  expect(screen.getByTestId('final-island-world').props.pointerEvents).toBeUndefined();
  expect(StyleSheet.flatten(props(screen)[0].props.style).opacity).toBeUndefined();
  await screen.unmount();
});

it('테마 → 기본 섬: 같은 단계를 거꾸로, 첫 단계가 덮으면 아틀라스·소품이 기본 섬으로', async () => {
  const screen = await render(island(stateWith('christmas')));
  await screen.rerender(island(stateWith('default')));
  expect(frames(screen)).toEqual(pack.transition!.stages.map((s) => s.day).reverse());
  expect(props(screen).length).toBe(pack.home.layout.props.length);
  await advance(TRANSITION_PRELOAD_MS + STEP);
  expect(terrain(screen).themeAtlas).toBeNull();
  expect(props(screen)).toHaveLength(0);
  await advance(STEP);
  await act(async () => terrain(screen).onImageReady());
  await advance(STEP);
  expect(cover(screen)).toBeNull();
  await screen.unmount();
});

it('새 아틀라스 소식이 없어도 상한 뒤에는 덮개를 걷는다', async () => {
  const screen = await render(island(stateWith('default')));
  await screen.rerender(island(stateWith('christmas')));
  await advance(TRANSITION_PRELOAD_MS + STEP * 2);
  expect(cover(screen)).not.toBeNull();
  await advance(TRANSITION_READY_FALLBACK_MS + STEP);
  expect(cover(screen)).toBeNull();
  await screen.unmount();
});

it('방금 받은 테마(themeAppliedId)는 재생하고, 미리보기(themePreviewId)를 드나들 때는 재생하지 않는다', async () => {
  const state = stateWith('default');
  const applied = await render(island(state));
  await applied.rerender(island(state, { themeAppliedId: 'christmas' }));
  expect(cover(applied)).not.toBeNull();
  await applied.unmount();

  const preview = await render(island(state));
  await preview.rerender(island(state, { themePreviewId: 'christmas' }));
  expect(cover(preview)).toBeNull();
  expect(terrain(preview).themeAtlas).toBe(pack.home.atlas);
  await preview.rerender(island(state));
  expect(cover(preview)).toBeNull();
  expect(terrain(preview).themeAtlas).toBeNull();
  await preview.unmount();
});

it('모션 줄이기·저사양 기기면 전환 없이 바로 바뀐다', async () => {
  const reduced = await render(island(stateWith('default', true)));
  await reduced.rerender(island(stateWith('christmas', true)));
  expect(cover(reduced)).toBeNull();
  expect(terrain(reduced).themeAtlas).toBe(pack.home.atlas);
  await reduced.unmount();

  mockDevice.totalMemory = 2 * 1024 ** 3;
  const low = await render(island(stateWith('default')));
  await low.rerender(island(stateWith('christmas')));
  expect(cover(low)).toBeNull();
  expect(terrain(low).themeAtlas).toBe(pack.home.atlas);
  await low.unmount();
});

it('다른 섬으로 바뀌면(섬 ID 가 다름) 재생하지 않는다', async () => {
  const state = stateWith('default');
  const other = state.islands.find((x) => x.id !== state.islandId)!;
  other.theme = 'christmas';
  const { WorldMap } = require('./WorldMap') as typeof import('./WorldMap');
  const screen = await render(<WorldMap state={state} islandId={state.islandId} dayNight="day" />);
  await screen.rerender(<WorldMap state={state} islandId={other.id} dayNight="day" />);
  expect(cover(screen)).toBeNull();
  expect(terrain(screen).themeAtlas).toBe(pack.home.atlas);
  await screen.unmount();
});

describe('홈으로 돌아왔을 때(회관에서 켜고 돌아옴)', () => {
  const { THEME_RETURN_REPLAY_DELAY_MS } = require('./WorldMap') as typeof import('./WorldMap');

  it('홈이 언마운트된 사이 테마가 바뀌었으면 돌아온 뒤 잠시 기다렸다가 기억한 테마 → 지금 테마로 재생한다', async () => {
    const first = await render(island(stateWith('default')));
    await first.unmount();
    // 회관에서 켬(홈은 언마운트돼 있다) → 홈으로 돌아옴
    const back = await render(island(stateWith('christmas')));
    // 화면 전환이 끝나기 전에는 기억한 기본 섬을 그린 채 기다린다.
    expect(cover(back)).toBeNull();
    expect(terrain(back).themeAtlas).toBeNull();
    expect(props(back)).toHaveLength(0);
    await advance(THEME_RETURN_REPLAY_DELAY_MS);
    expect(cover(back)).not.toBeNull();
    expect(frames(back)).toEqual(pack.transition!.stages.map((s) => s.day));
    await advance(TRANSITION_PRELOAD_MS + STEP * 2);
    await act(async () => terrain(back).onImageReady());
    await advance(STEP);
    expect(cover(back)).toBeNull();
    expect(terrain(back).themeAtlas).toBe(pack.home.atlas);
    await back.unmount();
    // 다 보였으니 다음에 돌아와도 같은 테마면 재생하지 않는다.
    const again = await render(island(stateWith('christmas')));
    await advance(THEME_RETURN_REPLAY_DELAY_MS + 50);
    expect(cover(again)).toBeNull();
    await again.unmount();
  });

  it('끄고 돌아와도 거꾸로 재생한다', async () => {
    const first = await render(island(stateWith('christmas')));
    await first.unmount();
    const back = await render(island(stateWith('default')));
    expect(terrain(back).themeAtlas).toBe(pack.home.atlas);
    await advance(THEME_RETURN_REPLAY_DELAY_MS);
    expect(frames(back)).toEqual(pack.transition!.stages.map((s) => s.day).reverse());
    await back.unmount();
  });

  it('앱을 새로 켠 첫 진입(기억 없음)·구경 온 섬·모션 줄이기에서는 재생하지 않는다', async () => {
    const fresh = await render(island(stateWith('christmas')));
    await advance(THEME_RETURN_REPLAY_DELAY_MS + 50);
    expect(cover(fresh)).toBeNull();
    await fresh.unmount();

    forgetShownIslandThemes();
    const home = await render(island(stateWith('default')));
    await home.unmount();
    const reduced = await render(island(stateWith('christmas', true)));
    await advance(THEME_RETURN_REPLAY_DELAY_MS + 50);
    expect(cover(reduced)).toBeNull();
    expect(terrain(reduced).themeAtlas).toBe(pack.home.atlas);
    await reduced.unmount();

    // 구경: 다른 섬은 기억하지도 재생하지도 않는다.
    forgetShownIslandThemes();
    const state = stateWith('default');
    const other = state.islands.find((x) => x.id !== state.islandId)!;
    const { WorldMap } = require('./WorldMap') as typeof import('./WorldMap');
    const visit = await render(<WorldMap state={state} islandId={other.id} dayNight="day" />);
    await visit.unmount();
    other.theme = 'christmas';
    const revisit = await render(<WorldMap state={state} islandId={other.id} dayNight="day" />);
    await advance(THEME_RETURN_REPLAY_DELAY_MS + 50);
    expect(cover(revisit)).toBeNull();
    await revisit.unmount();
  });

  it('미리보기 값은 기억하지 않는다 — 미리보기만 보고 돌아오면 재생하지 않는다', async () => {
    const state = stateWith('default');
    const first = await render(island(state, { themePreviewId: 'christmas' }));
    await first.unmount();
    const back = await render(island(stateWith('default')));
    await advance(THEME_RETURN_REPLAY_DELAY_MS + 50);
    expect(cover(back)).toBeNull();
    await back.unmount();
  });

  it('홈이 가려졌다(showActions=false) 드러날 때도, 가려진 사이 바뀌었으면 재생한다', async () => {
    const screen = await render(island(stateWith('default')));
    // 시트·안내가 홈을 덮음 → 그 사이 회관 등에서 켬
    await screen.rerender(island(stateWith('default'), { showActions: false }));
    await screen.rerender(island(stateWith('christmas'), { showActions: false }));
    expect(cover(screen)).toBeNull();
    // 다시 드러남 → 기억한 기본 섬으로 되돌려 놓고 잠시 뒤 재생
    await screen.rerender(island(stateWith('christmas')));
    expect(terrain(screen).themeAtlas).toBeNull();
    await advance(THEME_RETURN_REPLAY_DELAY_MS);
    expect(cover(screen)).not.toBeNull();
    await screen.unmount();
  });
});
