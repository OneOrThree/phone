// 홈 섬 테마 그리기(단위 A·E·I·G 지도 부분) — 테마 없을 때 기존 그림 그대로, 테마가 켜지면 아틀라스·소품·겨울 건물·
// 앞뒤 정렬·방문 상인이 그려지는지 본다. Skia 캔버스는 mock 에서 이미지가 null 이라 받은 props 만 호스트 뷰로 드러낸다.
import React from 'react';
import { Animated, StyleSheet } from 'react-native';
import { act, fireEvent, render, within } from '@testing-library/react-native';
import { buildingNames, initialState } from '@/services/model';
import { t } from '@/i18n';
import { getIslandThemePack } from '@/assets/ota/themes';
import legacyDoorCoords from '@/constants/legacy-doors.json';
import { makeDepthZ, DEPTH_BASE_Z, themeBuildingFrames } from './themeMap';
import { TILE_FACILITIES, TILE_GRAM_OFFSET } from './tileFacilities';
import {
  createMerchantRuntime,
  MERCHANT_RESUME_MS,
  MERCHANT_TALK_MS,
  VisitingMerchant,
} from './VisitingMerchant';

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
let mockMapRenders = 0;
jest.mock('./IslandOcean', () => {
  const actual = jest.requireActual('./IslandOcean');
  return {
    ...actual,
    IslandOcean: (props: object) => {
      mockMapRenders++;
      return actual.IslandOcean(props);
    },
  };
});

const { FinalIsland } = require('./WorldMap') as typeof import('./WorldMap');
const { forgetShownIslandThemes } = require('./WorldMap') as typeof import('./WorldMap');
// 홈이 마지막으로 그린 테마 기억(모듈 수준)은 테스트마다 비운다 — 앞 테스트의 섬이 「돌아온 홈」으로 재생되지 않게.
beforeEach(() => forgetShownIslandThemes());
const pack = getIslandThemePack('christmas')!;
// 소품·말풍선은 스크린리더에서 숨긴 장식이라 숨은 요소까지 찾는다.
const HIDDEN = { includeHiddenElements: true } as const;
const flat = (style: unknown) => StyleSheet.flatten(style as never) as Record<string, any>;

const winterState = (theme = 'christmas') => {
  const state = initialState(true);
  state.settings.reduceMotion = false;
  const home = state.islands.find((x) => x.id === state.islandId)!;
  home.buildings = ['hall', 'board', 'gram', 'mail', 'library', 'tower', 'shop'];
  home.theme = theme;
  return state;
};

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it('테마가 없으면 기존 지도 그대로 — 테마 아틀라스·소품·상인 없음, 건물은 기본 그림', async () => {
  const screen = await render(
    <FinalIsland state={winterState('default')} dayNight="day" go={jest.fn()} build={jest.fn()} />,
  );
  expect(screen.getByTestId('tile-terrain').props.themeAtlas).toBeNull();
  expect(screen.queryAllByTestId(/^theme-prop-/, HIDDEN)).toHaveLength(0);
  expect(screen.queryByTestId('visiting-merchant')).toBeNull();
  // 회관 0번 프레임·축음기 정지 그림은 기본 그림이다.
  expect(screen.getByTestId('village-hall-frame-0').props.source).toEqual(
    require('@/assets/village-world/motion/hall/frame-0.png'),
  );
  expect(screen.getByTestId('world-static-building-gram').props.source).not.toBe(
    pack.buildings.gram!.day[0],
  );
  // 낮 게시판은 지금처럼 VillageBoardIndicator 가 그린다(정지 레이어 없음).
  expect(screen.queryByTestId('world-static-building-board')).toBeNull();
  expect(screen.getByTestId('village-board-still-image')).toBeTruthy();
  await screen.unmount();
});

