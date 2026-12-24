import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Btn, Txt } from '@/design-system/patterns';
import { t } from '@/i18n';
import { request, uuid } from '@/services/api/client';
import { getSession, sessionGeneration } from '@/services/api/session';
import type { Board } from '../attendance/AttendanceBoard';
import { adUnit, watchAd } from './RewardAd';
import { AdRewardButton } from './RewardsPanel';

export function DailyRewards({
  refresh,
  productId,
  price,
  balance,
  attendance = false,
  christmas = false,
}: {
  attendance?: boolean;
  christmas?: boolean;
  productId?: string;
  price?: number | null;
  balance?: number;
  refresh: () => void;
}) {
  const [board, setBoard] = useState<Board>();
  const [messageKey, setMessageKey] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef<string | null>(null);
  const active = useRef(false);
  const [generation] = useState(sessionGeneration);
  const load = useEffectEvent(() => run(false));
  useEffect(() => {
    active.current = true;
    if (adUnit) load();
    return () => {
      active.current = false;
    };
  }, []);
  async function run(watch: boolean) {
    if (busy || generation !== sessionGeneration()) return;
    setBusy(true);
    setMessageKey('');
    try {
      const user = getSession()?.userId;
      if (!user) return;
      const storageKey = (christmas ? 'christmas-ad.' : 'ad-receipt.') + user;
      if (!watch && !pending.current) {
        pending.current = await AsyncStorage.getItem(storageKey).catch(() => null);
        if (!active.current || generation !== sessionGeneration()) return;
      }
      const attempt = (id: string, action: 'start' | 'status' | 'cancel') =>
        request<{ id: string; status: string }>('/me/rewards/attempt', {
          method: 'POST',
          generation,
          body: {
            id,
            action:
              christmas && action === 'start'
                ? 'christmas-' + ((board?.christmasAds ?? 0) + 1)
                : action,
            bonus: attendance,
            expected: (attendance ? board?.attendanceBonus : board?.adFish) ?? 0,
          },
        });
      if (watch) {
        if (pending.current || (christmas && board?.christmasAds == null)) return;
        const id = uuid();
        const reservation = await attempt(id, 'start');
        if (reservation.id !== id || reservation.status !== 'pending') {
          setMessageKey('rewards.unavailable');
        } else {
          let earned = false;
          try {
            if (active.current && generation === sessionGeneration())
              earned = await watchAd(user, id);
          } finally {
            if (!earned) await attempt(id, 'cancel');
          }
          if (!earned) setMessageKey('rewards.incomplete');
          else {
            pending.current = id;
            await AsyncStorage.setItem(storageKey, id).catch(() => {});
          }
        }
      }
      const id = pending.current;
      if (id) {
        for (let i = 0; i < 5; i++) {
          if (i) await new Promise((resolve) => setTimeout(resolve, 2000));
          if (!active.current || generation !== sessionGeneration()) return;
          const result = await attempt(id, 'status');
          if (result.id !== id || result.status === 'pending') continue;
          if (!active.current || generation !== sessionGeneration()) return;
          pending.current = null;
          if ((await AsyncStorage.getItem(storageKey).catch(() => null)) === id)
            await AsyncStorage.removeItem(storageKey).catch(() => {});
          if (!active.current || generation !== sessionGeneration()) return;
          if (result.status !== 'credited') setMessageKey('rewards.rejected');
          else if (!christmas) refresh();
          break;
        }
        if (pending.current) setMessageKey('rewards.pending');
      }
      if (!active.current || generation !== sessionGeneration()) return;
      const result = await request<{ board: Board; adUnits: string[] }>('/me/rewards', {
        generation,
      });
      if (!active.current || generation !== sessionGeneration()) return;
      if (christmas && result.board.christmasAds === 2) {
        refresh();
        return;
      }
      setBoard(
        adUnit && result.adUnits.includes(adUnit.split('/').pop() ?? '') ? result.board : undefined,
      );
    } catch (error) {
      setMessageKey(
        error instanceof Error && error.message === 'ADS_UNAVAILABLE'
          ? 'rewards.adUnavailable'
          : 'rewards.error',
      );
    } finally {
      setBusy(false);
    }
  }
  if (
    christmas &&
    !messageKey &&
    !busy &&
    (!board?.adsEnabled || board.christmasAds == null || board.noAds?.includes('christmas'))
  )
    return (
      <>
        <Txt kind="meta">{t('islandThemes.ui.winterUnavailable')}</Txt>
        <Btn title={t('common.retry')} onPress={() => run(false)} />
      </>
    );
  if (
    !messageKey &&
    attendance &&
    (!board?.attendanceBonus || !board.attended || !board.attendanceEnabled)
  )
    return null;
  if (
    !messageKey &&
    (board?.adsEnabled === false || (productId && board?.noAds?.includes(productId)))
  )
    return null;
  return (
    <>
      {board && price != null && price > 0 && board.adFish > 0 && (
        <Txt kind="meta">
          {balance != null && balance < price
            ? t('rewards.moreAds', { count: Math.ceil((price - balance) / board.adFish) })
            : t('rewards.priceAds', { count: Math.ceil(price / board.adFish) })}
        </Txt>
      )}
      {board &&
        board.adsEnabled !== false &&
        (!christmas || board.christmasAds != null) &&
        !(productId && board.noAds?.includes(productId)) &&
        (!attendance || !!board.attendanceBonus) && (
          <AdRewardButton
            board={board}
            christmas={christmas}
            attendance={attendance}
            busy={busy || pending.current !== null}
            watch={() => run(true)}
          />
        )}
      {!!messageKey && (
        <>
          <Txt kind="meta">{t(messageKey)}</Txt>
          {messageKey !== 'rewards.adUnavailable' && (
            <Btn disabled={busy} title={t('common.retry')} onPress={() => run(false)} />
          )}
        </>
      )}
    </>
  );
}
