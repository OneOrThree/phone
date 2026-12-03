import { Badge, Btn, NavBtn, Seg } from '@/design-system/patterns';
import { primitiveTokens, semanticTokens } from '@/design-system/tokens';
import { t } from '@/i18n';
import { useAppLayout } from '@/utils/layout';
import { View } from 'react-native';

type TimeOfDay = 'day' | 'night';
const TIMES: TimeOfDay[] = ['day', 'night'];
// 낮·밤 전환 폭 — 두 칸이 「낮」「밤」 한 글자씩이라 좁게 둔다
const SEG_WIDTH = 112;
// 가로 화면에서 아래 [받기] 를 모으는 최대 폭
const TAKE_MAX_WIDTH = 360;

/**
 * 「우리 섬 미리보기」 위에 얹는 조작 — 지도는 부모가 themePreviewId·timeOfDayOverride 로 그린다.
 * 위: 「미리보기」 알약 · 낮/밤 · ×(장터로), 아래: [받기].
 */
export function MerchantPreview({
  time,
  busy,
  onTime,
  onClose,
  onTake,
}: {
  time: TimeOfDay;
  busy: boolean;
  onTime: (time: TimeOfDay) => void;
  onClose: () => void;
  onTake: () => void;
}) {
  const L = useAppLayout();
  const side = Math.max(semanticTokens.spacing.component, L.insets.left, L.insets.right);
  const takeWidth = Math.min(L.width - 2 * semanticTokens.spacing.page, TAKE_MAX_WIDTH);
  return (
    <>
      <View
        testID="merchant-preview"
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          top: Math.max(L.insets.top, semanticTokens.spacing.control),
          left: side,
          right: side,
          flexDirection: 'row',
          alignItems: 'center',
          gap: semanticTokens.spacing.control,
        }}
      >
        <Badge style={{ alignSelf: 'center' }}>{t('islandThemes.ui.preview')}</Badge>
        <Seg
          small
          items={TIMES}
          value={time}
          onChange={onTime}
          labelFor={(x: TimeOfDay) => t(x === 'day' ? 'ui.village.day' : 'ui.village.night')}
          style={{ width: SEG_WIDTH }}
        />
        <NavBtn
          close
          testID="merchant-preview-close"
          label={t('islandThemes.ui.backToShop')}
          onPress={onClose}
          style={{ marginLeft: 'auto' }}
        />
      </View>
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: (L.width - takeWidth) / 2,
          width: takeWidth,
          bottom: Math.max(
            L.insets.bottom + primitiveTokens.space[2],
            semanticTokens.spacing.section,
          ),
        }}
      >
        <Btn
          id="merchant-preview-take"
          title={t('islandThemes.ui.take')}
          disabled={busy}
          onPress={onTake}
        />
      </View>
    </>
  );
}
