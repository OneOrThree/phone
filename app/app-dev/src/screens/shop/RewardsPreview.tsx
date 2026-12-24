import { AdRewardButton } from './RewardsPanel';
import { previewItems } from './previewItems';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { createPreviewEnvironment } from '@/navigation/previewEnvironment';
import { useScreenState } from '../island/navigation/useScreenState';
import { PreviewArt, renderShopScreens, type PreviewOffer } from './ShopScreens';
import { Bar, Btn, Overlay, Pic, Strip, Txt } from '@/design-system/patterns';
import { semanticTokens as s } from '@/design-system/tokens';
import { applyLocalePref, t } from '@/i18n';
import { currentIsland, demoState, reducer, type Route, type State } from '@/services/model';
import { FinalIsland } from '../island/WorldMap';
import { AttendanceBoard, AttendanceContext, type Board } from '../attendance/AttendanceBoard';

applyLocalePref('ko');
const initial: Board = {
  day: '2026-12-22',
  count: 2,
  slots: [20, 20, 30, 30, 40, 40, 60],
  attended: false,
  viewed: false,
  watched: false,
  stored: 0,
  adFish: 30,
  adCount: 0,
  christmasAds: 0,
  adLimit: 5,
  nextAdAt: 0,
};

// 로컬 체험에는 서버 인벤토리가 없으므로 V20·V21과 같은 종료 시각과 판매 방식을 쓴다.
type Start = 'themes' | 'christmas' | 'shop' | 'payment' | 'ad' | 'attendance';
function startScreen(): Start {
  const value = new URLSearchParams(window.location?.search).get('rewards');
  return value === 'themes' ||
    value === 'christmas' ||
    value === 'shop' ||
    value === 'payment' ||
    value === 'ad'
    ? value
    : 'attendance';
}

export default function RewardsPreview({ start = startScreen() }: { start?: Start }) {
  return (
    <SafeAreaProvider>
      <Preview start={start} />
    </SafeAreaProvider>
  );
}

function Preview({ start }: { start: Start }) {
  const [state, setState] = useState(demoState);
  const [open, setOpen] = useState(start === 'attendance');
  const [shop, setShop] = useState(start !== 'attendance');
  const [shopStart, setShopStart] = useState(start);
  const [time, setTime] = useState<'day' | 'night'>('night');
  const theme = currentIsland(state).theme;
  const [board, setBoard] = useState(initial);
  const [bonusOpen, setBonusOpen] = useState(false);
  function creditAd(bonus = false, christmas = false) {
    const adCount = (board.adCount ?? 0) + 1;
    setBalance((value) => value + (bonus ? board.attendanceBonus! : board.adFish));
    setBoard({
      ...board,
      adCount,
      christmasAds: (board.christmasAds ?? 0) + (christmas ? 1 : 0),
      watched: adCount >= 5,
      nextAdAt: Date.now() + 300000,
      bonusPaid: bonus ? board.attendanceBonus : board.bonusPaid,
      attendanceBonus: bonus ? 0 : board.attendanceBonus,
    });
    setBonusOpen(false);
  }
  const [balance, setBalance] = useState(1200);
  const ins = useSafeAreaInsets();
  function reset() {
    setShopStart('shop');
    setBoard(initial);
    setBalance(1200);
    setState(demoState());
    setShop(start !== 'attendance');
    setOpen(start === 'attendance');
  }
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1 }}
        accessibilityElementsHidden={open || shop}
        aria-hidden={open || shop}
      >
        <AttendanceContext.Provider value={{ open: () => setOpen(true), pending: !board.attended }}>
          <FinalIsland
            state={state}
            go={() => {}}
            build={() => {}}
            showActions={false}
            dayNight={theme === 'christmas' ? time : undefined}
          />
        </AttendanceContext.Provider>

        <View
          style={{
            position: 'absolute',
            bottom: ins.bottom + s.spacing.page,
            alignSelf: 'center',
            flexDirection: 'row',
            gap: s.spacing.control,
          }}
        >
          <Btn small kind="sec" title="초기화" onPress={reset} />
          {theme === 'christmas' && (
            <Btn
              small
              kind="sec"
              title={time === 'day' ? '밤으로' : '낮으로'}
              onPress={() => setTime(time === 'day' ? 'night' : 'day')}
            />
          )}
          <Btn small title="상점 열기" onPress={() => setShop(true)} />
        </View>
      </View>
      {shop && (
        <PreviewShop
          start={shopStart}
          rememberThemes={() => setShopStart('themes')}
          balance={balance}
          setBalance={setBalance}
          board={board}
          sample={state}
          setSample={setState}
          close={() => setShop(false)}
          reset={reset}
          onWatched={(winter) => creditAd(false, winter)}
        />
      )}
      {bonusOpen && (
        <Overlay maxWidth={400} close={() => setBonusOpen(false)}>
          <SampleAd fish={board.attendanceBonus!} finish={() => creditAd(true)} />
          <Btn title={t('common.cancel')} onPress={() => setBonusOpen(false)} />
        </Overlay>
      )}
      {open && !bonusOpen && (
        <AttendanceBoard
          bonus={
            board.attendanceBonus ? (
              <AdRewardButton
                attendance
                board={board}
                busy={false}
                watch={() => setBonusOpen(true)}
              />
            ) : null
          }
          board={board}
          busy={false}
          error={false}
          close={() => setOpen(false)}
          claim={() => {
            setBalance(balance + board.slots[board.count]);
            setBoard({
              ...board,
              attended: true,
              count: board.count + 1,
              attendanceBonus: Math.max(board.adFish, board.slots[board.count]),
            });
          }}
        />
      )}
    </View>
  );
}