it('테마가 켜지면 테마 아틀라스·배치표 소품·겨울 건물(움직임 프레임 4장)로 그린다 — 낮·밤', async () => {
  for (const time of ['day', 'night'] as const) {
    const screen = await render(
      <FinalIsland state={winterState()} dayNight={time} go={jest.fn()} build={jest.fn()} />,
    );
    expect(screen.getByTestId('tile-terrain').props.themeAtlas).toBe(pack.home.atlas);
    const props = screen.queryAllByTestId(/^theme-prop-/, HIDDEN);
    expect(props).toHaveLength(pack.home.layout.props.length);
    // 소품은 터치를 가로채지 않는다.
    props.forEach((p) => expect(p.props.pointerEvents).toBe('none'));
    const tree = screen.getAllByTestId('theme-prop-xmas-tree', HIDDEN)[0];
    expect(within(tree).getByTestId('theme-art', HIDDEN).props.source).toBe(
      pack.props['xmas-tree'][time],
    );
    for (let i = 0; i < 4; i++)
      expect(screen.getByTestId(`village-hall-frame-${i}`).props.source).toBe(
        pack.buildings.hall![time][i],
      );
    expect(screen.getByTestId('world-static-building-gram').props.source).toBe(
      pack.buildings.gram![time][0],
    );
    // 겨울 게시판은 낮에도 정지 레이어로 그리고, 기본 게시판 그림은 끈다.
    expect(screen.getByTestId('world-static-building-board').props.source).toBe(
      pack.buildings.board![time][0],
    );
    expect(screen.queryByTestId('village-board-still-image')).toBeNull();
    await screen.unmount();
  }
});

it('미리보기 테마가 섬 테마보다 먼저다 — default 미리보기면 겨울 섬도 기본, 기본 섬에 christmas 미리보기면 겨울', async () => {
  let screen = await render(
    <FinalIsland
      state={winterState()}
      themePreviewId="default"
      dayNight="day"
      go={jest.fn()}
      build={jest.fn()}
    />,
  );
  expect(screen.getByTestId('tile-terrain').props.themeAtlas).toBeNull();
  expect(screen.queryAllByTestId(/^theme-prop-/, HIDDEN)).toHaveLength(0);
  await screen.unmount();
  screen = await render(
    <FinalIsland
      state={winterState('default')}
      themePreviewId="christmas"
      dayNight="night"
      go={jest.fn()}
      build={jest.fn()}
    />,
  );
  expect(screen.getByTestId('tile-terrain').props.themeAtlas).toBe(pack.home.atlas);
  expect(screen.queryAllByTestId(/^theme-prop-/, HIDDEN).length).toBeGreaterThan(0);
  await screen.unmount();
});

it('테마 미리보기 중에는 건물·뗏목을 눌러도 들어가지 않는다', async () => {
  const go = jest.fn();
  const preview = await render(
    <FinalIsland
      state={winterState('default')}
      themePreviewId="christmas"
      dayNight="day"
      go={go}
      build={jest.fn()}
    />,
  );
  await fireEvent.press(preview.getByTestId('building-name-raft'));
  await fireEvent.press(preview.getByTestId('building-name-hall'));
  expect(go).not.toHaveBeenCalled();
  await preview.unmount();
  // 미리보기가 아니면 뗏목은 바로 열린다
  const home = await render(
    <FinalIsland state={winterState('default')} dayNight="day" go={go} build={jest.fn()} />,
  );
  await fireEvent.press(home.getByTestId('building-name-raft'));
  expect(go).toHaveBeenCalledTimes(1);
  await home.unmount();
});

it('모르는 테마·아틀라스 디코드 실패면 기본 지도로 돌아간다', async () => {
  const unknown = await render(
    <FinalIsland
      state={winterState('no-such-theme')}
      dayNight="day"
      go={jest.fn()}
      build={jest.fn()}
    />,
  );
  expect(unknown.getByTestId('tile-terrain').props.themeAtlas).toBeNull();
  await unknown.unmount();
  const screen = await render(
    <FinalIsland state={winterState()} dayNight="day" go={jest.fn()} build={jest.fn()} />,
  );
  await act(async () => screen.getByTestId('tile-terrain').props.onThemeAtlasFail());
  expect(screen.getByTestId('tile-terrain').props.themeAtlas).toBeNull();
  expect(screen.queryAllByTestId(/^theme-prop-/, HIDDEN)).toHaveLength(0);
  await screen.unmount();
});

