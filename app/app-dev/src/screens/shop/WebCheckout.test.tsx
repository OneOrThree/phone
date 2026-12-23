import { render, fireEvent } from '@testing-library/react-native';
import { request } from '@/services/api/client';
import { t } from '@/i18n';
import { WebCheckout, PendingOrders } from './WebCheckout.web';

jest.mock('@/services/api/client', () => ({ request: jest.fn() }));
jest.mock('@/services/api/session', () => ({ sessionGeneration: () => 1 }));

test('서버가 지정한 결제 상품과 다른 상품은 결제할 수 없다고 안내한다', async () => {
  jest.mocked(request).mockResolvedValueOnce({ order: { productId: 'bear' } });
  const view = await render(<WebCheckout productId="duck" />);
  expect(await view.findByText(t('rewards.checkoutUnsupported'))).toBeTruthy();
  expect(view.queryByRole('button')).toBeNull();
});

test('결제 설정이 없는 상품 상세에는 이용 불가 안내가 나온다', async () => {
  jest.mocked(request).mockResolvedValueOnce({ order: null });
  const view = await render(<WebCheckout productId="bear" />);
  expect(await view.findByText(t('rewards.checkoutUnavailable'))).toBeTruthy();
});

test('기존 보유자는 결제 없이 적용할 수 있다', async () => {
  jest.mocked(request).mockResolvedValueOnce({ order: { productId: 'christmas', owned: true } });
  const apply = jest.fn();
  const view = await render(<WebCheckout productId="christmas" onOwned={apply} />);
  await fireEvent.press(await view.findByText(t('islandThemes.ui.apply')));
  expect(apply).toHaveBeenCalledTimes(1);
});

test('판매가 끝난 테마는 미결 주문만 확인하고 새 카드창을 열지 않는다', async () => {
  const api = jest.mocked(request);
  api
    .mockResolvedValueOnce(['christmas'])
    .mockResolvedValueOnce({
      order: {
        id: 'winter',
        productId: 'christmas',
        title: '크리스마스 섬',
        pending: true,
        owned: false,
        paid: false,
      },
    })
    .mockResolvedValueOnce(true);
  const refresh = jest.fn();
  const view = await render(<PendingOrders refresh={refresh} />);
  const button = await view.findByText('크리스마스 섬 · ' + t('rewards.confirm'));
  expect(refresh).not.toHaveBeenCalled();
  await fireEvent.press(button);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith(
    '/me/web-orders/confirm',
    expect.objectContaining({
      body: { productId: 'christmas', orderId: 'winter', paymentKey: null },
    }),
  );
});