type Method = 'fish' | 'KRW';
type Dialog =
  | 'ad'
  | { payment: PreviewOffer; complete: boolean; method: Method }
  | { title: string; body: string; confirm: () => void };
function PreviewShop({
  start,
  rememberThemes,
  balance,
  setBalance,
  board,
  sample,
  setSample,
  close,
  reset,
  onWatched,
}: {
  start: Start;
  rememberThemes: () => void;
  balance: number;
  setBalance: (n: number) => void;
  board: Board;
  sample: State;
  setSample: (next: State) => void;
  close: () => void;
  reset: () => void;
  onWatched: (winter: boolean) => void;
}) {
  const [winterFinish, setWinterFinish] = useState<(() => void) | null>(null);
  const [event, setEvent] = useState(start === 'christmas');
  const [route, setRoute] = useState<Route>('shop');
  const [beforeOrders, setBeforeOrders] = useState('personal');
  const [fromOrders, setFromOrders] = useState(false);
  const [detail, setDetail] = useState('');
  const [tab, setTab] = useState(
    start === 'christmas' || start === 'themes' ? 'themes' : 'personal',
  );
  const [dialog, setDialog] = useState<Dialog | null>(() =>
    start === 'ad' && !board.watched
      ? 'ad'
      : start === 'payment' && !sample.owned.includes(previewItems[0].id)
        ? { payment: previewItems[0], complete: false, method: 'KRW' }
        : null,
  );
  const state: State = {
    ...sample,
    islands: sample.islands.map((i) => (i.id === sample.islandId ? { ...i, fish: balance } : i)),
  };
  const context = useScreenState(
    createPreviewEnvironment({
      state,
      route,
      detail,
      tab,
      setTab: (value) => {
        setEvent(false);
        setTab(value);
      },
      home: () => {
        if (tab === 'themes') rememberThemes();
        close();
      },
      back: () => {
        if (route === 'orders') setTab(beforeOrders);
        setRoute(route === 'product' && fromOrders ? 'orders' : 'shop');
        setFromOrders(false);
      },
      go: (to, id) => {
        if (to === 'orders') setBeforeOrders(tab);
        setFromOrders(route === 'orders' && to === 'product');
        setRoute(to);
        setDetail(id ?? '');
      },
      dispatch: (action) => {
        const next = reducer(state, action);
        setSample(next);
        setBalance(currentIsland(next).fish ?? balance);
      },
      confirm: (title, body, confirm) => setDialog({ title, body, confirm }),
    }),
  );
  const narrow = context.layout.width < 375;
  const [now, tick] = useState(Date.now);
  const wait = Math.min(5, Math.max(0, Math.ceil(((board.nextAdAt ?? 0) - now) / 60000)));
  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(
      () => tick(Date.now()),
      Math.min(60000, (board.nextAdAt ?? 0) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [wait, now, board.nextAdAt]);
  const adLabel = board.watched
    ? '오늘 보상 완료'
    : wait
      ? t('rewards.cooldown', { count: wait })
      : '광고 +' + board.adFish + '마리 (' + board.adCount + '/5)';
  const offers = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: narrow ? 6 : s.spacing.control,
        flexWrap: 'wrap',
      }}
    >
      <View style={{ flexGrow: 1 }}>
        {narrow ? (
          <Strip label="물고기" value={balance.toLocaleString('ko-KR') + '마리'} />
        ) : (
          context.fishStrip
        )}
      </View>
      <Btn
        small
        kind="sec"
        disabled={board.watched || wait > 0}
        accessibilityLabel={
          wait
            ? adLabel
            : board.watched
              ? t('rewards.watched')
              : t('rewards.ad', { count: board.adFish })
        }
        title={adLabel}
        onPress={() => setDialog('ad')}
      />
    </View>
  );
  const tools = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: s.spacing.control }}>
      <Txt kind="meta" style={{ flex: 1 }}>
        테스트 상점 · 실제 청구 없음
      </Txt>
      <Btn
        small
        kind="ghost"
        title="초기화"
        onPress={() => {
          setTab('personal');
          reset();
        }}
      />
    </View>
  );
  function acquire(item: PreviewOffer, currency: Method) {
    if (state.owned.includes(item.id)) return;
    const price = currency === 'fish' ? item.price : item.amount;
    if (currency === 'fish' && balance < price) return;
    const remaining = currency === 'fish' ? balance - price : balance;
    setBalance(remaining);
    setSample({
      ...state,
      islands: state.islands.map((i) => (i.id === state.islandId ? { ...i, fish: remaining } : i)),
      owned: [...state.owned, item.id],
      orders: [
        {
          id: item.id,
          product: item.id,
          price,
          currency,
          islandId: state.islandId,
          at: Date.now(),
        },
        ...state.orders,
      ],
    });
    setDialog({ payment: item, complete: true, method: currency });
  }
  const dismiss = () => {
    setWinterFinish(null);
    setDialog(null);
  };
  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={{ flex: 1 }} accessibilityElementsHidden={!!dialog} aria-hidden={!!dialog}>
        {renderShopScreens(
          {
            ...context,
            fishStrip: route === 'shop' ? offers : context.fishStrip,
          },
          {
            tools,
            event,
            board,
            watchWinter: (finish) => {
              setWinterFinish(() => finish);
              setDialog('ad');
            },
            buyDecor: (id, price) => {
              if (state.owned.includes(id) || balance < price) return;
              setSample({
                ...state,
                owned: [...state.owned, id],
                orders: [
                  {
                    id,
                    product: id,
                    price,
                    currency: 'fish',
                    at: Date.now(),
                    islandId: state.islandId,
                  },
                  ...state.orders,
                ],
              });
              setBalance(balance - price);
            },
            fromOrders,
            offers: previewItems,
            buy: (payment) => setDialog({ payment, complete: false, method: 'fish' }),
            adFish: board.adFish,
            watched: board.watched || wait > 0,
            adLabel,
            watch: () => setDialog('ad'),
            select: (payment) => setDialog({ payment, complete: false, method: 'KRW' }),
          },
        )}
      </View>
      {dialog && (
        <Overlay close={dismiss} maxWidth={400}>
          {dialog === 'ad' ? (
            <SampleAd
              fish={board.adFish}
              finish={() => {
                if (winterFinish && board.christmasAds === 1) {
                  setSample({
                    ...state,
                    islandThemes: [...new Set([...(state.islandThemes ?? []), 'christmas'])],
                  });
                  winterFinish();
                }
                onWatched(!!winterFinish);
                dismiss();
              }}
            />
          ) : 'payment' in dialog ? (
            <>
              <Txt kind="h">
                {dialog.method === 'fish'
                  ? dialog.complete
                    ? '구매했어요'
                    : '물고기로 구매할까요?'
                  : dialog.complete
                    ? '구매 완료'
                    : '카드 결제 확인'}
              </Txt>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: s.spacing.control }}>
                <PreviewArt item={dialog.payment} size={48} />
                <Txt style={{ flex: 1 }}>{dialog.payment.title} · 내 꾸미기</Txt>
              </View>
              <Strip
                label={
                  dialog.method === 'fish'
                    ? dialog.complete
                      ? '사용한 물고기'
                      : '사용할 물고기'
                    : '결제 금액'
                }
                value={
                  dialog.method === 'fish'
                    ? dialog.payment.price + '마리'
                    : dialog.payment.amount.toLocaleString('ko-KR') + '원'
                }
              />
              {dialog.complete ? (
                <>
                  <Txt>
                    {dialog.method === 'fish'
                      ? '남은 섬 물고기 ' + balance.toLocaleString('ko-KR') + '마리'
                      : '보유 상품에 추가했어요. 청구 금액은 0원이에요.'}
                  </Txt>
                  <Btn
                    title="구매 내역 보기"
                    onPress={() => {
                      dismiss();
                      setRoute('orders');
                      setTab(dialog.payment.slot === 'neck' ? 'neck' : 'personal');
                    }}
                  />
                  <Btn
                    kind="ghost"
                    title="상점으로 돌아가기"
                    onPress={() => {
                      dismiss();
                      setRoute('shop');
                      setTab(dialog.payment.slot === 'neck' ? 'neck' : 'personal');
                    }}
                  />
                </>
              ) : dialog.method === 'fish' ? (
                <>
                  <Txt kind="meta">
                    구매 후 섬 물고기 {(balance - dialog.payment.price).toLocaleString('ko-KR')}
                    마리가 남아요.
                  </Txt>
                  <Btn title="구매하기" onPress={() => acquire(dialog.payment, 'fish')} />
                </>
              ) : (
                <>
                  <Txt kind="meta">카드 정보를 입력하거나 실제 금액을 결제하지 않아요.</Txt>
                  <Btn
                    dynamicHeight
                    title={dialog.payment.amount.toLocaleString('ko-KR') + '원 구매 확정'}
                    onPress={() => {
                      acquire(dialog.payment, 'KRW');
                    }}
                  />
                </>
              )}
            </>
          ) : (
            <>
              <Txt kind="h">{dialog.title}</Txt>
              <Txt>{dialog.body}</Txt>
              <Btn
                title={t('common.ok')}
                onPress={() => {
                  dialog.confirm();
                  dismiss();
                }}
              />
            </>
          )}
          {(dialog === 'ad' || !('payment' in dialog) || !dialog.complete) && (
            <Btn kind="ghost" title={t('common.cancel')} onPress={dismiss} />
          )}
        </Overlay>
      )}
    </View>
  );
}

function SampleAd({ fish, finish }: { fish: number; finish: () => void }) {
  const [seconds, setSeconds] = useState(3);
  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);
  return (
    <>
      <Txt kind="h">보상형 광고 미리보기</Txt>
      <Pic id="cat/black/phone" w={s.size.tapMin * 2} style={{ alignSelf: 'center' }} />
      <Txt>
        끝까지 보면 섬에 물고기 {fish}마리가 쌓여요. 하루 최대 5편, 다음 광고까지 5분을 기다려
        주세요.
      </Txt>
      <Bar value={((3 - seconds) / 3) * 100} />
      <Btn
        dynamicHeight
        disabled={seconds > 0}
        title={seconds ? seconds + '초 후 보상 받기' : '물고기 ' + fish + '마리 받기'}
        onPress={finish}
      />
    </>
  );
}
