/**
 * 방문 상인 흐름 — 주민 홈에서 상인을 누르면 대화창 → 장터 → (미리보기) → 받기.
 * 안 가진 테마는 claim 뒤 이 섬에 PATCH appearance, 이미 가진 테마는 claim 없이 켜기만 한다.
 */
import { ISLAND_THEME_PACKS } from '@/assets/ota/themes';
import { MotionContext } from '@/design-system/primitives';
import { t } from '@/i18n';
import {
  claimIslandTheme,
  getIslandInventory,
  getMyInventory,
  patchIslandAppearance,
} from '@/services/api/shop';
import { ApiError } from '@/services/api/client';
import { initialState, reducer, type State } from '@/services/model';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { useReducer } from 'react';
import { Pressable, Text } from 'react-native';
import { VisitingMerchantHome, type MerchantMapProps } from './VisitingMerchantHome';

jest.mock('../useShop', () => ({
  useShop: () => ({ wallets: { villagePoints: 2000 }, retry: jest.fn(), buy: jest.fn() }),
}));
jest.mock('@/services/api/shop', () => ({
  getShopProduct: async () => ({ id: 'christmas', price: 1800, productVersion: 1 }),
  claimIslandTheme: jest.fn(),
  getIslandInventory: jest.fn(),
  getMyInventory: jest.fn(),
  patchIslandAppearance: jest.fn(),
}));
// 지도(WorldMap)는 이 테스트 밖이다 — 낮·밤 훅만 쓴다
jest.mock('@/screens/island/WorldMap', () => ({ useVillageDayNight: () => 'day' }));
jest.mock('@/utils/layout', () => ({
  useAppLayout: () => ({
    width: 402,
    height: 874,
    fontScale: 1,
    insets: { top: 52, bottom: 32, left: 0, right: 0 },
    landscape: false,
    compact: false,
    floatingWidth: 362,
    modalWidth: 362,
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 52, bottom: 32, left: 0, right: 0 }),
}));

const pack = ISLAND_THEME_PACKS.find((p) => p.merchant)!;
const ISLAND = '11111111-2222-4333-8444-555555555555';
const season = [{ themeId: pack.id, claimUntil: '2999-01-06T00:00:00+09:00' }];

const inventory = (islandThemes: string[]) => ({
  clothes: [],
  decor: [],
  hulls: ['raft'],
  islandThemes,
  seasonalIslandThemes: season,
  inventoryVersion: 1,
  equipped: { clothes: null, decor: null, hull: 'raft', position: 'front', version: 1 },
});
const shared = {
  audio: [],
  islandThemes: [],
  buildingThemes: [],
  inventoryVersion: 1,
  appearance: { islandThemeId: 'default', buildingThemes: {}, version: 5 },
};

const serverState = (over: Partial<State> = {}): State => ({
  ...initialState(true),
  serverIslands: {
    memberships: [],
    currentIslandId: ISLAND,
    lossReason: null,
    candidates: [],
    nextCursor: null,
    visit: null,
    joinRequests: [],
    requestStatus: [],
  },
  ...over,
});

let lastMap: MerchantMapProps | null = null;
// 홈 스냅샷 재조회(SERVER_HOME)를 흉내 내려고 하네스의 dispatch 를 꺼내 둔다
let harnessDispatch: ((a: unknown) => void) | null = null;
const homeFacts = (themeId: string) => ({
  islandId: ISLAND,
  completedBuildings: ['hall'],
  members: [],
  home: {
    island: {
      id: ISLAND,
      name: '소다 섬',
      memberCount: 2,
      maxMembers: 15,
      role: 'member',
      themeId,
    },
    wallets: { villagePoints: 0 },
  },
});
const retryHome = jest.fn();
const notify = jest.fn();
const setSceneGuideOpen = jest.fn();

