import { Badge, Btn, NavBtn, Txt, art } from '@/design-system/patterns';
import { componentTokens, semanticTokens } from '@/design-system/tokens';
import { errorText, t } from '@/i18n';
import type { ScreenProps } from '@/navigation/ScreenEnvironment';
import { hallLiveIslandId } from '@/screens/island/hall/hallShared';
import { decorOptions } from '@/screens/island/islandThemePolicy';
import { useIslandThemes } from '@/screens/island/useIslandThemes';
import { viewIsland, type State } from '@/services/model';
import { useAppLayout } from '@/utils/layout';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';

const D = componentTokens.islandDecor;
// 가운데 창 최대 폭
const PANEL_MAX_WIDTH = 400;

/**
 * 회관 「섬 꾸미기」 — 「기본 섬」 + 내가(또는 이 섬이) 가진 테마 목록. 지금 켜진 것은 「적용 중」, 나머지는 [적용].
 * 섬장이 아니어도 쓴다. 서버 모드는 GET /me/inventory·GET /islands/{id}/inventory 로 읽고 PATCH appearance 로 켠다.
 * 목업 모드는 로컬 섬 테마(THEME)를 바꾼다.
 */
export function DecorPanel({
  e,
  notify,
  onClose,
}: {
  e: ScreenProps['e'];
  notify: (text: string) => void;
  onClose: () => void;
}) {
  const L = useAppLayout();
  const s: State = e.state,
    i = viewIsland(s),
    server = !!e.islands,
    islandId = hallLiveIslandId(e, s, i);
  const themes = useIslandThemes({
    active: server,
    islandId,
    withIsland: true,
    dispatch: e.dispatch as (a: { type: string; [key: string]: unknown }) => void,
  });
  const [busy, setBusy] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const ready = !server || themes.status === 'ready';
  const options = decorOptions(
    themes.mine?.islandThemes ?? s.islandThemes ?? [],
    server ? (themes.shared?.islandThemes ?? []) : i.sharedOwned,
    server ? themes.shared?.appearance.islandThemeId : i.theme,
  );

  const choose = async (id: string) => {
    if (busy) return;
    if (!server) {
      e.dispatch({ type: 'THEME', kind: 'island', value: id });
      return;
    }
    setBusy(id);
    try {
      await themes.apply(id);
      // 홈 지도는 홈 스냅샷의 island.themeId 로 그린다 — 회관에 있는 동안 다시 읽어 두면 홈으로 돌아가자마자
      // 새 테마로 전환이 재생된다(지도가 마지막으로 그린 테마 → 새 테마).
      e.retryHome();
    } catch (thrown) {
      const message = errorText(thrown);
      if (message) notify(message);
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const width = Math.min(L.width - 2 * semanticTokens.spacing.page, PANEL_MAX_WIDTH);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('common.close')}
        onPress={onClose}
        style={[
          StyleSheet.absoluteFill,
          { zIndex: 20, backgroundColor: componentTokens.overlay.background },
        ]}
      />
      <View
        pointerEvents="box-none"
        style={[
          StyleSheet.absoluteFill,
          {
            zIndex: 21,
            alignItems: 'center',
            justifyContent: 'center',
            paddingTop: L.insets.top + semanticTokens.spacing.control,
            paddingBottom: L.insets.bottom + semanticTokens.spacing.control,
          },
        ]}
      >
        <View
          testID="hall-decor"
          accessibilityViewIsModal
          style={{
            width,
            maxHeight: '100%',
            gap: semanticTokens.spacing.control,
            padding: semanticTokens.spacing.component,
            borderWidth: componentTokens.modal.borderWidth,
            borderColor: semanticTokens.color.outline,
            borderRadius: componentTokens.modal.radius,
            backgroundColor: semanticTokens.color.canvas,
            boxShadow: componentTokens.modal.shadow,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt kind="h17" style={{ flex: 1 }} accessibilityRole="header">
              {t('islandThemes.ui.decor')}
            </Txt>
            <NavBtn close testID="hall-decor-close" label={t('common.close')} onPress={onClose} />
          </View>
          {!ready ? (
            <View style={{ gap: semanticTokens.spacing.control, alignItems: 'flex-start' }}>
              <Txt kind="meta">
                {themes.status === 'error' ? t('ui.hall.retryLater') : t('ui.hall.loading')}
              </Txt>
              {themes.status === 'error' && (
                <Btn
                  id="hall-decor-retry"
                  small
                  kind="sec"
                  title={t('common.retry')}
                  onPress={themes.reload}
                />
              )}
            </View>
          ) : (
            <ScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ gap: semanticTokens.spacing.control }}
            >
              {options.map((option) => {
                const name = option.pack
                  ? t(option.pack.nameKey)
                  : t('islandThemes.ui.defaultIsland');
                return (
                  <View
                    key={option.id}
                    testID={`hall-decor-row-${option.id}`}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: semanticTokens.spacing.control,
                      padding: D.rowPadding,
                      borderWidth: semanticTokens.stroke.strong,
                      borderColor: semanticTokens.color.outline,
                      borderRadius: D.rowRadius,
                      backgroundColor: semanticTokens.color.surface,
                    }}
                  >
                    <Image
                      source={option.pack ? option.pack.card : art['island/whole']}
                      accessible={false}
                      resizeMode="cover"
                      style={{
                        width: D.thumbWidth,
                        height: D.thumbHeight,
                        borderRadius: D.thumbRadius,
                        borderWidth: semanticTokens.stroke.default,
                        borderColor: semanticTokens.color.outline,
                      }}
                    />
                    <Txt style={{ flex: 1, fontWeight: '700' }}>{name}</Txt>
                    {option.applied ? (
                      <Badge>{t('islandThemes.ui.applied')}</Badge>
                    ) : (
                      <Btn
                        id={`hall-decor-apply-${option.id}`}
                        small
                        kind="sec"
                        title={t('islandThemes.ui.apply')}
                        accessibilityLabel={`${t('islandThemes.ui.apply')}: ${name}`}
                        disabled={!!busy}
                        onPress={() => void choose(option.id)}
                      />
                    )}
                  </View>
                );
              })}
            </ScrollView>
          )}
        </View>
      </View>
    </>
  );
}
