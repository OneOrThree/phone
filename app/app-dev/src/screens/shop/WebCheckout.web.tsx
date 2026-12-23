import { getIslandThemePack } from '@/assets/ota/themes';
import { useEffect, useState } from 'react';
import { Btn, Txt } from '@/design-system/patterns';
import { t } from '@/i18n';
import { request } from '@/services/api/client';
import { sessionGeneration } from '@/services/api/session';

type Order = {
  productId: string;
  id: string;
  title: string;
  amount: number;
  owned: boolean;
  paid: boolean;
  pending: boolean;
};
type Checkout = { clientKey: string; order: Order | null };

export function PendingOrders({ refresh }: { refresh: () => void }) {
  const [products, setProducts] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const [reload, retry] = useState(0);
  useEffect(() => {
    if (
      process.env.EXPO_PUBLIC_WEB_DEMO === '1' ||
      /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
    )
      return;
    let active = true;
    const generation = sessionGeneration();
    request<string[]>('/me/web-orders/pending', { generation })
      .then((ids) => {
        if (active && generation === sessionGeneration()) {
          setProducts(ids);
          setFailed(false);
        }
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [reload]);
  if (failed)
    return (
      <Btn
        kind="sec"
        title={t('rewards.confirm') + ' · ' + t('common.retry')}
        onPress={() => retry((n) => n + 1)}
      />
    );
  return (
    <>
      {products.map((id) => (
        <WebCheckout key={id} productId={id} recovery onPaid={refresh} />
      ))}
    </>
  );
}

export function WebCheckout({
  productId,
  recovery,
  onPaid,
  onOwned,
}: {
  productId?: string;
  recovery?: boolean;
  onPaid?: () => void;
  onOwned?: () => void;
}) {
  const [checkout, setCheckout] = useState<Checkout>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [generation] = useState(sessionGeneration);
  const demo = process.env.EXPO_PUBLIC_WEB_DEMO === '1';
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  useEffect(() => {
    if (demo || mobile) return;
    let current = true;
    setCheckout(undefined);
    setMessage('');
    request<Checkout>('/me/web-orders', {
      method: 'POST',
      generation,
      body: productId ? { productId } : undefined,
    })
      .then((value) => {
        if (current) setCheckout(value);
      })
      .catch(() => {
        if (current) setMessage(t('rewards.checkoutUnavailable'));
      });
    return () => {
      current = false;
    };
  }, [generation, demo, mobile, productId]);
  const order = checkout?.order;
  // 테마 주문은 섬 테마 상세에서 시작한다. 판매 종료 후에도 미결 주문은 복구할 수 있다.
  if (!productId && order && !order.pending && getIslandThemePack(order.productId)) return null;
  if (recovery && !order?.pending) return message ? <Txt kind="meta">{message}</Txt> : null;
  if (!productId && order?.pending) return null;
  if (productId) {
    if (demo) return <Txt kind="meta">{t('rewards.checkoutDemo')}</Txt>;
    if (mobile) return <Txt kind="meta">{t('rewards.checkoutMobile')}</Txt>;
    if (checkout && !order) return <Txt kind="meta">{t('rewards.checkoutUnavailable')}</Txt>;
    if (order && order.productId !== productId)
      return <Txt kind="meta">{t('rewards.checkoutUnsupported')}</Txt>;
  }
  if (!order?.pending && onOwned && order && (order.owned || order.paid))
    return <Btn title={t('islandThemes.ui.apply')} onPress={onOwned} />;
  if (!order || (order.owned && !order.pending) || order.paid)
    return message ? <Txt kind="meta">{message}</Txt> : null;
  const storageKey = 'checkout:' + order.id;
  async function pay() {
    if (!order || !checkout || busy || sessionGeneration() !== generation) return;
    setBusy(true);
    setMessage('');
    try {
      let paymentKey = order.pending ? null : sessionStorage.getItem(storageKey);
      if (!order.pending && !paymentKey) {
        const { loadTossPayments, ANONYMOUS } = await import('@tosspayments/tosspayments-sdk');
        const toss = await loadTossPayments(checkout.clientKey);
        const result: unknown = await toss.payment({ customerKey: ANONYMOUS }).requestPayment({
          method: 'CARD',
          amount: { currency: 'KRW', value: order.amount },
          orderId: order.id,
          orderName: order.title,
          windowTarget: 'iframe',
        });
        if (
          !result ||
          typeof result !== 'object' ||
          !('orderId' in result) ||
          result.orderId !== order.id ||
          !('paymentKey' in result) ||
          typeof result.paymentKey !== 'string'
        )
          throw new Error('ORDER_MISMATCH');
        paymentKey = result.paymentKey;
        sessionStorage.setItem(storageKey, paymentKey);
      }
      const paid = await request<boolean>('/me/web-orders/confirm', {
        method: 'POST',
        generation,
        body: { orderId: order.id, paymentKey, productId: order.productId },
      });
      if (!paid) throw new Error('PAYMENT_PENDING');
      if (!order.pending) sessionStorage.removeItem(storageKey);
      setCheckout(undefined);
      setMessage(t(getIslandThemePack(order.productId) ? 'islandThemes.ui.paid' : 'rewards.paid'));
      if (sessionGeneration() === generation) onPaid?.();
    } catch {
      setMessage(t('rewards.checkoutError'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Btn
        disabled={busy}
        dynamicHeight
        onPress={pay}
        title={
          order.pending || sessionStorage.getItem(storageKey)
            ? (recovery ? order.title + ' · ' : '') + t('rewards.confirm')
            : t('rewards.buy', { title: order.title, price: order.amount.toLocaleString() })
        }
      />
      {!!message && <Txt kind="meta">{message}</Txt>}
    </>
  );
}
