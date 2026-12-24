import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
import { getIslandThemePack } from '@/assets/ota/themes';
import { winterDecor } from '@/assets/ota/themes/christmas/decor';
import { Btn, Strip, Txt } from '@/design-system/patterns';
import { semanticTokens as s } from '@/design-system/tokens';
import { t } from '@/i18n';
import { getShopProduct, type ShopProduct } from '@/services/api/shop';
import type { ScreenContext } from '../island/navigation/useScreenState';
import type { ThemeDemo } from './ThemeShop';

const pack = getIslandThemePack('christmas')!;

export function WinterDecor({
  context,
  demo,
  unlocked,
  selling,
  reload,
}: {
  context: ScreenContext;
  demo?: ThemeDemo;
  unlocked: boolean;
  selling: boolean;
  reload: () => Promise<void>;
}) {
  const { state, island, shopApi, serverErrorText } = context;
  const islandId = state.serverIslands?.currentIslandId;
  const [selected, select] = useState<string>();
  const [product, setProduct] = useState<ShopProduct>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const balance = demo ? (island.fish ?? 0) : (shopApi.wallets?.villagePoints ?? 0);
  useEffect(() => {
    let live = true;
    setProduct(undefined);
    setError('');
    if (!demo && selected && islandId && unlocked && selling) {
      getShopProduct(islandId, selected)
        .then((p) => {
          if (live) setProduct(p);
        })
        .catch(() => {
          if (live) setError(t('ui.shop.shopFailed'));
        });
    }
    return () => {
      live = false;
    };
  }, [selected, islandId, demo, unlocked, selling]);
  const owned = (id: string) => state.owned.includes(id) || (product?.id === id && product.owned);
  if (!selling && !winterDecor.some((item) => owned(item.id))) return null;
  async function buy(id: string, price: number) {
    if (busy || !selling || !unlocked || balance < price || owned(id)) return;
    setBusy(true);
    try {
      if (demo) demo.buyDecor(id, price);
      else if (product?.id === id && product.available && product.price === price) {
        await shopApi.buy(product);
        await reload();
      } else return;
      select(undefined);
    } catch (err) {
      setError(serverErrorText(err) || t('ui.shop.shopFailed'));
      shopApi.retry();
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Txt kind="h">{t('islandThemes.ui.winterDecor')}</Txt>
      <Txt kind="meta">
        {t(unlocked ? 'islandThemes.ui.winterHint' : 'islandThemes.ui.winterLocked')}
      </Txt>
      {winterDecor.map((item) => {
        const mine = owned(item.id);
        if (!selling && !mine) return null;
        const open = selected === item.id && !mine;
        const price = demo ? item.price : product?.id === item.id ? product.price : null;
        const label = t(item.name);
        return (
          <View key={item.id} style={{ gap: s.spacing.control }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: s.spacing.control }}>
              <Image
                source={pack.props[item.kind].day}
                resizeMode="contain"
                style={{ width: s.size.tapMin, height: s.size.tapMin }}
              />
              <View style={{ flex: 1 }}>
                <Txt>{label}</Txt>
              </View>
              {mine ? (
                <Txt kind="meta">{t('ui.shop.owned')}</Txt>
              ) : (
                unlocked && (
                  <Btn
                    kind="sec"
                    small
                    disabled={busy}
                    title={t(open ? 'common.cancel' : 'islandThemes.ui.winterDetail')}
                    accessibilityLabel={
                      label + ' ' + t(open ? 'common.cancel' : 'islandThemes.ui.winterDetail')
                    }
                    onPress={() => select(open ? undefined : item.id)}
                  />
                )
              )}
            </View>
            {open && unlocked && (
              <>
                {error ? (
                  <Txt kind="meta">{error}</Txt>
                ) : price ? (
                  <>
                    <Strip label={t('rewards.fishBalance')} value={balance.toLocaleString()} />
                    <Txt kind="meta">{t('rewards.sharedCost', { count: price })}</Txt>
                    {balance < price && (
                      <Txt kind="meta">
                        {t('islandThemes.ui.winterShort', { count: price - balance })}
                      </Txt>
                    )}
                    <Btn
                      disabled={busy || balance < price || (!demo && !product?.available)}
                      title={t('rewards.fishConfirm', { count: price })}
                      onPress={() => void buy(item.id, price)}
                    />
                  </>
                ) : (
                  <Txt kind="meta">
                    {product?.id === item.id ? t('islandThemes.ui.unavailable') : '…'}
                  </Txt>
                )}
              </>
            )}
          </View>
        );
      })}
    </>
  );
}
