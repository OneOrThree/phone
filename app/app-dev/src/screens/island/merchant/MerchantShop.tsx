import type { IslandThemePack } from '@/assets/ota/themes';
import { Btn, NavBtn, Txt } from '@/design-system/patterns';
import { MotionContext } from '@/design-system/primitives';
import { componentTokens, primitiveTokens, semanticTokens } from '@/design-system/tokens';
import { t } from '@/i18n';
import { kstMonthDay } from '@/services/model/time';
import { useAppLayout } from '@/utils/layout';
import { THEME_FILL } from '../themeMap';
import { useContext, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';

const M = componentTokens.merchantShop;
// 스노볼 그림 비율(560×622) — 폭에서 높이를 구한다
const SHOWCASE_RATIO = 622 / 560;

/**
 * 시즌 방문 상인의 전용 장터 화면(크리스마스 = 스노볼 장터). 상점 상세 시트를 다시 쓰지 않는다.
 * 그림(배경·파는 물건·가게 상인)은 팩 merchant.shop, 버튼·글꼴·색은 앱 키트. 배치는 시안 ②(402×874)를 배율로 옮긴다.
 * [우리 섬 미리보기]는 스노볼을 0.9초 흔든 뒤 onShaken(모션 줄이기면 바로), [받기]는 onTake, ×는 onClose.
 */
export function MerchantShop({
  pack,
  landscape,
  ownership,
  unavailable,
  paid,
  claimUntil,
  busy,
  onClose,
  onShaken,
  takeTitle,
  onTake,
}: {
  pack?: IslandThemePack & { merchant: NonNullable<IslandThemePack['merchant']> };
  landscape?: { title: string; description: string; art: React.ReactNode };
  unavailable?: boolean;
  paid?: boolean;
  ownership?: string;
  claimUntil?: number;
  busy: boolean;
  onClose: () => void;
  onShaken: () => void;
  takeTitle?: string;
  onTake: () => void;
}) {
  const L = useAppLayout();
  const reduce = useContext(MotionContext);
  const shop = pack?.merchant.shop;
  const name = pack ? t(pack.nameKey) : landscape?.title;
  // 시트 글(이름·설명) 높이 — 큰 글자에서 늘면 스노볼을 줄여 한 화면에 넣는다
  const [textHeight, setTextHeight] = useState(60);
  const [shaking, setShaking] = useState(false);
  const angle = useRef(new Animated.Value(0)).current;
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );

  const closeTop = Math.max(L.insets.top, semanticTokens.spacing.control);
  const bottomPad = Math.max(L.insets.bottom, semanticTokens.spacing.page);
  const buttons = componentTokens.button.height + semanticTokens.spacing.control;
  const fixedSheet = M.sheetTextGap + textHeight + buttons + bottomPad;
  // 시안 배율 — 폭에 맞추되, 낮은 화면(가로·작은 폰)은 × 아래로 스노볼과 시트가 다 들어가게 줄인다
  const s = Math.max(
    0.45,
    Math.min(
      L.width / M.frameWidth,
      1.25,
      (L.height - closeTop - semanticTokens.size.tapMin - fixedSheet) /
        (M.showcase.rise + M.showcase.overlap),
      (L.height - closeTop - semanticTokens.size.tapMin) / (M.showcase.rise + M.sheetMinHeight),
    ),
  );
  const sheetHeight = shop
    ? Math.max(M.sheetMinHeight * s, M.showcase.overlap * s + fixedSheet)
    : Math.max(L.height * 0.32, fixedSheet + 20);
  const sheetTop = L.height - sheetHeight;
  // 가로·태블릿은 가운데 칸에 모은다(세로 폰은 화면 폭 그대로)
  const columnWidth = Math.min(L.width, Math.max(M.frameWidth * s, M.columnMinWidth));
  const columnLeft = (L.width - columnWidth) / 2;
  const globeWidth = M.showcase.width * s;
  const globe = {
    left: columnLeft + M.showcase.left * s,
    top: sheetTop - M.showcase.rise * s,
    width: globeWidth,
    height: globeWidth * SHOWCASE_RATIO,
  };
  const keeperSize = M.keeper.size * s;

  const shake = () => {
    if (shaking || busy) return;
    if (reduce || !shop) {
      onShaken();
      return;
    }
    setShaking(true);
    angle.setValue(0);
    Animated.sequence(
      M.shake.angles.map((value, i) =>
        Animated.timing(angle, {
          toValue: value,
          duration: M.shake.durations[i],
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ),
    ).start(() => {
      if (!live.current) return;
      setShaking(false);
      onShaken();
    });
  };

  return (
    <View testID="merchant-shop" accessibilityViewIsModal style={StyleSheet.absoluteFill}>
      {shop ? (
        <Image source={shop.backdrop} accessible={false} resizeMode="cover" style={THEME_FILL} />
      ) : (
        <View style={{ height: sheetTop + M.sheetRadius }}>{landscape?.art}</View>
      )}
      <View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: columnLeft,
          width: columnWidth,
          top: sheetTop,
          bottom: 0,
          paddingTop: (shop ? M.showcase.overlap * s : 0) + M.sheetTextGap,
          paddingHorizontal: semanticTokens.spacing.page,
          paddingBottom: bottomPad,
          borderTopWidth: semanticTokens.stroke.strong,
          borderLeftWidth: columnWidth < L.width ? semanticTokens.stroke.strong : 0,
          borderRightWidth: columnWidth < L.width ? semanticTokens.stroke.strong : 0,
          borderColor: M.sheetBorder,
          borderTopLeftRadius: M.sheetRadius,
          borderTopRightRadius: M.sheetRadius,
          backgroundColor: M.sheetBackground,
        }}
      >
        <View
          style={{ gap: semanticTokens.spacing.control }}
          onLayout={(ev) => setTextHeight(Math.ceil(ev.nativeEvent.layout.height))}
        >
          <Txt kind="h">{name}</Txt>
          <Txt>{pack ? t(pack.descriptionKey) : landscape?.description}</Txt>
          {!!ownership && <Txt kind="meta">{ownership}</Txt>}
          {claimUntil != null && (
            <Txt kind="meta">
              {t(paid ? 'islandThemes.ui.saleThrough' : 'islandThemes.ui.claimThrough', {
                date: kstMonthDay(claimUntil - 1),
              })}
            </Txt>
          )}
        </View>
        <View style={{ flex: 1 }} />
        <View
          style={{
            flexDirection: 'row',
            gap: semanticTokens.spacing.control,
            marginTop: semanticTokens.spacing.control,
          }}
        >
          <Btn
            id="merchant-shake"
            dynamicHeight
            kind="sec"
            title={t('islandThemes.ui.shake')}
            disabled={busy || shaking}
            onPress={shake}
            style={{ flex: 1 }}
          />
          <Btn
            id="merchant-take"
            dynamicHeight
            title={takeTitle ?? t('islandThemes.ui.take')}
            disabled={busy || shaking || unavailable}
            onPress={onTake}
            style={{ flex: 1 }}
          />
        </View>
      </View>
      {shop && (
        <>
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              ...globe,
              transform: [
                {
                  rotate: angle.interpolate({
                    inputRange: [-90, 90],
                    outputRange: ['-90deg', '90deg'],
                  }),
                },
              ],
            }}
          >
            <Image
              source={shop.showcase}
              accessible={false}
              resizeMode="contain"
              style={{ width: '100%', height: '100%' }}
            />
            <View
              style={{
                position: 'absolute',
                left: M.plaque.left * s,
                top: M.plaque.top * s,
                width: M.plaque.width * s,
                height: M.plaque.height * s,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Txt
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                accessible={false}
                style={{
                  fontSize: M.plaque.fontSize * Math.max(s, 0.8),
                  lineHeight: M.plaque.height * s,
                  fontWeight: '800',
                }}
              >
                {name}
              </Txt>
            </View>
          </Animated.View>
          <Image
            source={shop.keeper}
            accessible={false}
            resizeMode="contain"
            style={{
              position: 'absolute',
              left: columnLeft + columnWidth + M.keeper.overhang * s - keeperSize,
              top: sheetTop - M.keeper.rise * s,
              width: keeperSize,
              height: keeperSize,
            }}
          />
        </>
      )}
      <NavBtn
        close
        testID="merchant-shop-close"
        label={t('common.close')}
        onPress={onClose}
        style={{
          position: 'absolute',
          top: closeTop,
          right: Math.max(L.insets.right, primitiveTokens.space[2]),
        }}
      />
    </View>
  );
}
