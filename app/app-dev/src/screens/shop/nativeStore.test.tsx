import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import type { Purchase } from 'expo-iap';
import { request } from '@/services/api/client';
import { t } from '@/i18n';
import { WebCheckout, PendingOrders } from './WebCheckout';
import { buyStore, confirmPurchase, storePrice } from './nativeStore';

const mockOffer = { token: 'opaque', sku: 'cattus.christmas', amount: 7900 };
const mockReceipt = {
  productId: mockOffer.sku,
  transactionId: '123',
  purchaseToken: 'token',
  purchaseState: 'purchased',
} as Purchase;
let mockSuccess: (p: Purchase) => void;
let mockFailure: (e: { code: string }) => void;
let mockGeneration = 1;
const mockBuy = jest.fn();
const mockFinish = jest.fn();
const mockProducts = jest.fn();
jest.mock('@/services/api/client', () => ({ request: jest.fn(), uuid: () => 'reservation' }));
jest.mock('@/services/api/session', () => ({ sessionGeneration: () => mockGeneration }));
jest.mock('expo-iap', () => ({
  initConnection: async () => true,
  fetchProducts: mockProducts,
  purchaseUpdatedListener: (cb: typeof mockSuccess) => {
    mockSuccess = cb;
    return { remove: jest.fn() };
  },
  purchaseErrorListener: (cb: typeof mockFailure) => {
    mockFailure = cb;
    return { remove: jest.fn() };
  },
  requestPurchase: mockBuy,
  finishTransaction: mockFinish,
  getPendingTransactionsIOS: async () => [],
  syncIOS: async () => undefined,
  getAvailablePurchases: async () => [mockReceipt],
}));

const original = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'ios';
  mockGeneration = 1;
  mockProducts.mockResolvedValue([
    { id: mockOffer.sku, type: 'in-app', currency: 'KRW', price: 7900, displayPrice: '₩7,900' },
  ]);
  jest
    .mocked(request)
    .mockImplementation(async (path) => (path.endsWith('offer') ? mockOffer : true));
  mockBuy.mockImplementation(async () => mockSuccess(mockReceipt));
});
afterEach(() => {
  Platform.OS = original;
});

test('상세 열기만으로 결제하지 않고 버튼을 누르면 스토어 승인과 서버 검증 후 지급한다', async () => {
  const onPaid = jest.fn();
  const view = await render(<WebCheckout productId="christmas" onPaid={onPaid} />);
  const button = await view.findByText(t('rewards.storeBuy', { price: '₩7,900' }));
  expect(mockBuy).not.toHaveBeenCalled();
  expect(jest.mocked(request).mock.calls[0][1]?.body).not.toHaveProperty('reservation');
  await fireEvent.press(button);
  expect(mockBuy.mock.calls[0][0].request.apple.appAccountToken).toBe('opaque');
  expect(request).toHaveBeenLastCalledWith(
    '/me/store/confirm',
    expect.objectContaining({
      body: { platform: 'ios', sku: mockOffer.sku, receipt: '123' },
    }),
  );
  expect(mockFinish).toHaveBeenCalledWith({ purchase: mockReceipt, isConsumable: false });
  expect(onPaid).toHaveBeenCalledTimes(1);
});
test('Google Play는 구매 토큰을 서버로 보내고 검증된 거래만 완료한다', async () => {
  Platform.OS = 'android';
  expect(await buyStore('christmas', mockOffer, 1)).toBe('paid');
  expect(mockBuy.mock.calls[0][0].request.google.obfuscatedAccountId).toBe('opaque');
  expect(request).toHaveBeenLastCalledWith(
    '/me/store/confirm',
    expect.objectContaining({
      body: { platform: 'android', sku: mockOffer.sku, receipt: 'token' },
    }),
  );
});
test('사용자 취소는 영수증 검증과 지급을 하지 않는다', async () => {
  mockBuy.mockImplementation(async () => mockFailure({ code: 'user-cancelled' }));
  expect(await buyStore('christmas', mockOffer, 1)).toBe('cancelled');
  expect(request).toHaveBeenCalledTimes(2);
  expect(jest.mocked(request).mock.calls.map(([path, options]) => [path, options?.body])).toEqual(
    [false, true].map((cancel) => [
      '/me/store/offer',
      { product: 'christmas', platform: 'ios', reservation: 'reservation', cancel },
    ]),
  );
  expect(mockFinish).not.toHaveBeenCalled();
});
test('가격 불일치 및 세션 교체는 구매를 차단한다', async () => {
  mockProducts.mockResolvedValue([
    { id: mockOffer.sku, type: 'in-app', currency: 'KRW', price: 9900, displayPrice: '₩9,900' },
  ]);
  expect(await storePrice('christmas', 1)).toBeUndefined();
  mockGeneration++;
  expect(await buyStore('christmas', mockOffer, 1)).toBe('cancelled');
  expect(mockBuy).not.toHaveBeenCalled();
});
test('검증 실패, 중복 이벤트와 승인 대기는 스토어 거래를 종료하지 않는다', async () => {
  jest.mocked(request).mockResolvedValue(false);
  expect(
    await Promise.all([confirmPurchase(mockReceipt, 1), confirmPurchase(mockReceipt, 1)]),
  ).toEqual([false, false]);
  expect(await confirmPurchase({ ...mockReceipt, purchaseState: 'pending' }, 1)).toBe(false);
  expect(request).toHaveBeenCalledTimes(1);
  expect(mockFinish).not.toHaveBeenCalled();
});
test('구매 복원은 재결제 없이 서버에서 확인한다', async () => {
  const refresh = jest.fn();
  const view = await render(<PendingOrders refresh={refresh} />);
  await fireEvent.press(view.getByText(t('rewards.restore')));
  expect(await view.findByText(t('rewards.restored'))).toBeTruthy();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(mockBuy).not.toHaveBeenCalled();
});

test('StoreKit의 원화 천 단위 잘림은 전체 표시 가격까지 일치할 때만 허용한다', async () => {
  const product = {
    id: mockOffer.sku,
    type: 'in-app',
    currency: 'KRW',
    price: 7,
    displayPrice: '₩7,900',
  };
  mockProducts.mockResolvedValue([product]);
  expect((await storePrice('christmas', 1))?.label).toBe('₩7,900');
  mockProducts.mockResolvedValue([{ ...product, displayPrice: '₩7,500' }]);
  expect(await storePrice('christmas', 1)).toBeUndefined();
  Platform.OS = 'android';
  mockProducts.mockResolvedValue([product]);
  expect(await storePrice('christmas', 1)).toBeUndefined();
});

test('이미 승인된 Play 구매 복원은 중복 승인하지 않는다', async () => {
  Platform.OS = 'android';
  const restored = { ...mockReceipt, isAcknowledgedAndroid: true };
  expect(await confirmPurchase(restored, 1)).toBe(true);
  expect(mockFinish).not.toHaveBeenCalled();
});
