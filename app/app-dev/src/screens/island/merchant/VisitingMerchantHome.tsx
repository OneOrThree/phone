import { ThemeReceipt } from './ThemeReceipt';
import { GuideBox } from '@/components/NpcGuide';
import { ThemeShop } from '@/screens/shop/ThemeShop';
import type { ScreenContext } from '../navigation/useScreenState';
import { useShop } from '../useShop';
import { Btn } from '@/design-system/patterns';
import { errorText, t } from '@/i18n';
import type { ScreenEnvironment } from '@/navigation/ScreenEnvironment';
import { visitingMerchantFor } from '@/screens/island/islandThemePolicy';
import { useIslandThemes } from '@/screens/island/useIslandThemes';
import { useVillageDayNight, type VillageDayNight } from '@/screens/island/WorldMap';
import { homeIsland } from '@/services/model';
import { useAppLayout } from '@/utils/layout';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { MerchantPreview } from './MerchantPreview';
import { MerchantShop } from './MerchantShop';

/** 부모가 FinalIsland 에 그대로 펼쳐 넘기는 값. 미리보기 동안만 HUD·조작을 끈다. */
export type MerchantMapProps = {
  themePreviewId?: string;
  /** 방금 받은 테마 — 홈 스냅샷이 새 값을 실어 올 때까지 섬 테마로 본다(미리보기와 달리 지도가 바닥 전환을 재생한다). */
  themeAppliedId?: string;
  dayNight?: VillageDayNight;
  visitingMerchant: {
    themeId: string;
    mode: 'sell' | 'owned';
    onPress: () => void;
    /** 대화창·장터·미리보기 흐름이 열려 있는 동안 true — 지도 위 상인이 그동안 서 있는다. */
    talking: boolean;
  } | null;
  showHud?: boolean;
  showActions?: boolean;
};

type Phase =
  | { kind: 'idle' }
  | { kind: 'dialog'; dialog: 'sell' | 'owned' | 'done' }
  | { kind: 'shop' }
  | { kind: 'checkout'; from: { kind: 'shop' } | { kind: 'preview'; time: VillageDayNight } }
  | { kind: 'receipt' }
  | { kind: 'preview'; time: VillageDayNight };

const IDLE: Phase = { kind: 'idle' };

/**
 * 시즌 방문 상인(크리스마스 = 루돌프) 흐름을 주민 홈 위에 얹는다. 지도는 renderHome 이 그리고, 여기서는 지도에 넘길 값과
 * 대화창·장터·미리보기 조작만 맡는다. 테마 이름을 모르고 팩(merchant)과 서버 값(seasonalIslandThemes)으로만 정한다.
 *
 * - 상인은 서버 모드 주민 홈(구경 중 아님)에서 시즌 테마의 팩에 merchant 가 있을 때만 나온다.
 * - 누르면 sell(이 섬이 아직 그 테마가 아님 — 산 사람도 같다) 또는 owned 대화창. [구경하기] → 장터 → [우리 섬 미리보기] → 미리보기.
 * - [받기]: 유료 구매 후에는 보관하고 적용을 선택할 때만, 무료 테마는 claim 후 이 섬에 PATCH appearance → 완료 대화창. 실패하면 오류 알림만 띄우고 화면은 그대로 둔다.
 */