describe('앞뒤 정렬', () => {
  const depth = makeDepthZ(pack.home.layout.props)!;
  const tree = pack.home.layout.props.find((p) => p.kind === 'xmas-tree')!;
  // 모닥불 위로 옮긴 축음기의 발밑 y — 축음기가 있는 섬은 이 띠도 같은 표에 들어간다.
  const gramFootY = TILE_FACILITIES.gram.y + TILE_FACILITIES.gram.h + TILE_GRAM_OFFSET.y;
  const scale = (((874 / 874) * 402) / 1536) * 2.8;
  const catFootY = (screen: { getByTestId: (id: string) => { props: any } }) =>
    flat(screen.getByTestId('home-cat-container').props.style).transform[1].translateY / scale;

  it('발밑이 트리보다 위면 트리 뒤, 아래면 트리 앞이고, 띠 안에서는 zIndex 가 같다', () => {
    expect(depth.actor(tree.y - 1)).toBeLessThan(depth.prop(tree.y));
    expect(depth.actor(tree.y + 1)).toBeGreaterThan(depth.prop(tree.y));
    // 발밑이 같으면 뒤(트리 화분 위에 겹쳐 그리지 않는다).
    expect(depth.actor(tree.y)).toBeLessThan(depth.prop(tree.y));
    expect(depth.actor(tree.y + 1)).toBe(depth.actor(tree.y + 5));
    // 가장 위 소품보다 위면 바닥 zIndex(테마 없을 때의 내 고양이 25).
    expect(depth.actor(0)).toBe(DEPTH_BASE_Z);
    expect(makeDepthZ([])).toBeNull();
  });

  it('지도의 소품·내 고양이·주민이 같은 표로 zIndex 를 받는다', async () => {
    const state = winterState();
    const screen = await render(
      <FinalIsland state={state} dayNight="day" go={jest.fn()} build={jest.fn()} />,
    );
    // 축음기가 있는 섬이라 소품 띠에 축음기 띠도 더한 표다.
    const table = makeDepthZ(pack.home.layout.props, [gramFootY])!;
    const treeView = screen.getAllByTestId('theme-prop-xmas-tree', HIDDEN)[0];
    expect(flat(treeView.props.style).zIndex).toBe(table.prop(tree.y));
    // 내 고양이 발밑 y = translateY ÷ 지도 배율(스폰 자리를 땅으로 보정한 값).
    const cat = flat(screen.getByTestId('home-cat-container').props.style);
    const footY = catFootY(screen);
    expect(Math.abs(footY - legacyDoorCoords.spawn.y)).toBeLessThan(16);
    expect(cat.zIndex).toBe(table.actor(footY));
    // 목업 주민은 고정 자리에 서 있고, 그 자리의 띠로 앞뒤를 정한다.
    const resident = screen.queryAllByTestId(/^standing-resident-/)[0];
    if (resident) expect(flat(resident.props.style).zIndex).toBeGreaterThanOrEqual(DEPTH_BASE_Z);
    await screen.unmount();
  });

  it('테마도 축음기도 없으면 고양이 zIndex 는 기존 25, 주민은 지정 없음', async () => {
    const state = winterState('default');
    const home = state.islands.find((x) => x.id === state.islandId)!;
    home.buildings = home.buildings.filter((b) => b !== 'gram');
    const screen = await render(
      <FinalIsland state={state} dayNight="day" go={jest.fn()} build={jest.fn()} />,
    );
    expect(flat(screen.getByTestId('home-cat-container').props.style).zIndex).toBe(25);
    const resident = screen.queryAllByTestId(/^standing-resident-/)[0];
    if (resident) expect(flat(resident.props.style).zIndex).toBeUndefined();
    await screen.unmount();
  });

  it('테마가 없어도 옮긴 축음기는 고양이와 발밑 y 로 앞뒤를 맞춘다 — 고양이가 축음기보다 위면 뒤, 아래면 앞', async () => {
    const screen = await render(
      <FinalIsland
        state={winterState('default')}
        dayNight="day"
        go={jest.fn()}
        build={jest.fn()}
      />,
    );
    const table = makeDepthZ([], [gramFootY])!;
    const gram = flat(screen.getByTestId('world-sorted-building-gram', HIDDEN).props.style);
    expect(gram.zIndex).toBe(table.prop(gramFootY));
    // 축음기 그림은 터치를 가로채지 않는다(누르기는 문·팻말이 맡는다).
    expect(screen.getByTestId('world-sorted-building-gram', HIDDEN).props.pointerEvents).toBe(
      'none',
    );
    // 스폰(발밑 470)은 축음기 발밑(399)보다 아래라 앞이다.
    const cat = flat(screen.getByTestId('home-cat-container').props.style);
    expect(catFootY(screen)).toBeGreaterThan(gramFootY);
    expect(cat.zIndex).toBeGreaterThan(gram.zIndex);
    // 나팔 위 풀밭(축음기보다 위)에 선 고양이는 뒤다.
    expect(table.actor(gramFootY - 20)).toBeLessThan(gram.zIndex);
    // 다른 건물(회관·우체통 등)은 지금처럼 정적 층에 남는다.
    expect(screen.queryByTestId('world-sorted-building-mail', HIDDEN)).toBeNull();
    await screen.unmount();
  });

  it('겨울 섬에서 건물까지 걸어도 지도 전체를 걸음마다 다시 그리지 않는다(GROMO-2371 유지)', async () => {
    jest.useFakeTimers();
    jest.spyOn(Math, 'random').mockReturnValue(0.5);
    jest.spyOn(Animated, 'timing').mockImplementation(
      (value, config) =>
        ({
          start: (callback?: Animated.EndCallback) => {
            setTimeout(() => {
              (value as Animated.ValueXY).setValue(config.toValue as never);
              callback?.({ finished: true });
            }, 95);
          },
          stop: jest.fn(),
          reset: jest.fn(),
        }) as unknown as Animated.CompositeAnimation,
    );
    const screen = await render(
      <FinalIsland state={winterState()} dayNight="day" go={jest.fn()} build={jest.fn()} />,
    );
    await act(async () => jest.advanceTimersByTime(500));
    mockMapRenders = 0;
    await fireEvent.press(screen.getByLabelText(buildingNames.hall));
    for (let i = 0; i < 60; i++) await act(async () => jest.advanceTimersByTime(50));
    expect(mockMapRenders).toBeLessThanOrEqual(3);
    await screen.unmount();
  });
});

