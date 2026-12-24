import { createContext, useContext } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Btn, C, NavBtn, Overlay, Pic, Txt } from '@/design-system/patterns';
import { componentTokens, primitiveTokens as p, semanticTokens as s } from '@/design-system/tokens';
import { customizationTitle } from '@/i18n/customization';
import { t } from '@/i18n';

export type Board = {
  day: string;
  count: number;
  slots: number[];
  items?: string[];
  adsEnabled?: boolean;
  attendanceEnabled?: boolean;
  adCount?: number;
  christmasAds?: number | null;
  adLimit?: number;
  nextAdAt?: number;
  noAds?: string[];
  attended: boolean;
  viewed: boolean;
  stored: number;
  watched: boolean;
  adFish: number;
  attendanceBonus?: number;
  bonusPaid?: number;
};

export const AttendanceContext = createContext<{ open: () => void; pending: boolean } | null>(null);

export function AttendanceButton() {
  const entry = useContext(AttendanceContext);
  if (!entry) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(entry.pending ? 'attendance.available' : 'attendance.title')}
      onPress={entry.open}
      style={styles.entry}
    >
      <Pic id="fish" w={p.space[6]} />
      <Txt style={styles.bold}>{t('attendance.short')}</Txt>
      {entry.pending && <View style={styles.dot} />}
    </Pressable>
  );
}

function Slot({ index, board }: { index: number; board: Board }) {
  const done = index < board.count;
  const today = !board.attended && index === board.count;
  const last = index === 6;
  const label = t('attendance.day', { day: index + 1 });
  const count = board.slots[index];
  const id = board.items?.[index];
  const bonus = id ? customizationTitle(id, id) : '';
  const status = today ? t('attendance.today') : done ? t('attendance.received') : '';
  return (
    <View
      accessible
      accessibilityLabel={[label, status, bonus, t('attendance.fish', { count })].join(' ')}
      style={[styles.slot, last && styles.last, done && styles.done, today && styles.today]}
    >
      <Txt kind="meta" style={styles.bold}>
        {today ? t('attendance.today') : label}
      </Txt>
      <View style={styles.icon}>
        <Pic id="fish" w={last ? p.space[10] : p.space[8]} />
        {done && (
          <View style={styles.stamp}>
            <Txt kind="h17" style={styles.bold}>
              ✓
            </Txt>
          </View>
        )}
      </View>
      <Txt kind="h17" style={styles.bold}>
        +{count}
      </Txt>
      {!!bonus && <Txt kind="meta">{bonus}</Txt>}
    </View>
  );
}

export function AttendanceBoard({
  board,
  busy,
  error,
  close,
  claim,
  bonus,
}: {
  board: Board;
  busy: boolean;
  error: boolean;
  close: () => void;
  claim: () => void;
  bonus?: React.ReactNode;
}) {
  const count = board.slots[board.attended ? board.count - 1 : board.count];
  return (
    <Overlay maxWidth={componentTokens.attendance.maxWidth} close={close}>
      <View style={styles.header}>
        <Pic id="cat/black/phone" w={s.size.tapMin} />
        <Txt accessibilityRole="header" kind="h" style={styles.heading}>
          {t('attendance.title')}
        </Txt>
        <NavBtn close label={t('common.close')} onPress={close} />
      </View>
      <Txt style={styles.center}>{t('attendance.progress', { count: board.count })}</Txt>
      <View style={styles.grid}>
        {[0, 3].map((start) => (
          <View key={start} style={styles.row}>
            {[start, start + 1, start + 2].map((index) => (
              <Slot key={index} index={index} board={board} />
            ))}
          </View>
        ))}
        <Slot index={6} board={board} />
      </View>
      {board.stored > 0 && (
        <Txt kind="meta" style={styles.center}>
          {t('rewards.stored', { count: board.stored })}
        </Txt>
      )}
      {error && (
        <Txt accessibilityRole="alert" style={styles.center}>
          {t('rewards.error')}
        </Txt>
      )}
      {board.attended && (
        <Txt accessibilityLiveRegion="polite" style={styles.center}>
          {board.bonusPaid
            ? t('rewards.total', {
                base: count,
                bonus: board.bonusPaid,
                count: count + board.bonusPaid,
              })
            : t(board.stored ? 'rewards.done' : 'attendance.success', { count })}
        </Txt>
      )}
      {board.attended && bonus}
      <Btn
        disabled={busy}
        dynamicHeight
        onPress={board.attended ? close : claim}
        title={
          board.attended
            ? t('common.ok')
            : busy
              ? t('account.blocked.loading')
              : error
                ? t('common.retry')
                : t('rewards.claim', { count })
        }
      />
      <Txt kind="meta" style={styles.center}>
        {t('attendance.reset')}
      </Txt>
    </Overlay>
  );
}

const styles = StyleSheet.create({
  entry: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: p.space[1],
    backgroundColor: C.paper,
    minHeight: s.size.tapMin,
    paddingHorizontal: s.spacing.control,
    borderRadius: s.radius.full,
    borderWidth: s.stroke.strong,
    borderColor: C.brown,
    marginTop: p.space[2],
  },
  dot: {
    position: 'absolute',
    top: 0,
    right: 0,
    backgroundColor: C.pink,
    borderColor: C.brown,
    borderWidth: s.stroke.default,
    width: p.space[3],
    height: p.space[3],
    borderRadius: s.radius.full,
  },
  header: { flexDirection: 'row', alignItems: 'center' },
  heading: { flex: 1, textAlign: 'center' },
  center: { textAlign: 'center' },
  bold: { fontWeight: s.typography.extraBold, color: C.ink, textAlign: 'center' },
  grid: { gap: p.space[2] },
  row: { flexDirection: 'row', gap: p.space[2] },
  slot: {
    flexGrow: 1,
    flexBasis: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: p.space[2],
    gap: p.space[1],
    backgroundColor: C.cream,
    borderWidth: s.stroke.strong,
    borderColor: s.color.divider,
    borderRadius: s.radius.control,
  },
  last: {
    flexDirection: 'row',
    flexBasis: 'auto',
    gap: s.spacing.component,
    backgroundColor: C.butter,
    flexWrap: 'wrap',
  },
  today: {
    backgroundColor: C.soft,
    borderColor: C.brown,
    boxShadow: componentTokens.attendance.shadow,
  },
  done: { backgroundColor: C.paper },
  icon: { alignItems: 'center', justifyContent: 'center' },
  stamp: {
    position: 'absolute',
    width: p.space[8],
    height: p.space[8],
    borderRadius: s.radius.full,
    backgroundColor: C.sky,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: s.stroke.strong,
    borderColor: C.brown,
  },
});
