import { useEffect, useState } from 'react';
import { Btn, Txt } from '@/design-system/patterns';
import { t } from '@/i18n';
import { sessionGeneration } from '@/services/api/session';
import { buyStore, restoreStore, storePrice } from './nativeStore';

export function WebCheckout({
  productId,
  onPaid,
  onOwned,
}: {
  productId?: string;
  onPaid?: () => void;
  onOwned?: () => void;
}) {
  const [generation] = useState(sessionGeneration);
  const [price, setPrice] = useState<Awaited<ReturnType<typeof storePrice>>>();
  const [state, setState] = useState<
    'loading' | 'ready' | 'disabled' | 'busy' | 'pending' | 'paid' | 'failed'
  >('loading');
  useEffect(() => {
    if (!productId) return;
    let active = true;
    setPrice(undefined);
    setState('loading');
    storePrice(productId, generation).then(
      (item) => {
        if (!active || generation !== sessionGeneration()) return;
        setPrice(item);
        setState(item ? 'ready' : 'disabled');
      },
      () => {
        if (active) setState('disabled');
      },
    );
    return () => {
      active = false;
    };
  }, [productId, generation]);
  if (!productId || state === 'loading') return null;
  if (!price || price.product !== productId)
    return onOwned ? <Txt kind="meta">{t('rewards.storeUnavailable')}</Txt> : null;
  async function pay() {
    if (!price || state === 'busy' || generation !== sessionGeneration()) return;
    setState('busy');
    const result =
      state === 'pending'
        ? await restoreStore(generation, true, price.sku).then(
            (n) => (n ? ('paid' as const) : ('pending' as const)),
            () => 'pending' as const,
          )
        : await buyStore(price.product, price, generation);
    if (generation !== sessionGeneration()) return;
    setState(result === 'cancelled' ? 'ready' : result);
    if (result === 'paid') onPaid?.();
  }
  if (state === 'paid') return <Txt kind="meta">{t('rewards.paid')}</Txt>;
  return (
    <>
      <Btn
        kind="sec"
        title={
          state === 'pending' ? t('rewards.confirm') : t('rewards.storeBuy', { price: price.label })
        }
        disabled={state === 'busy'}
        onPress={pay}
      />
      {state === 'pending' && <Txt kind="meta">{t('rewards.storePending')}</Txt>}
      {state === 'failed' && <Txt kind="meta">{t('rewards.checkoutError')}</Txt>}
    </>
  );
}

export function PendingOrders({ refresh }: { refresh: () => void }) {
  const [generation] = useState(sessionGeneration);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let active = true;
    restoreStore(generation, false)
      .then((n) => {
        if (active && n && generation === sessionGeneration()) refresh();
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [generation]);
  async function restore() {
    if (busy) return;
    setBusy(true);
    try {
      const count = await restoreStore(generation, true);
      if (generation !== sessionGeneration()) return;
      setMessage(t(count ? 'rewards.restored' : 'rewards.noPurchases'));
      if (count) refresh();
    } catch {
      setMessage(t('rewards.checkoutError'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Btn kind="ghost" title={t('rewards.restore')} disabled={busy} onPress={restore} />
      {!!message && <Txt kind="meta">{message}</Txt>}
    </>
  );
}
