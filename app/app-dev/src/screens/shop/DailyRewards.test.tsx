import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render } from '@testing-library/react-native';
import { request } from '@/services/api/client';
import { t } from '@/i18n';
import { DailyRewards } from './DailyRewards';
import { watchAd } from './RewardAd';

jest.mock('@/services/api/client', () => ({ request: jest.fn(), uuid: () => 'key' }));
jest.mock('@/services/api/session', () => ({
  getSession: () => ({ userId: 'user' }),
  sessionGeneration: () => 1,
}));
jest.mock('./RewardAd', () => ({ adUnit: 'publisher/123', watchAd: jest.fn() }));

const board = {
  day: '2026-12-01',
  slots: [10, 10, 15, 15, 20, 20, 30],
  count: 0,
  attended: false,
  watched: false,
  stored: 0,
  adFish: 30,
};
const api = jest.mocked(request);
beforeEach(() => jest.clearAllMocks());

test('광고를 끝까지 봐도 앱은 지급 명령을 보내지 않고 서버 결과를 조회한다', async () => {
  api
    .mockResolvedValueOnce({ board, adUnits: ['123'] })
    .mockResolvedValueOnce({ id: 'key', status: 'pending' })
    .mockResolvedValueOnce({ id: 'key', status: 'credited' })
    .mockResolvedValueOnce({ board: { ...board, watched: true }, adUnits: ['123'] });
  jest.mocked(watchAd).mockResolvedValueOnce(true);
  const view = await render(<DailyRewards refresh={jest.fn()} />);
  await fireEvent.press(view.getByText(t('rewards.ad', { count: 30 })));
  expect(watchAd).toHaveBeenCalledWith('user', 'key');
  expect(api.mock.calls.map(([path]) => path)).toEqual([
    '/me/rewards',
    '/me/rewards/attempt',
    '/me/rewards/attempt',
    '/me/rewards',
  ]);
  expect(view.getByText(t('rewards.watched'))).toBeTruthy();
});

test('출석 광고는 오늘 지급한 양만큼 추가하고 일반 광고와 횟수를 공유한다', async () => {
  const daily = {
    ...board,
    attended: true,
    attendanceEnabled: true,
    attendanceBonus: 20,
    adCount: 1,
    adLimit: 5,
  };
  api
    .mockResolvedValueOnce({ board: daily, adUnits: ['123'] })
    .mockResolvedValueOnce({ id: 'key', status: 'pending' })
    .mockResolvedValueOnce({ id: 'key', status: 'credited' })
    .mockResolvedValueOnce({
      board: { ...daily, adCount: 2, attendanceBonus: 0 },
      adUnits: ['123'],
    });
  jest.mocked(watchAd).mockResolvedValueOnce(true);
  const refresh = jest.fn();
  const view = await render(<DailyRewards attendance refresh={refresh} />);
  await fireEvent.press(view.getByText(t('rewards.double', { count: 20 }) + ' (1/5)'));
  expect(watchAd).toHaveBeenCalledWith('user', 'key');
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(view.queryByText(/1\/5/)).toBeNull();
});

test('다른 광고가 지급돼도 내 예약이 거절되면 성공 처리하지 않는다', async () => {
  api
    .mockResolvedValueOnce({ board, adUnits: ['123'] })
    .mockResolvedValueOnce({ id: 'key', status: 'pending' })
    .mockResolvedValueOnce({ id: 'key', status: 'rejected' })
    .mockResolvedValueOnce({ board: { ...board, adCount: 1 }, adUnits: ['123'] });
  jest.mocked(watchAd).mockResolvedValueOnce(true);
  const refresh = jest.fn();
  const view = await render(<DailyRewards refresh={refresh} />);
  await fireEvent.press(view.getByText(t('rewards.ad', { count: 30 })));
  expect(refresh).not.toHaveBeenCalled();
  expect(view.getByText(t('rewards.rejected'))).toBeTruthy();
});

test('시청 후 재진입하면 계정에 저장한 거래만 다시 확인한다', async () => {
  await AsyncStorage.setItem('ad-receipt.user', 'saved');
  api
    .mockResolvedValueOnce({ id: 'saved', status: 'credited' })
    .mockResolvedValueOnce({ board: { ...board, watched: true }, adUnits: ['123'] });
  const refresh = jest.fn();
  await render(<DailyRewards refresh={refresh} />);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(watchAd).not.toHaveBeenCalled();
  expect(await AsyncStorage.getItem('ad-receipt.user')).toBeNull();
});
