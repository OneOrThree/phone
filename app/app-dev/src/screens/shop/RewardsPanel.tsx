import { useState, useEffect } from 'react';
import { Btn, Txt } from '@/design-system/patterns';
import { t } from '@/i18n';
import type { Board } from '../attendance/AttendanceBoard';

export function AdRewardButton({
  board,
  busy,
  watch,
  attendance = false,
  christmas = false,
}: {
  board: Board;
  busy: boolean;
  watch: () => void;
  attendance?: boolean;
  christmas?: boolean;
}) {
  const [now, setNow] = useState(Date.now);
  const remaining = (board.nextAdAt ?? 0) - Math.max(now, Date.now());
  useEffect(() => {
    if (remaining <= 0 || board.watched) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(remaining, 60000));
    return () => clearTimeout(timer);
  }, [remaining, board.watched]);
  const progress =
    (board.adLimit ?? 1) > 1 ? ' (' + (board.adCount ?? 0) + '/' + board.adLimit + ')' : '';
  return (
    <>
      {christmas && (
        <Txt kind="meta">
          {t('islandThemes.ui.winterBonus', {
            watched: board.christmasAds ?? 0,
            count: board.adFish,
          })}
        </Txt>
      )}
      <Btn
        disabled={busy || board.watched || remaining > 0}
        dynamicHeight
        kind="sec"
        title={
          board.watched
            ? t('rewards.watched')
            : remaining > 0
              ? t('rewards.cooldown', { count: Math.ceil(remaining / 60000) })
              : christmas
                ? board.christmasAds === 1
                  ? t('islandThemes.ui.winterLast')
                  : t('islandThemes.ui.winterAds')
                : t(attendance ? 'rewards.double' : 'rewards.ad', {
                    count: attendance ? board.attendanceBonus! : board.adFish,
                  }) + progress
        }
        onPress={watch}
      />
    </>
  );
}
