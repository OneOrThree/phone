// 섬 테마 아틀라스(단위 A) — 켜진 테마의 홈 아틀라스를 낮·밤에 맞춰 불러오고, 디코드 실패는 테마 쪽으로만 알린다.
import React from 'react';
import { render } from '@testing-library/react-native';
import { TileTerrainCanvas } from './TileTerrainCanvas';

const base = {
  width: 100,
  height: 100,
  camera: { x: 0, y: 0, z: 1 },
  base: 1,
  // 캐시 스냅샷이어도 테마 아틀라스가 먼저다(격자는 번들 v1).
  assets: { kind: 'cache' as const, mapVersion: 1, dir: 'file:///fake', path: 'home/1' },
};
const atlas = { day: 101, night: 202 };
// jest.setup.js 의 Skia mock 객체 그대로(import * 는 복사본이라 spy 가 안 걸린다).
const Skia = jest.requireMock('@shopify/react-native-skia') as {
  useImage: (source: unknown, onError?: (e: Error) => void) => null;
};

afterEach(() => jest.restoreAllMocks());

it('테마 아틀라스가 있으면 낮·밤에 맞는 그 그림을 불러온다', async () => {
  const useImage = jest.spyOn(Skia, 'useImage');
  for (const night of [false, true]) {
    useImage.mockClear();
    const screen = await render(<TileTerrainCanvas {...base} night={night} themeAtlas={atlas} />);
    expect(useImage.mock.calls.map((c) => c[0])).toContain(night ? 202 : 101);
    await screen.unmount();
  }
});

it('테마 아틀라스 디코드 실패는 onThemeAtlasFail 로만 알리고 캐시 강등(onAssetsFail)은 하지 않는다', async () => {
  const useImage = jest.spyOn(Skia, 'useImage');
  const onThemeAtlasFail = jest.fn(),
    onAssetsFail = jest.fn();
  const screen = await render(
    <TileTerrainCanvas
      {...base}
      night={false}
      themeAtlas={atlas}
      onThemeAtlasFail={onThemeAtlasFail}
      onAssetsFail={onAssetsFail}
    />,
  );
  const call = useImage.mock.calls.find((c) => c[0] === 101)!;
  call[1]!(new Error('decode'));
  expect(onThemeAtlasFail).toHaveBeenCalledTimes(1);
  expect(onAssetsFail).not.toHaveBeenCalled();
  await screen.unmount();
});

it('테마가 없으면 지금처럼 화면 스냅샷 타일셋을 불러온다', async () => {
  const useImage = jest.spyOn(Skia, 'useImage');
  const screen = await render(<TileTerrainCanvas {...base} night={false} themeAtlas={null} />);
  expect(useImage.mock.calls.some((c) => c[0] === 101 || c[0] === 202)).toBe(false);
  expect(useImage.mock.calls.some((c) => typeof c[0] === 'string')).toBe(true);
  await screen.unmount();
});