export function VisitingMerchantHome({
  context,
  e,
  blocked,
  renderHome,
}: {
  context: ScreenContext;
  e: Pick<
    ScreenEnvironment,
    'state' | 'dispatch' | 'notify' | 'islands' | 'retryHome' | 'backOverride' | 'setSceneGuideOpen'
  >;
  /** 다른 안내(이름 짓기·튜토리얼·집중·화면 전환·잡지 안내)가 떠 있으면 상인을 눌러도 열지 않는다. */
  blocked: boolean;
  /** active = 상인 흐름(대화창·장터·미리보기)이 열려 있음 — 부모가 채팅 줄·잡지 안내를 비킨다. */
  renderHome: (p: { map: MerchantMapProps; active: boolean }) => React.ReactNode;
}) {
  const { state } = e;
  const L = useAppLayout();
  const clock = useVillageDayNight();
  const islandId =
    e.islands && !state.visitingIslandId ? (state.serverIslands?.currentIslandId ?? null) : null;
  const themes = useIslandThemes({
    active: !!islandId,
    islandId,
    dispatch: e.dispatch as (a: { type: string; [key: string]: unknown }) => void,
  });
  // 받은 직후 이 섬 테마 — 지도가 읽는 섬 테마가 새 값을 받을 때까지(홈 스냅샷 재조회) 지도에 대신 넘긴다.
  // homeSeq = 받기 성공 시점의 홈 스냅샷 세대. 그 뒤 새 스냅샷이 오면(받기 뒤 다시 읽은 것) 서버 값이 정본이라 내려놓는다 —
  // 그 사이 다른 주민이 기본 섬으로 되돌렸으면 테마 문자열이 끝내 같아지지 않으므로 문자열만 보고 기다리지 않는다.
  // 상태는 액션마다 깊게 복사되므로 home 참조가 아니라 SERVER_HOME 때만 느는 세대로 가른다.
  const homeSeq = state.serverIslands?.homeSeq ?? 0;
  const latestHomeSeq = useRef(homeSeq);
  latestHomeSeq.current = homeSeq;
  const [applied, setApplied] = useState<{ themeId: string; homeSeq: number } | null>(null);
  // 지금 이 섬 테마 — 서버 모드는 홈 스냅샷의 island.themeId 로 채워진다(displayIsland).
  const islandTheme = homeIsland(state).theme;
  useEffect(() => {
    if (applied && (islandTheme === applied.themeId || homeSeq !== applied.homeSeq))
      setApplied(null);
  }, [applied, islandTheme, homeSeq]);
  const merchant = visitingMerchantFor({
    // 방금 읽은 내 인벤토리가 있으면 그것, 없으면 저장된 state 값
    seasonal: themes.mine?.seasonalIslandThemes ?? state.seasonalIslandThemes ?? [],
    resident: !!islandId,
    currentThemeId: applied?.themeId ?? islandTheme,
    now: Date.now(),
  });
  const [phase, setPhase] = useState<Phase>(IDLE);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  // 시즌이 끝났거나 섬을 떠나 상인이 사라지면 열린 흐름도 닫는다.
  useEffect(() => {
    if (!merchant && phase.kind !== 'idle') setPhase(IDLE);
  }, [merchant, phase.kind]);

  // 지도에 넘기는 onPress 는 늘 같은 함수 — 최신 값은 ref 로 읽는다.
  const latest = useRef({ blocked, phase, merchant, islandId });
  latest.current = { blocked, phase, merchant, islandId };
  const open = useCallback(() => {
    const now = latest.current;
    if (now.blocked || now.phase.kind !== 'idle' || !now.merchant) return;
    setPhase({ kind: 'dialog', dialog: now.merchant.mode === 'owned' ? 'owned' : 'sell' });
  }, []);

  // 안드로이드 뒤로 가기: 대화창·장터는 닫고, 미리보기는 장터로 돌아간다.
  const { backOverride } = e;
  useEffect(() => {
    if (phase.kind === 'idle' || !backOverride) return;
    const own = () => {
      if (busy) return true;
      setPhase(
        phase.kind === 'checkout' ? phase.from : phase.kind === 'preview' ? { kind: 'shop' } : IDLE,
      );
      return true;
    };
    backOverride.current = own;
    return () => {
      if (backOverride.current === own) backOverride.current = null;
    };
  }, [phase, busy, backOverride]);

  const owned = themes.mine?.islandThemes ?? state.islandThemes ?? [];
  const mine = !!merchant && owned.includes(merchant.pack.id);
  const takeTitle = merchant?.paid
    ? t(mine ? 'islandThemes.ui.apply' : 'islandThemes.ui.buy')
    : undefined;
  const take = async (confirmed = false) => {
    if (busy || !merchant) return;
    const themeId = merchant.pack.id;
    setBusy(true);
    try {
      // 이미 가진 테마는 다시 받지 않고 이 섬에 켜기만 한다.
      if (!mine && merchant.paid && !confirmed) {
        setPhase({ kind: 'checkout', from: phase.kind === 'preview' ? phase : { kind: 'shop' } });
        return;
      }
      if (!mine && !merchant.paid) await themes.claim(themeId);
      await themes.apply(themeId);
      if (!mounted.current) return;
      setApplied({ themeId, homeSeq: latestHomeSeq.current });
      setPhase({ kind: 'dialog', dialog: 'done' });
      e.retryHome();
    } catch (thrown) {
      const message = errorText(thrown);
      if (message) e.notify(message);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const merchantId = merchant?.pack.id ?? null;
  const mode = merchant?.mode ?? null;
  // 대화창·장터·미리보기(받기 뒤 완료 대화창 포함)가 열려 있는 동안 지도 위 상인은 서 있는다.
  const talking = phase.kind !== 'idle';

  // 운영진의 편지(GROMO-2615) — 상인 흐름이 열려 있는 동안은 편지가 장터 위에 뜨지 않게 App 에 알린다.
  // 홈 안내(useScreenState)와 같은 신호다. 닫히거나 언마운트되면(정리 함수) 반드시 false 로 돌린다.
  const setSceneGuideOpen = e.setSceneGuideOpen;
  useEffect(() => {
    if (!talking) return;
    setSceneGuideOpen?.(true);
    return () => setSceneGuideOpen?.(false);
  }, [talking, setSceneGuideOpen]);
  const visitingMerchant = useMemo(
    () => (merchantId && mode ? { themeId: merchantId, mode, onPress: open, talking } : null),
    [merchantId, mode, open, talking],
  );
  const previewing = phase.kind === 'preview';
  // 미리보기 동안 지도는 showActions=false 라 섬 실시간 사건(다른 주민의 테마 변경·켠 사람이 나감)을 받지 않는다.
  // 미리보기를 닫으면 홈 스냅샷을 다시 읽어 놓친 외양을 되찾는다.
  const retryHomeRef = useRef(e.retryHome);
  retryHomeRef.current = e.retryHome;
  const wasPreviewing = useRef(false);
  useEffect(() => {
    if (wasPreviewing.current && !previewing) retryHomeRef.current();
    wasPreviewing.current = previewing;
  }, [previewing]);
  const map: MerchantMapProps = {
    visitingMerchant,
    ...(previewing && merchantId
      ? { themePreviewId: merchantId, dayNight: phase.time, showHud: false, showActions: false }
      : applied
        ? { themeAppliedId: applied.themeId }
        : {}),
  };
  const modal = phase.kind === 'shop' || phase.kind === 'checkout' || phase.kind === 'receipt';
  const dialogWidth = L.compact ? Math.min(L.floatingWidth, 374) : L.floatingWidth;
  const dialog =
    phase.kind === 'dialog' && merchant ? merchant.pack.merchant.dialogs[phase.dialog] : null;
  const closeDialog = () => setPhase(IDLE);

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flex: 1 }}
        accessibilityElementsHidden={modal}
        importantForAccessibility={modal ? 'no-hide-descendants' : 'auto'}
      >
        {renderHome({ map, active: phase.kind !== 'idle' })}
      </View>
      {dialog && merchant && (
        <GuideBox
          portrait={merchant.pack.merchant.portrait[clock]}
          text={t(dialog.textKey)}
          accessibilityViewIsModal
          style={{
            left: (L.width - dialogWidth) / 2,
            width: dialogWidth,
            // 잡지 펠리컨 안내와 같은 자리 — 건설 카드·집중 시작 버튼 위
            bottom: L.compact ? 110 : L.insets.bottom + 118,
          }}
          onSkip={dialog.secondaryKey ? closeDialog : undefined}
          skipTitle={dialog.secondaryKey ? t(dialog.secondaryKey) : undefined}
        >
          <Btn
            id="merchant-dialog-primary"
            small
            title={t(dialog.primaryKey)}
            style={{ minWidth: 96 }}
            onPress={() =>
              setPhase(phase.kind === 'dialog' && phase.dialog === 'sell' ? { kind: 'shop' } : IDLE)
            }
          />
        </GuideBox>
      )}
      {phase.kind === 'receipt' && merchant && (
        <ThemeReceipt
          pack={merchant.pack}
          busy={busy}
          onLater={closeDialog}
          onApply={() => void take(true)}
        />
      )}
      {phase.kind === 'checkout' && merchant && (
        <MerchantCheckout
          context={context}
          close={() => {
            void themes.reload();
            setPhase(phase.from);
          }}
        />
      )}
      {phase.kind === 'shop' && merchant && (
        <MerchantShop
          pack={merchant.pack}
          paid={merchant.paid}
          claimUntil={mine ? undefined : merchant.claimUntil}
          busy={busy}
          onClose={closeDialog}
          onShaken={() => setPhase({ kind: 'preview', time: clock })}
          takeTitle={takeTitle}
          onTake={() => void take()}
        />
      )}
      {phase.kind === 'preview' && merchant && (
        <MerchantPreview
          unowned={merchant.paid && !mine}
          onHome={closeDialog}
          time={phase.time}
          busy={busy}
          onTime={(time) => setPhase({ kind: 'preview', time })}
          onClose={() => setPhase({ kind: 'shop' })}
          takeTitle={takeTitle}
          onTake={() => void take()}
        />
      )}
    </View>
  );
}

function MerchantCheckout({ context, close }: { context: ScreenContext; close: () => void }) {
  const shopApi = useShop({
    active: !!context.server,
    islandId: context.state.serverIslands?.currentIslandId ?? null,
    route: 'shop',
    category: 'island',
    orderScope: 'personal',
    productId: null,
    dispatch: context.dispatch,
  });
  return <ThemeShop context={{ ...context, shopApi }} sheet={() => null} merchantClose={close} />;
}
