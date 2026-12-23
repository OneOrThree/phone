import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { request } from '@/services/api/client';
import { useAttendance } from './useAttendance';

jest.mock('@/services/api/client', () => ({ request: jest.fn(), uuid: () => 'intent' }));
jest.mock('@/services/api/session', () => ({ sessionGeneration: () => 1 }));

const board = {
  day: '2026-12-22',
  count: 2,
  attended: false,
  viewed: false,
  slots: [10, 10, 15, 15, 20, 20, 30],
};
const api = jest.mocked(request);
beforeEach(async () => {
  await AsyncStorage.clear();
  api.mockReset();
});

test('편지가 끝난 뒤에만 열고 닫으면 지급 없이 홈에서 다시 받을 수 있다', async () => {
  api.mockResolvedValueOnce({ board }).mockResolvedValueOnce(true);
  const refresh = jest.fn();
  const hook = await renderHook((ready: boolean) => useAttendance(ready, 'cat', refresh), {
    initialProps: false,
  });
  expect(api).not.toHaveBeenCalled();
  await hook.rerender(true);
  await waitFor(() => expect(hook.result.current.visible).toEqual(board));
  expect(api.mock.calls.map(([path]) => path)).toEqual(['/me/rewards', '/me/rewards/viewed']);
  await act(() => hook.result.current.close());
  expect(hook.result.current.entry?.pending).toBe(true);
  await hook.unmount();

  api.mockResolvedValueOnce({ board }).mockResolvedValueOnce(true);
  const reopened = await renderHook(() => useAttendance(true, 'cat', refresh));
  await waitFor(() => expect(reopened.result.current.entry?.pending).toBe(true));
  expect(reopened.result.current.visible).toBeUndefined();
  await act(() => reopened.result.current.entry?.open());
  // 같은 날 다시 열어도 지급은 출석 버튼에서만 시작한다.
  api.mockReset().mockResolvedValueOnce({ ...board, count: 3, attended: true });
  await act(async () => {
    await Promise.all([reopened.result.current.claim(), reopened.result.current.claim()]);
  });
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith('/me/rewards/attendance', {
    method: 'POST',
    generation: 1,
    idempotencyKey: 'intent',
  });
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(reopened.result.current.entry?.pending).toBe(false);
});

test.each([
  { viewed: true, attended: false },
  { viewed: true, attended: true },
])('서버가 노출 또는 출석을 기억하면 자동으로 열지 않는다 %o', async (flags) => {
  api.mockResolvedValueOnce({ board: { ...board, ...flags } });
  const hook = await renderHook(() => useAttendance(true, 'cat', jest.fn()));
  await waitFor(() => expect(hook.result.current.entry?.pending).toBe(!flags.attended));
  expect(hook.result.current.visible).toBeUndefined();
});

test('첫 조회가 실패하면 재접속 없이 출석판이 복구된다', async () => {
  jest.useFakeTimers();
  try {
    api
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ board: { ...board, viewed: true } });
    const hook = await renderHook(() => useAttendance(true, 'cat', jest.fn()));
    expect(hook.result.current.entry).toBeNull();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(30000);
    });
    expect(hook.result.current.entry?.pending).toBe(true);
    await hook.unmount();
  } finally {
    jest.useRealTimers();
  }
});

test('전날 출석 응답이 늦어도 자정에 받은 출석판과 다음 갱신을 유지한다', async () => {
  jest.useFakeTimers({ now: Date.parse('2026-12-22T23:58:00Z') });
  try {
    let complete!: (value: typeof board) => void;
    const claim = new Promise<typeof board>((resolve) => {
      complete = resolve;
    });
    const days = [board.day, '2026-12-23', '2026-12-24'];
    api.mockImplementation(async (path) => {
      if (path === '/me/rewards') return { board: { ...board, day: days.shift() } };
      if (path === '/me/rewards/attendance') return claim;
      return true;
    });
    const refresh = jest.fn();
    const hook = await renderHook(() => useAttendance(true, 'cat', refresh));
    expect(hook.result.current.visible?.day).toBe(board.day);
    let pending!: Promise<void>;
    await act(() => {
      pending = hook.result.current.claim();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(121000);
    });
    await act(async () => {
      complete({ ...board, attended: true });
      await pending;
    });
    expect(hook.result.current.visible?.day).toBe('2026-12-23');
    expect(hook.result.current.entry?.pending).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(86400000);
    });
    expect(hook.result.current.visible?.day).toBe('2026-12-24');
    await hook.unmount();
  } finally {
    jest.useRealTimers();
  }
});