describe('방문 상인', () => {
  const merchant = pack.merchant!;

  describe('대화 중 서 있기(talking)', () => {
    // 걷기 행선지를 고정한다 — 부를 때마다 오른쪽으로 두 칸.
    const pickPath = () =>
      jest
        .spyOn(require('./themeMap') as typeof import('./themeMap'), 'pickMerchantPath')
        .mockImplementation((_nav, from) => [
          from,
          { x: from.x + 15, y: from.y },
          { x: from.x + 30, y: from.y },
        ]);
    const props = (talking?: boolean, onPress = jest.fn()) => ({
      state: winterState('default'),
      dayNight: 'day' as const,
      visitingMerchant: { themeId: 'christmas', mode: 'sell' as const, onPress, talking },
      go: jest.fn(),
      build: jest.fn(),
    });
    const bubbleOpacity = (screen: { getByTestId: (id: string, o?: object) => any }) =>
      flat(screen.getByTestId('visiting-merchant-bubble', HIDDEN).props.style).opacity;

    it('talking 인 동안은 30초가 지나도 걷지 않고 말풍선을 쉬다가, false 가 되면 0.8초 뒤 다시 걷는다', async () => {
      jest.useFakeTimers();
      const pick = pickPath();
      const screen = await render(<FinalIsland {...props(true)} />);
      await act(async () => jest.advanceTimersByTime(30_000));
      expect(pick).not.toHaveBeenCalled();
      expect(bubbleOpacity(screen)).toBe(0);
      await screen.rerender(<FinalIsland {...props(false)} />);
      await act(async () => jest.advanceTimersByTime(MERCHANT_RESUME_MS - 100));
      expect(pick).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(200));
      expect(pick).toHaveBeenCalled();
      await screen.unmount();
    });

    it('talking 을 안 주면 누른 뒤 MERCHANT_TALK_MS 만 서 있다가 다시 걷는다', async () => {
      jest.useFakeTimers();
      const pick = pickPath();
      const screen = await render(<FinalIsland {...props(undefined)} />);
      await fireEvent.press(screen.getByLabelText(t(merchant.nameKey)));
      pick.mockClear();
      await act(async () => jest.advanceTimersByTime(MERCHANT_TALK_MS - 100));
      expect(pick).not.toHaveBeenCalled();
      await act(async () => jest.advanceTimersByTime(200));
      expect(pick).toHaveBeenCalled();
      await screen.unmount();
    });

    it('대화 중에 다시 눌러도 8초 타이머로 걷기 시작하지 않는다', async () => {
      jest.useFakeTimers();
      const pick = pickPath();
      const onPress = jest.fn();
      const screen = await render(<FinalIsland {...props(true, onPress)} />);
      await fireEvent.press(screen.getByLabelText(t(merchant.nameKey)));
      expect(onPress).toHaveBeenCalledTimes(1);
      await act(async () => jest.advanceTimersByTime(MERCHANT_TALK_MS + 5000));
      expect(pick).not.toHaveBeenCalled();
      await screen.unmount();
    });
  });

  it('지도를 줄여도 누르는 자리는 44pt 이상이고 부모 상자 안에 들어 있다', async () => {
    // 부모 경계 밖 터치는 버려진다 — 누르는 자리가 부모 상자를 넘으면 그만큼 안 눌린다.
    const screen = await render(
      <VisitingMerchant
        art={merchant}
        runtime={createMerchantRuntime({ x: 400, y: 400 })}
        nav={{} as never}
        scale={0.3}
        night={false}
        reduceMotion
        depthZ={null}
        onPress={jest.fn()}
      />,
    );
    const box = flat(screen.getByTestId('visiting-merchant').props.style);
    const touch = flat(screen.getByTestId('visiting-merchant-press').props.style);
    expect(touch.width).toBeGreaterThanOrEqual(44);
    expect(touch.height).toBeGreaterThanOrEqual(44);
    expect(touch.left).toBeGreaterThanOrEqual(0);
    expect(touch.top).toBeGreaterThanOrEqual(0);
    expect(touch.left + touch.width).toBeLessThanOrEqual(box.width + 1e-6);
    expect(touch.top + touch.height).toBeLessThanOrEqual(box.height + 1e-6);
    await screen.unmount();
  });

  it('visitingMerchant 가 있으면 걷는 상인과 말풍선을 그리고, 누르면 콜백을 부른다', async () => {
    jest.useFakeTimers();
    const onPress = jest.fn();
    const screen = await render(
      <FinalIsland
        state={winterState('default')}
        dayNight="day"
        visitingMerchant={{ themeId: 'christmas', mode: 'sell', onPress }}
        go={jest.fn()}
        build={jest.fn()}
      />,
    );
    expect(screen.getByTestId('visiting-merchant')).toBeTruthy();
    expect(screen.getByTestId('visiting-merchant-idle').props.source).toBe(merchant.day.idle);
    expect(screen.getByText(t(merchant.bubbles.sell[0]), HIDDEN)).toBeTruthy();
    // 말풍선은 bubbleIntervalMs 마다 다음 대사로 바뀐다.
    await act(async () => jest.advanceTimersByTime(merchant.bubbleIntervalMs));
    expect(screen.getByText(t(merchant.bubbles.sell[1]), HIDDEN)).toBeTruthy();
    await fireEvent.press(screen.getByLabelText(t(merchant.nameKey)));
    expect(onPress).toHaveBeenCalledTimes(1);
    await screen.unmount();
  });

  it('이미 이 테마인 섬(owned)은 인사 대사, 밤이면 밤 그림', async () => {
    jest.useFakeTimers();
    const screen = await render(
      <FinalIsland
        state={winterState()}
        dayNight="night"
        visitingMerchant={{ themeId: 'christmas', mode: 'owned', onPress: jest.fn() }}
        go={jest.fn()}
        build={jest.fn()}
      />,
    );
    expect(screen.getByText(t(merchant.bubbles.owned[0]), HIDDEN)).toBeTruthy();
    expect(screen.getByTestId('visiting-merchant-idle').props.source).toBe(merchant.night.idle);
    // 밤에는 미리 구운 뿔 전구 빛(프레임별)을 몸 위에 얹는다.
    expect(screen.getByTestId('visiting-merchant-glow')).toBeTruthy();
    await screen.unmount();
  });

  it('null·모르는 테마·구경 중이면 그리지 않는다', async () => {
    for (const visitingMerchant of [
      null,
      { themeId: 'nope', mode: 'sell' as const, onPress: jest.fn() },
    ]) {
      const screen = await render(
        <FinalIsland
          state={winterState()}
          dayNight="day"
          visitingMerchant={visitingMerchant}
          go={jest.fn()}
          build={jest.fn()}
        />,
      );
      expect(screen.queryByTestId('visiting-merchant')).toBeNull();
      await screen.unmount();
    }
    const state = winterState();
    const other = state.islands.find((x) => x.id !== state.islandId)!;
    const visit = await render(
      <FinalIsland
        state={state}
        viewingIslandId={other.id}
        dayNight="day"
        visitingMerchant={{ themeId: 'christmas', mode: 'sell', onPress: jest.fn() }}
        go={jest.fn()}
        build={jest.fn()}
      />,
    );
    expect(visit.queryByTestId('visiting-merchant')).toBeNull();
    await visit.unmount();
  });
});

