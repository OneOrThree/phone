import { Image, StyleSheet } from 'react-native';
import { Btn, Overlay, Txt } from '@/design-system/patterns';
import { t } from '@/i18n';
import type { VisitingMerchantPick } from '../islandThemePolicy';

export function ThemeReceipt({
  pack,
  demo = false,
  busy = false,
  onLater,
  onApply,
}: {
  pack: VisitingMerchantPick['pack'];
  demo?: boolean;
  busy?: boolean;
  onLater: () => void;
  onApply: () => void;
}) {
  return (
    <Overlay
      close={() => {
        if (!busy) onLater();
      }}
      maxWidth={400}
    >
      <Txt kind="h" style={styles.center}>
        {t(demo ? 'islandThemes.ui.demoComplete' : 'islandThemes.ui.complete')}
      </Txt>
      <Image source={pack.merchant.shop.showcase} resizeMode="contain" style={styles.art} />
      <Txt style={styles.center}>{t('islandThemes.ui.saved', { name: t(pack.nameKey) })}</Txt>
      <Txt kind="meta" style={styles.center}>
        {t(demo ? 'islandThemes.ui.demoLater' : 'islandThemes.ui.hallLater')}
      </Txt>
      <Btn disabled={busy} title={t('islandThemes.ui.applyNow')} onPress={onApply} />
      <Btn disabled={busy} kind="sec" title={t('islandThemes.ui.later')} onPress={onLater} />
    </Overlay>
  );
}
const styles = StyleSheet.create({
  center: { textAlign: 'center' },
  art: { height: 144, width: 144, alignSelf: 'center' },
});
