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
}: {
  attendance?: boolean;
  productId?: string;
  price?: number | null;
  balance?: number;
  refresh: () => void;
}) {
  const [board, setBoard] = useState<Board>();
  const [message, setMessage] = useState('');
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
    setMessage('');
    try {
      const user = getSession()?.userId;
      if (!user) return;
      const storageKey = 'ad-receipt.' + user;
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
            action,
            bonus: attendance,
            expected: (attendance ? board?.attendanceBonus : board?.adFish) ?? 0,
          },
        });
      if (watch) {
        if (pending.current) return;
        const id = uuid();
        const reservation = await attempt(id, 'start');
        if (reservation.id !== id || reservation.status !== 'pending') {
          setMessage(t('rewards.unavailable'));
        } else {
          let earned = false;
          try {
            if (active.current && generation === sessionGeneration())
              earned = await watchAd(user, id);
          } finally {
            if (!earned) await attempt(id, 'cancel');
          }
          if (!earned) setMessage(t('rewards.incomplete'));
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
          if (result.status === 'credited') refresh();
          else setMessage(t('rewards.rejected'));
          break;
        }
        if (pending.current) setMessage(t('rewards.pending'));
      }
      if (!active.current || generation !== sessionGeneration()) return;
      const result = await request<{ board: Board; adUnits: string[] }>('/me/rewards', {
        generation,
      });
      if (!active.current || generation !== sessionGeneration()) return;
      setBoard(
        adUnit && result.adUnits.includes(adUnit.split('/').pop() ?? '') ? result.board : undefined,
      );
    } catch {
      setMessage(t('rewards.error'));
    } finally {
      setBusy(false);
    }
  }
  if (
    !message &&
    attendance &&
    (!board?.attendanceBonus || !board.attended || !board.attendanceEnabled)
  )
    return null;
  if (!message && (board?.adsEnabled === false || (productId && board?.noAds?.includes(productId))))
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
        !(productId && board.noAds?.includes(productId)) &&
        (!attendance || !!board.attendanceBonus) && (
          <AdRewardButton
            board={board}
            attendance={attendance}
            busy={busy || pending.current !== null}
            watch={() => run(true)}
          />
        )}
      {!!message && (
        <>
          <Txt kind="meta">{message}</Txt>
          <Btn disabled={busy} title={t('common.retry')} onPress={() => run(false)} />
        </>
      )}
    </>
  );
}