function Harness({ initial }: { initial: State }) {
  const [state, dispatch] = useReducer(reducer as any, initial) as [State, any];
  harnessDispatch = dispatch;
  return (
    <MotionContext.Provider value>
      <VisitingMerchantHome
        context={
          {
            state,
            dispatch,
            server: true,
            island: { theme: 'default' },
            e: { retryHome },
            notify,
          } as any
        }
        e={{
          state,
          dispatch,
          notify,
          islands: {} as any,
          retryHome,
          backOverride: { current: null },
          setSceneGuideOpen,
        }}
        blocked={false}
        renderHome={({ map }) => {
          lastMap = map;
          return map.visitingMerchant ? (
            <Pressable testID="map-merchant" onPress={map.visitingMerchant.onPress}>
              <Text>{map.visitingMerchant.mode}</Text>
            </Pressable>
          ) : null;
        }}
      />
    </MotionContext.Provider>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  lastMap = null;
  (getIslandInventory as jest.Mock).mockResolvedValue(shared);
  (patchIslandAppearance as jest.Mock).mockResolvedValue({
    islandThemeId: pack.id,
    buildingThemes: {},
    version: 6,
    islandThemeAppliedBy: 'me',
  });
});

test('안 가진 테마: 대화창 → 장터 → 받기 = claim → 외양 새로 읽기 → PATCH → 완료 대화창', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([]));
  (claimIslandTheme as jest.Mock).mockResolvedValue(inventory([pack.id]));
  const screen = await render(<Harness initial={serverState()} />);

  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  expect(screen.getByText('sell')).toBeTruthy();
  // 흐름이 닫혀 있으면 지도 위 상인은 돌아다닌다.
  expect(lastMap?.visitingMerchant?.talking).toBe(false);
  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  expect(screen.getByText(t(pack.merchant!.dialogs.sell.textKey))).toBeTruthy();
  // 대화창·장터·완료 대화창이 열려 있는 동안은 서 있다.
  expect(lastMap?.visitingMerchant?.talking).toBe(true);

  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  expect(screen.getByTestId('merchant-shop')).toBeTruthy();
  expect(lastMap?.visitingMerchant?.talking).toBe(true);
  await act(async () => fireEvent.press(screen.getByTestId('merchant-take')));

  await waitFor(() =>
    expect(screen.getByText(t(pack.merchant!.dialogs.done.textKey))).toBeTruthy(),
  );
  const claim = claimIslandTheme as jest.Mock,
    read = getIslandInventory as jest.Mock,
    patch = patchIslandAppearance as jest.Mock;
  expect(claim).toHaveBeenCalledTimes(1);
  expect(claim.mock.calls[0][0]).toBe(pack.id);
  expect(typeof claim.mock.calls[0][1]).toBe('string');
  expect(patch).toHaveBeenCalledTimes(1);
  expect(patch.mock.calls[0][0]).toBe(ISLAND);
  expect(patch.mock.calls[0][1]).toEqual({ islandThemeId: pack.id, expectedVersion: 5 });
  // 순서: claim → 외양 읽기 → PATCH
  expect(claim.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]);
  expect(read.mock.invocationCallOrder[0]).toBeLessThan(patch.mock.invocationCallOrder[0]);
  expect(retryHome).toHaveBeenCalledTimes(1);
  // 지도가 새 테마를 받기 전까지 받은 테마를 섬 테마로 본다(미리보기가 아니라 바닥 전환을 재생한다), 상인은 owned 로 바뀐다
  expect(lastMap?.themeAppliedId).toBe(pack.id);
  expect(lastMap?.themePreviewId).toBeUndefined();
  expect(lastMap?.visitingMerchant?.mode).toBe('owned');
  expect(lastMap?.visitingMerchant?.talking).toBe(true);
  expect(screen.queryByTestId('merchant-shop')).toBeNull();
  // 완료 대화창을 닫으면 다시 걷는다.
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  expect(lastMap?.visitingMerchant?.talking).toBe(false);
});

