import { act, renderHook, waitFor } from '@testing-library/react-native';

import { outfitImageUri, useOutfitImage } from './outfitImage';

jest.mock('../../node_modules/expo-asset/build/ExpoAsset', () => ({ downloadAsync: jest.fn() }));
const { downloadAsync: download } = jest.requireMock(
  '../../node_modules/expo-asset/build/ExpoAsset',
);
const bear = 'https://example.test/static/customization/head/bear.5e0ad5da.png';
const bell = 'https://example.test/static/customization/neck/bell.c1750340.png';

beforeEach(() => {
  download.mockReset();
});

test('상점과 착용 화면이 같은 그림을 동시에 요청해도 한 번만 내려받고 재진입 때 로컬 파일을 쓴다', async () => {
  download.mockResolvedValue('file:///cache/bear.png');
  const pair = await Promise.all([outfitImageUri(bear), outfitImageUri(bear)]);
  expect(pair).toEqual(['file:///cache/bear.png', 'file:///cache/bear.png']);
  const hook = await renderHook(() => useOutfitImage(bear));
  expect(hook.result.current.uri).toBe('file:///cache/bear.png');
  expect(download).toHaveBeenCalledTimes(1);
  const next = bear.replace('5e0ad5da', '01234567');
  download.mockResolvedValue('file:///cache/new.png');
  expect(await outfitImageUri(next)).toBe('file:///cache/new.png');
  expect(download).toHaveBeenCalledTimes(2);
});

test('다운로드 실패는 원격으로 복구하며 다음 진입 때 다시 시도한다', async () => {
  download
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce('file:///cache/bell.png');
  expect(await outfitImageUri(bell)).toBe(bell);
  const hook = await renderHook(() => useOutfitImage(bell));
  await waitFor(() => expect(hook.result.current.uri).toBe('file:///cache/bell.png'));
  await act(() => hook.result.current.onError());
  expect(hook.result.current.uri).toBe(bell);
  expect(await outfitImageUri(bell)).toBe(bell);
  expect(download).toHaveBeenCalledTimes(2);
});

test('버전이 없는 그림이나 다른 경로는 디스크에 따로 저장하지 않는다', async () => {
  for (const url of [
    bear.replace('.5e0ad5da', ''),
    bear.replace('/customization/', '/other/'),
    bear + '?token=1',
  ]) {
    expect(await outfitImageUri(url)).toBe(url);
  }
  expect(download).not.toHaveBeenCalled();
});
