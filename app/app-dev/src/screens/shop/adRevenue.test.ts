import { request } from '@/services/api/client';
import { adReporter } from './adRevenue';

jest.mock('@/services/api/client', () => ({ request: jest.fn(async () => true) }));
jest.mock('@/services/api/session', () => ({ sessionGeneration: () => 1 }));

test.each([null, '12345'])('SDK 금액을 한 번만 보고한다 (%s)', (valueMicros) => {
  jest.clearAllMocks();
  const report = adReporter('id', 'publisher/123', 'ios');
  report({ currency: 'USD', value: 0.012345, valueMicros });
  report();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    '/me/rewards/ad-event',
    expect.objectContaining({
      body: {
        id: 'id',
        unit: '123',
        platform: 'ios',
        currency: 'USD',
        micros: 12345,
        failed: false,
      },
    }),
  );
});
