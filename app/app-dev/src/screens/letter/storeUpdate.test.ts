import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { Linking, NativeModules, Platform } from 'react-native';
import { appleUpdate, availableUpdate } from './storeUpdate';
import { useStoreUpdate } from './useStoreUpdate';
import { STORE_URLS } from '@/services/developerLetter';

jest.mock('expo-application', () => ({
  applicationId: 'com.oneorthree.gromo',
  nativeApplicationVersion: '2.3.9',
  nativeBuildVersion: '379',
}));
jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'KR' }] }));
const originalOS = Platform.OS;
const app = {
  trackId: 6774498679,
  bundleId: 'com.oneorthree.gromo',
  version: '2.3.10',
  minimumOsVersion: '16.4',
};
beforeEach(async () => {
  await AsyncStorage.clear();
});
afterEach(() => {
  Platform.OS = originalOS;
  delete NativeModules.CattusPlayUpdate;
  jest.restoreAllMocks();
});

test('공개 버전, 대상 앱, 설치 가능한 OS를 모두 확인한다', () => {
  expect(appleUpdate([app], '2.3.9', '16.4')).toBe('2.3.10');
  expect(appleUpdate([app], '2.3.9', '16.3.1')).toBeNull();
  expect(appleUpdate([app], '2.3.10', '17.0')).toBeNull();
  expect(appleUpdate([app], '2.4.0', '17.0')).toBeNull();
  expect(appleUpdate([{ ...app, bundleId: 'unrelated' }], '2.3.8', '17.0')).toBeNull();
  expect(appleUpdate([{ ...app, version: 'beta' }], '2.3.8', '17.0')).toBeNull();
  expect(appleUpdate([], null, '17.0')).toBeNull();
});

test('Play 제공 여부와 설치된 버전 코드를 모두 확인한다', async () => {
  Object.defineProperty(Platform, 'OS', { value: 'android', writable: true, configurable: true });
  const code = jest
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('379')
    .mockResolvedValueOnce('380');
  NativeModules.CattusPlayUpdate = { availableVersionCode: code };
  const signal = new AbortController().signal;
  expect(await availableUpdate(signal)).toBeNull();
  expect(await availableUpdate(signal)).toBeNull();
  expect(await availableUpdate(signal)).toEqual({ key: 'android:380', url: STORE_URLS.android });
});

test('나중에는 같은 버전만 7일 숨기고 다음 버전은 바로 열 수 있다', async () => {
  const fetcher = jest
    .spyOn(global, 'fetch')
    .mockImplementation(
      async () =>
        ({
          ok: true,
          json: async () => ({ results: [{ ...app, minimumOsVersion: '1.0' }] }),
        }) as Response,
    );
  const first = await renderHook(() => useStoreUpdate(true));
  await waitFor(() => expect(first.result.current.visible).toBe(true));
  expect(fetcher).toHaveBeenCalledWith(expect.stringContaining('country=KR'), expect.anything());
  const now = Date.now();
  await act(async () => first.result.current.later());
  expect(first.result.current.visible).toBe(false);
  const until = Number(await AsyncStorage.getItem('cattus:store-reminder:ios:2.3.10'));
  expect(until - now).toBeGreaterThanOrEqual(7 * 86400000);
  expect(until - now).toBeLessThan(7 * 86400000 + 1000);
  const again = await renderHook(() => useStoreUpdate(true));
  expect(again.result.current.visible).toBe(false);
  fetcher.mockResolvedValueOnce({
    ok: true,
    json: async () => ({ results: [{ ...app, minimumOsVersion: '1.0', version: '2.4.0' }] }),
  } as Response);
  const next = await renderHook(() => useStoreUpdate(true));
  await waitFor(() => expect(next.result.current.visible).toBe(true));
  const open = jest
    .spyOn(Linking, 'openURL')
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce(true);
  await act(async () => next.result.current.open());
  expect(next.result.current.failed).toBe(true);
  expect(next.result.current.visible).toBe(true);
  await act(async () => next.result.current.open());
  expect(open).toHaveBeenCalledWith(STORE_URLS.ios);
  expect(next.result.current.visible).toBe(false);
});

test('조회 실패 또는 대기 상태에서는 차단하지 않는다', async () => {
  const fetcher = jest.spyOn(global, 'fetch').mockRejectedValue(new Error());
  const view = await renderHook((enabled: boolean) => useStoreUpdate(enabled), {
    initialProps: false,
  });
  expect(fetcher).not.toHaveBeenCalled();
  await view.rerender(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(view.result.current.visible).toBe(false);
});
