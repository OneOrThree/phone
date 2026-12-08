// 재발 방지 — 테마 그림을 그리는 Image 는 style 에 width·height 가 있어야 한다.
// iOS RN Image 는 require 그림의 원래 크기를 style 앞에 {width,height} 로 넣어서, left/right/top/bottom 만 있는
// StyleSheet.absoluteFill 이면 원래 크기가 이겨 상자 밖으로 넘친다(시뮬레이터에서 소품·썰매가 약 2.7배로 그려졌다).
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, render } from '@testing-library/react-native';
import { initialState } from '@/services/model';
import { getIslandThemePack } from '@/assets/ota/themes';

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
jest.mock('./TileTerrainCanvas', () => {
  const { View } = require('react-native');
  return {
    ...jest.requireActual('./TileTerrainCanvas'),
    TileTerrainCanvas: (props: object) => <View testID="tile-terrain" {...props} />,
  };
});

const { FinalIsland } = require('./WorldMap') as typeof import('./WorldMap');
const { forgetShownIslandThemes } = require('./WorldMap') as typeof import('./WorldMap');
// 홈이 마지막으로 그린 테마 기억(모듈 수준)은 테스트마다 비운다 — 앞 테스트의 섬이 「돌아온 홈」으로 재생되지 않게.
beforeEach(() => forgetShownIslandThemes());
const { MerchantShop } =
  require('./merchant/MerchantShop') as typeof import('./merchant/MerchantShop');
const { FishingIsland } =
  require('@/screens/focus/FishingIsland') as typeof import('@/screens/focus/FishingIsland');
const pack = getIslandThemePack('christmas')!;

type Node = { type: string; props: Record<string, any>; children: (Node | string)[] | null };
const collect = (node: Node | Node[] | string | null, out: Node[] = []): Node[] => {
  if (!node || typeof node === 'string') return out;
  if (Array.isArray(node)) {
    node.forEach((child) => collect(child, out));
    return out;
  }
  out.push(node);
  (node.children ?? []).forEach((child) => collect(child, out));
  return out;
};
/** 테마 팩(ota/themes) 그림을 그리는 Image 호스트 노드. */
const themeImages = (tree: unknown) =>
  collect(tree as Node).filter(
    (n) => n.type === 'Image' && String(n.props.source?.testUri ?? '').includes('/ota/themes/'),
  );
const expectSized = (images: Node[]) => {
  const unsized = images
    .filter((n) => {
      const style = StyleSheet.flatten(n.props.style) ?? {};
      return style.width === undefined || style.height === undefined;
    })
    .map((n) => n.props.source.testUri.split('/ota/themes/')[1]);
  expect(unsized).toEqual([]);
};

afterEach(() => jest.useRealTimers());

it('겨울 홈 지도(밤·소품·빛·반짝임·눈·썰매·상인)의 테마 Image 는 모두 width·height 가 있다', async () => {
  jest.useFakeTimers();
  const state = initialState(true);
  state.settings.reduceMotion = false;
  const home = state.islands.find((x) => x.id === state.islandId)!;
  home.buildings = ['hall', 'board', 'gram', 'mail', 'library', 'tower', 'shop'];
  home.theme = 'christmas';
  const screen = await render(
    <FinalIsland
      state={state}
      dayNight="night"
      visitingMerchant={{ themeId: 'christmas', mode: 'sell', onPress: jest.fn() }}
      go={jest.fn()}
      build={jest.fn()}
    />,
  );
  // 썰매는 4초 뒤 날아온다.
  await act(async () => jest.advanceTimersByTime(4500));
  const images = themeImages(screen.toJSON());
  // 소품·빛·전구(lights/ — 트리·건물 교대 점등 층, ab143820f 부터 밤 트리 반짝임을 맡는다)·눈 판·썰매·상인·겨울 건물이
  // 다 들어왔는지(검사가 빈 목록으로 통과하지 않게).
  for (const part of [
    'props/',
    'baked/glow-',
    'lights/',
    'baked/snow-',
    'effects/sleigh/',
    'npc/',
    'buildings/',
  ])
    expect(images.some((n) => n.props.source.testUri.includes(part))).toBe(true);
  expectSized(images);
  await screen.unmount();
});

it('스노볼 장터의 테마 Image 는 모두 width·height 가 있다', async () => {
  const screen = await render(
    <MerchantShop
      pack={pack as Parameters<typeof MerchantShop>[0]['pack']}
      busy={false}
      onClose={jest.fn()}
      onShaken={jest.fn()}
      onTake={jest.fn()}
    />,
  );
  const images = themeImages(screen.toJSON());
  expect(images.length).toBeGreaterThanOrEqual(3);
  expectSized(images);
  await screen.unmount();
});

it('겨울 집중섬의 테마 Image 는 모두 width·height 가 있다', async () => {
  const screen = await render(
    <FishingIsland focus={{ x: 50, y: 50 }} spots={[]} onRaft={jest.fn()} themeId="christmas">
      {() => null}
    </FishingIsland>,
  );
  const images = themeImages(screen.toJSON());
  expect(images.length).toBeGreaterThan(1);
  expectSized(images);
  await screen.unmount();
});