test('이미 가진 테마: 흔들어 보기 → 미리보기(지도 테마·낮밤·HUD 끔) → 받기는 claim 없이 PATCH 만', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([pack.id]));
  const screen = await render(<Harness initial={serverState()} />);

  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  // 모션 줄이기라 흔들림 없이 바로 미리보기
  await act(async () => fireEvent.press(screen.getByTestId('merchant-shake')));
  expect(screen.getByTestId('merchant-preview')).toBeTruthy();
  expect(lastMap).toMatchObject({
    themePreviewId: pack.id,
    dayNight: 'day',
    showHud: false,
    showActions: false,
  });
  // 미리보기 동안에도 상인은 서 있다.
  expect(lastMap?.visitingMerchant?.talking).toBe(true);
  await act(async () => fireEvent.press(screen.getByText(t('ui.village.night'))));
  expect(lastMap?.dayNight).toBe('night');

  await act(async () => fireEvent.press(screen.getByTestId('merchant-preview-take')));
  await waitFor(() =>
    expect(screen.getByText(t(pack.merchant!.dialogs.done.textKey))).toBeTruthy(),
  );
  expect(claimIslandTheme).not.toHaveBeenCalled();
  expect(patchIslandAppearance).toHaveBeenCalledTimes(1);
  // 미리보기가 끝나면 낮·밤·HUD 는 지도 기본값으로 돌아간다
  expect(lastMap?.dayNight).toBeUndefined();
  expect(lastMap?.showHud).toBeUndefined();
});

test('받기 뒤 다시 읽은 홈이 다른 테마면(그새 남이 되돌림) 임시 테마를 내려놓는다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([pack.id]));
  const screen = await render(<Harness initial={serverState()} />);
  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-take')));
  await waitFor(() => expect(lastMap?.themeAppliedId).toBe(pack.id));
  expect(lastMap?.visitingMerchant?.mode).toBe('owned');

  // 홈 재조회가 아닌 다른 상태 변경(상태는 깊게 복사된다)으로는 내려놓지 않는다
  await act(async () => harnessDispatch!({ type: 'DEMO_CREDIT', fish: 0 }));
  expect(lastMap?.themeAppliedId).toBe(pack.id);
  // retryHome 이 읽어 온 최신 홈 — 다른 주민이 기본 섬으로 되돌려 둔 상태
  await act(async () => harnessDispatch!({ type: 'SERVER_HOME', facts: homeFacts('default') }));
  expect(lastMap?.themeAppliedId).toBeUndefined();
  expect(lastMap?.visitingMerchant?.mode).toBe('sell');
});

test('미리보기를 닫으면 홈을 다시 읽는다(미리보기 동안 놓친 테마 변경 복구)', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([pack.id]));
  const screen = await render(<Harness initial={serverState()} />);
  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-shake')));
  expect(lastMap?.themePreviewId).toBe(pack.id);
  expect(retryHome).not.toHaveBeenCalled();

  // 미리보기를 닫으면 장터로 돌아간다
  await act(async () => fireEvent.press(screen.getByTestId('merchant-preview-close')));
  expect(screen.getByTestId('merchant-shop')).toBeTruthy();
  expect(retryHome).toHaveBeenCalledTimes(1);
});

test('흐름이 열려 있는 동안 운영진 편지를 막고, 닫거나 언마운트하면 푼다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([]));
  const screen = await render(<Harness initial={serverState()} />);
  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  expect(setSceneGuideOpen).not.toHaveBeenCalled();

  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  expect(setSceneGuideOpen).toHaveBeenLastCalledWith(true);
  // 장터로 넘어가도 계속 막는다(다시 부르지 않는다)
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  expect(setSceneGuideOpen).toHaveBeenCalledTimes(1);

  // 흐름이 열린 채 언마운트돼도 푼다
  await act(async () => screen.unmount());
  expect(setSceneGuideOpen).toHaveBeenLastCalledWith(false);

  setSceneGuideOpen.mockClear();
  const again = await render(<Harness initial={serverState()} />);
  await waitFor(() => expect(again.getByTestId('map-merchant')).toBeTruthy());
  await act(async () => fireEvent.press(again.getByTestId('map-merchant')));
  // 대화창 「다음에」로 닫으면 푼다
  const later = t(pack.merchant!.dialogs.sell.secondaryKey!);
  await act(async () => fireEvent.press(again.getByText(later)));
  expect(setSceneGuideOpen.mock.calls).toEqual([[true], [false]]);
  await again.unmount();
});

