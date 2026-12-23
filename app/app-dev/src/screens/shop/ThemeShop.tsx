import { useState, useEffect, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { referenceArt } from '@/constants/referenceArt';
import { Badge, Btn, C, Overlay, Strip, Txt } from '@/design-system/patterns';
import { t } from '@/i18n';
import { canonicalIslandTheme } from '../island/islandThemePolicy';
import { getIslandThemePack } from '@/assets/ota/themes';
import { FinalIsland } from '../island/WorldMap';
import { useIslandThemes } from '../island/useIslandThemes';
import { MerchantShop } from '../island/merchant/MerchantShop';
import { MerchantPreview } from '../island/merchant/MerchantPreview';
import { ThemeReceipt } from '../island/merchant/ThemeReceipt';
import type { ScreenContext } from '../island/navigation/useScreenState';
import { getShopProduct, type ShopProduct } from '@/services/api/shop';
import { DailyRewards } from './DailyRewards';
import { WebCheckout } from './WebCheckout';

const demoPrice = 7900;
const demoEnd = '2027-01-21T00:00:00+09:00';
const winter = getIslandThemePack('christmas')!;
const cards = [
  {
    id: 'default',
    name: 'islandThemes.ui.defaultIsland',
    image: referenceArt['island/whole'],
  },
  { id: winter.id, name: winter.nameKey, image: winter.card },
];
type Phase = 'list' | 'detail' | 'preview' | 'checkout' | 'previewCheckout' | 'receipt';
export type ThemeDemo = {
  adFish: number;
  adLabel: string;
  watched: boolean;
  watch: () => void;
  event: boolean;
  grantSeasonal: (id: string, price: number, currency?: 'fish' | 'KRW') => void;
};
export function ThemeShop({
  context,
  demo,
  sheet,
  merchantClose,
}: {
  merchantClose?: () => void;
  context: ScreenContext;
  demo?: ThemeDemo;
  sheet: (cards: ReactNode) => ReactNode;
}) {
  const { server, state, island, shopApi, home, act, dispatch, notify, serverErrorText, e } =
    context;
  const inventory = useIslandThemes({
    active: !!server,
    islandId: state.serverIslands?.currentIslandId ?? null,
    dispatch,
  });
  const [phase, setPhase] = useState<Phase>(
    merchantClose
      ? 'checkout'
      : demo?.event && (Date.parse(demoEnd) > Date.now() || state.islandThemes?.includes(winter.id))
        ? 'detail'
        : 'list',
  );
  const [id, select] = useState(winter.id);
  const [time, setTime] = useState<'day' | 'night'>('night');
  const [busy, setBusy] = useState(false);
  const current = canonicalIslandTheme(
    server ? (shopApi.shared?.appearance.islandThemeId ?? island.theme) : island.theme,
  );
  const personal = inventory.mine?.islandThemes ?? state.islandThemes ?? [];
  const season = demo
    ? { claimUntil: demoEnd, paid: true }
    : (inventory.mine?.seasonalIslandThemes ?? state.seasonalIslandThemes)?.find(
        (p) => p.themeId === winter.id,
      );
  const deadline = Date.parse(season?.claimUntil ?? '');
  const selling = deadline > Date.now() && season?.paid === true;
  const has = (key: string) => key === 'default' || personal.includes(key);
  const active = current === id;
  const owned = has(id);
  const seasonal = id === winter.id;
  const card = cards.find((c) => c.id === id)!;
  const [product, setProduct] = useState<ShopProduct>();
  const [fishConfirm, confirmFish] = useState(false);
  const islandId = state.serverIslands?.currentIslandId;
  const checkout = phase === 'checkout' || phase === 'previewCheckout';
  useEffect(() => {
    setProduct(undefined);
    confirmFish(false);
    if (!server || !checkout || !islandId || !selling) return;
    let currentRequest = true;
    getShopProduct(islandId, id)
      .then((p) => {
        if (currentRequest) setProduct(p);
      })
      .catch(() => {});
    return () => {
      currentRequest = false;
    };
  }, [id, server, islandId, checkout, selling]);
  const fishPrice = demo ? 1800 : product?.price;
  const available = demo ? (island.fish ?? 0) : (shopApi.wallets?.villagePoints ?? 0);
  async function buyFish() {
    if (!fishPrice || busy || available < fishPrice || Date.now() >= deadline) return;
    if (!fishConfirm) {
      confirmFish(true);
      return;
    }
    setBusy(true);
    try {
      if (demo) demo.grantSeasonal(id, fishPrice, 'fish');
      else if (product) {
        await shopApi.buy(product);
        void inventory.reload();
      } else return;
      setPhase('receipt');
    } catch (err) {
      confirmFish(false);
      notify(serverErrorText(err) || t('ui.shop.shopFailed'));
      shopApi.retry();
    } finally {
      setBusy(false);
    }
  }
  const price = demoPrice.toLocaleString('ko-KR') + '원';
  const blocked = active || (!owned && !selling);
  const buyTitle = t('islandThemes.ui.buy');
  const action = active
    ? t('islandThemes.ui.applied')
    : owned
      ? t('islandThemes.ui.apply')
      : selling
        ? buyTitle
        : t('islandThemes.ui.unavailable');
  const close = () => setPhase('list');
  const cancel =
    merchantClose ?? (() => setPhase(phase === 'previewCheckout' ? 'preview' : 'detail'));
  useEffect(() => {
    if (merchantClose || phase === 'list' || !e.backOverride) return;
    const ref = e.backOverride;
    const back = () => {
      if (!busy)
        setPhase(
          phase === 'preview'
            ? 'detail'
            : phase === 'previewCheckout'
              ? 'preview'
              : phase === 'checkout'
                ? 'detail'
                : 'list',
        );
      return true;
    };
    ref.current = back;
    return () => {
      if (ref.current === back) ref.current = null;
    };
  }, [phase, busy, e.backOverride, merchantClose]);
  async function apply() {
    if (busy) return;
    setBusy(true);
    try {
      if (server) {
        await inventory.apply(id);
        e.retryHome?.();
      } else act('THEME', { kind: 'island', value: id });
      if (merchantClose) merchantClose();
      else home();
    } catch (err) {
      const message = serverErrorText(err);
      if (message) notify(message);
    } finally {
      setBusy(false);
    }
  }
  function take() {
    if (blocked || busy) return;
    if (owned) void apply();
    else setPhase(phase === 'preview' ? 'previewCheckout' : 'checkout');
  }
  const pack = winter.merchant ? { ...winter, merchant: winter.merchant } : undefined;
  const art = <Image source={card.image} resizeMode="cover" style={styles.full} />;
  if (phase === 'detail')
    return (
      <MerchantShop
        key={id}
        pack={seasonal ? pack : undefined}
        landscape={{
          title: t(card.name),
          description: t('islandThemes.ui.baseInfo'),
          art,
        }}
        ownership={
          !seasonal ? t('islandThemes.ui.base') : owned ? t('islandThemes.ui.personal') : undefined
        }
        paid
        claimUntil={seasonal && !owned && selling ? deadline : undefined}
        busy={busy}
        unavailable={blocked}
        onClose={close}
        onShaken={() => setPhase('preview')}
        takeTitle={action}
        onTake={take}
      />
    );
  if (phase === 'preview')
    return (
      <View style={StyleSheet.absoluteFill}>
        <FinalIsland
          state={state}
          go={() => {}}
          build={() => {}}
          themePreviewId={id}
          dayNight={time}
          showHud={false}
          showActions={false}
        />
        <MerchantPreview
          unowned={!owned}
          unavailable={blocked}
          time={time}
          busy={busy}
          onTime={setTime}
          onHome={home}
          onClose={() => setPhase('detail')}
          takeTitle={action}
          onTake={take}
        />
      </View>
    );
  if (phase === 'receipt' && pack)
    return (
      <ThemeReceipt
        pack={pack}
        demo={!!demo}
        busy={busy}
        onApply={() => void apply()}
        onLater={merchantClose ?? home}
      />
    );
  if (phase === 'checkout' || phase === 'previewCheckout')
    return (
      <Overlay
        close={() => {
          if (!busy) cancel();
        }}
        maxWidth={400}
      >
        <Txt kind="h">{t(card.name)}</Txt>
        {!fishConfirm && <View style={[styles.hero, { height: 100 }]}>{art}</View>}
        <Txt>
          {fishConfirm && fishPrice
            ? t('rewards.sharedCost', { count: fishPrice })
            : t('islandThemes.ui.purchaseInfo')}
        </Txt>
        {!!fishPrice && (
          <>
            <Strip label={t('rewards.fishBalance')} value={available.toLocaleString()} />
            <Btn
              disabled={busy || available < fishPrice}
              title={t(fishConfirm ? 'rewards.fishConfirm' : 'rewards.fishBuy', {
                count: fishPrice,
              })}
              onPress={() => void buyFish()}
            />
            {demo && !fishConfirm && (
              <>
                {available < fishPrice && (
                  <Txt kind="meta">
                    물고기 {fishPrice - available}마리 부족 · 일반 광고{' '}
                    {Math.ceil((fishPrice - available) / demo.adFish)}편
                  </Txt>
                )}
                <Btn
                  kind="sec"
                  small
                  disabled={demo.watched}
                  title={demo.adLabel}
                  onPress={demo.watch}
                />
              </>
            )}
            {server && !fishConfirm && (
              <DailyRewards
                productId={id}
                price={fishPrice}
                balance={available}
                refresh={shopApi.retry}
              />
            )}
          </>
        )}
        {!fishConfirm &&
          (demo ? (
            <>
              <Txt kind="meta">테스트 상점에서는 실제로 청구되지 않아요.</Txt>
              <Btn
                title={price + ' 구매 확정'}
                onPress={() => {
                  if (Date.now() >= deadline) {
                    close();
                    return;
                  }
                  demo.grantSeasonal(id, demoPrice);
                  setPhase('receipt');
                }}
              />
            </>
          ) : (
            <WebCheckout
              productId={id}
              onOwned={() => void apply()}
              onPaid={() => {
                void inventory.reload();
                setPhase('receipt');
              }}
            />
          ))}
        <Btn
          kind="ghost"
          title={t('common.cancel')}
          disabled={busy}
          onPress={fishConfirm ? () => confirmFish(false) : cancel}
        />
      </Overlay>
    );
  return sheet(
    <View style={styles.list}>
      {cards.map((c) => {
        const selected = current === c.id,
          acquired = has(c.id),
          winterCard = c.id === winter.id;
        if (winterCard && !selling && !acquired && !selected) return null;
        const scope = !winterCard
          ? t('islandThemes.ui.base')
          : t(acquired ? 'islandThemes.ui.personal' : 'islandThemes.ui.season');
        const label = selected
          ? t('islandThemes.ui.applied')
          : acquired
            ? t('ui.shop.owned')
            : demo
              ? '1,800마리 · ' + price
              : buyTitle;
        return (
          <Pressable
            key={c.id}
            testID={'theme-card-' + c.id}
            accessibilityRole="button"
            accessibilityLabel={[t(c.name), scope, label].join(', ')}
            style={[styles.card, selected && styles.selected]}
            onPress={() => {
              select(c.id);
              setPhase('detail');
            }}
          >
            <View style={styles.thumb}>
              <Image source={c.image} resizeMode="cover" style={styles.full} />
            </View>
            <View style={styles.info}>
              <Txt style={styles.name}>{t(c.name)}</Txt>
              <Txt kind="meta">{scope}</Txt>
              <View style={styles.status}>
                <Badge soft={!selected}>{label}</Badge>
              </View>
            </View>
            <Txt style={styles.arrow}>›</Txt>
          </Pressable>
        );
      })}
    </View>,
  );
}
const styles = StyleSheet.create({
  list: { gap: 10 },
  card: {
    padding: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderRadius: 18,
    borderColor: C.brown,
    backgroundColor: C.paper,
  },
  selected: { backgroundColor: '#FFF2CB' },
  thumb: { width: '40%', height: 100, borderRadius: 12, overflow: 'hidden' },
  info: { flex: 1, gap: 4 },
  name: { fontSize: 17, fontWeight: '800' },
  status: { alignSelf: 'flex-start' },
  arrow: { fontSize: 24, marginRight: 4 },
  full: { width: '100%', height: '100%' },
  hero: { height: 152, borderRadius: 16, overflow: 'hidden' },
});
