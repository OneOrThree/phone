import { watchTestAd } from './RewardAd';

const mockShow = jest.fn();
const mockCreate = jest.fn();
jest.mock('react-native-google-mobile-ads', () => ({
  __esModule: true,
  default: () => ({ initialize: async () => undefined }),
  TestIds: { REWARDED: 'google/test' },
  AdsConsent: { gatherConsent: async () => ({ canRequestAds: true }) },
  RewardedAd: { createForAdRequest: (...args: unknown[]) => mockCreate(...args) },
  RewardedAdEventType: { LOADED: 'loaded', EARNED_REWARD: 'reward' },
  AdEventType: { CLOSED: 'closed', ERROR: 'error' },
}));

afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test.each([true, false])(
  '미리보기는 테스트 광고만 요청하고 보상 이벤트 여부를 반환한다 (%s)',
  async (earned) => {
    const listeners: Record<string, () => void> = {};
    mockCreate.mockReturnValue({
      addAdEventListener: (event: string, callback: () => void) => {
        listeners[event] = callback;
      },
      removeAllListeners: jest.fn(),
      load: () => listeners.loaded(),
      show: mockShow.mockImplementation(async () => {
        if (earned) listeners.reward();
        listeners.closed();
      }),
    });
    await expect(watchTestAd()).resolves.toBe(earned);
    expect(mockCreate).toHaveBeenCalledWith('google/test', expect.any(Object));
    expect(mockShow).toHaveBeenCalledTimes(1);
  },
);