test('받기 실패: 오류 알림만 띄우고 장터에 그대로 남는다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([pack.id]));
  (patchIslandAppearance as jest.Mock).mockRejectedValue(
    new ApiError('VERSION_CONFLICT', '버전이 달라요', 409),
  );
  const screen = await render(<Harness initial={serverState()} />);

  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-take')));

  await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(screen.getByTestId('merchant-shop')).toBeTruthy();
  expect(lastMap?.themePreviewId).toBeUndefined();
  expect(lastMap?.themeAppliedId).toBeUndefined();
  expect(retryHome).not.toHaveBeenCalled();
});

test('구경 중이면 상인이 없고 인벤토리도 읽지 않는다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([]));
  await render(
    <Harness initial={serverState({ visitingIslandId: 'other', seasonalIslandThemes: season })} />,
  );
  expect(lastMap?.visitingMerchant).toBeNull();
  expect(getMyInventory).not.toHaveBeenCalled();
});

test('이 섬이 이미 그 테마로 바뀌어 있으면(남이 켬) PATCH 를 보내지 않는다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(inventory([pack.id]));
  (getIslandInventory as jest.Mock).mockResolvedValue({
    ...shared,
    appearance: {
      islandThemeId: pack.id,
      buildingThemes: {},
      version: 7,
      islandThemeAppliedBy: 'other',
    },
  });
  const screen = await render(<Harness initial={serverState()} />);

  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  await act(async () => fireEvent.press(screen.getByTestId('map-merchant')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-dialog-primary')));
  await act(async () => fireEvent.press(screen.getByTestId('merchant-take')));

  await waitFor(() =>
    expect(screen.getByText(t(pack.merchant!.dialogs.done.textKey))).toBeTruthy(),
  );
  expect(claimIslandTheme).not.toHaveBeenCalled();
  expect(patchIslandAppearance).not.toHaveBeenCalled();
});

test('유료 테마는 결제 확인 전에 무료 지급하거나 섬을 바꾸지 않는다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue({
    ...inventory([]),
    seasonalIslandThemes: [{ ...season[0], paid: true }],
  });
  const screen = await render(<Harness initial={serverState()} />);
  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  for (const id of ['map-merchant', 'merchant-dialog-primary', 'merchant-take']) {
    await act(async () => fireEvent.press(screen.getByTestId(id)));
  }
  expect(await screen.findByText(t('rewards.storeUnavailable'))).toBeTruthy();
  const buy = await screen.findByText(t('rewards.fishBuy', { count: 1800 }));
  await fireEvent.press(buy);
  expect(screen.getByText(t('rewards.sharedCost', { count: 1800 }))).toBeTruthy();
  expect(claimIslandTheme).not.toHaveBeenCalled();
  expect(patchIslandAppearance).not.toHaveBeenCalled();
});

test('유료 테마 미리보기에서 결제를 취소하고 내 섬으로 바로 복귀한다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue({
    ...inventory([]),
    seasonalIslandThemes: [{ ...season[0], paid: true }],
  });
  const screen = await render(<Harness initial={serverState()} />);
  await waitFor(() => expect(screen.getByTestId('map-merchant')).toBeTruthy());
  for (const id of [
    'map-merchant',
    'merchant-dialog-primary',
    'merchant-shake',
    'merchant-preview-take',
  ]) {
    await fireEvent.press(screen.getByTestId(id));
  }
  await fireEvent.press(screen.getByText(t('common.cancel')));
  expect(screen.getByText(t('islandThemes.ui.previewOnly'))).toBeTruthy();
  await fireEvent.press(screen.getByText(t('islandThemes.ui.returnHome')));
  expect(lastMap?.themePreviewId).toBeUndefined();
  expect(lastMap?.visitingMerchant?.talking).toBe(false);
  expect(claimIslandTheme).not.toHaveBeenCalled();
  expect(patchIslandAppearance).not.toHaveBeenCalled();
});