it('겨울판 프레임이 덜 왔으면 0번을 채워 움직임 없이 한 장으로 돈다', () => {
  const art = { frameCount: 4, day: [11], night: [21] };
  expect(themeBuildingFrames(art, false, 4)).toEqual([11, 11, 11, 11]);
  expect(themeBuildingFrames(art, true, 4)).toEqual([21, 21, 21, 21]);
  const full = { frameCount: 4, day: [1, 2, 3, 4], night: [5, 6, 7, 8] };
  expect(themeBuildingFrames(full, false, 4)).toBe(full.day);
});

it('한정 장식은 기본 소품을 보존하고 보유자 화면에만 추가한다', async () => {
  const base = pack.home.layout.props.length;
  const state = winterState();
  state.owned = ['winter.lantern', 'winter.gifts', 'winter.snowcat', 'winter.tree'];
  const screen = await render(
    <FinalIsland state={state} dayNight="night" go={jest.fn()} build={jest.fn()} />,
  );
  expect(screen.queryAllByTestId(/^theme-prop-/, HIDDEN)).toHaveLength(base + 5);
  expect(screen.queryAllByTestId('theme-prop-xmas-tree', HIDDEN)).toHaveLength(2);
  expect(pack.home.layout.props).toHaveLength(base);
  await screen.rerender(
    <FinalIsland state={winterState()} dayNight="night" go={jest.fn()} build={jest.fn()} />,
  );
  expect(screen.queryAllByTestId(/^theme-prop-/, HIDDEN)).toHaveLength(base);
});
