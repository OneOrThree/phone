/**
 * 회관 「섬 꾸미기」 — 책상 견본 상자 이름표로 열고, 「기본 섬」 + 내가 가진 테마만 보여 주며, 지금 켜진 것은 「적용 중」.
 * [적용] 은 외양을 새로 읽은 version 으로 PATCH /islands/{id}/appearance 한다. 섬장이 아니어도 쓴다.
 */
import { ISLAND_THEME_PACKS } from '@/assets/ota/themes';
import { t } from '@/i18n';
import { createPreviewEnvironment } from '@/navigation/previewEnvironment';
import { Hall } from '@/screens/island/Hall';
import {
  claimIslandTheme,
  getIslandInventory,
  getMyInventory,
  patchIslandAppearance,
} from '@/services/api/shop';
import { initialState, type State } from '@/services/model';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react-native';

jest.mock('@/services/api/shop', () => ({
  claimIslandTheme: jest.fn(),
  getIslandInventory: jest.fn(),
  getMyInventory: jest.fn(),
  patchIslandAppearance: jest.fn(),
}));
jest.mock('@/services/posthog', () => ({
  captureProductEvent: () => {},
  getPostHogClient: () => null,
  initPostHog: () => {},
  trackPostHogScreen: () => {},
  identifyPostHogUser: () => {},
  resetPostHogUser: () => {},
}));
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

const pack = ISLAND_THEME_PACKS[0];
const ISLAND = '3f6b9c2a-7d4e-4a1b-8c5d-2e9f0a1b3c4d';

const myInventory = (islandThemes: string[]) => ({
  clothes: [],
  decor: [],
  hulls: ['raft'],
  islandThemes,
  seasonalIslandThemes: [],
  inventoryVersion: 1,
  equipped: { clothes: null, decor: null, hull: 'raft', position: 'front', version: 1 },
});
const islandInventory = (islandThemeId: string) => ({
  audio: [],
  islandThemes: [],
  buildingThemes: [],
  inventoryVersion: 1,
  appearance: { islandThemeId, buildingThemes: {}, version: 5 },
});

const serverState = (): State => ({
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
});

const retryHome = jest.fn();
const env = (state: State) =>
  createPreviewEnvironment({
    state,
    route: 'hall',
    go: jest.fn(),
    home: jest.fn(),
    dispatch: jest.fn() as any,
    islands: {},
    retryHome,
  });

const openDecor = async (screen: Awaited<ReturnType<typeof render>>) => {
  await act(async () => fireEvent.press(screen.getByTestId('hall-spot-decor')));
  await waitFor(() => expect(screen.getByTestId('hall-decor-row-default')).toBeTruthy());
};

beforeEach(() => jest.clearAllMocks());

test('책상에 「섬 꾸미기」 이름표가 있고, 누르면 기본 섬 + 내가 가진 테마 — 켜진 기본 섬은 「적용 중」', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(myInventory([pack.id]));
  (getIslandInventory as jest.Mock).mockResolvedValue(islandInventory('default'));
  const screen = await render(<Hall e={env(serverState())} />);

  expect(screen.getByText(t('islandThemes.ui.decor'))).toBeTruthy();
  await openDecor(screen);
  const base = within(screen.getByTestId('hall-decor-row-default'));
  expect(base.getByText(t('islandThemes.ui.defaultIsland'))).toBeTruthy();
  expect(base.getByText(t('islandThemes.ui.applied'))).toBeTruthy();
  const theme = within(screen.getByTestId(`hall-decor-row-${pack.id}`));
  expect(theme.getByText(t(pack.nameKey))).toBeTruthy();
  expect(theme.getByText(t('islandThemes.ui.apply'))).toBeTruthy();
});

test('안 가진 테마는 남이 켜 두었어도 목록에 없다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(myInventory([]));
  (getIslandInventory as jest.Mock).mockResolvedValue(islandInventory(pack.id));
  const screen = await render(<Hall e={env(serverState())} />);

  await openDecor(screen);
  expect(screen.queryByTestId(`hall-decor-row-${pack.id}`)).toBeNull();
  // 기본 섬은 지금 켜진 게 아니라 [적용] 이 있다
  expect(screen.getByTestId('hall-decor-apply-default')).toBeTruthy();
});

test('[적용] — 외양을 새로 읽은 version 으로 PATCH 하고 그 줄이 「적용 중」이 된다(claim 없음)', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(myInventory([pack.id]));
  (getIslandInventory as jest.Mock).mockResolvedValue(islandInventory('default'));
  (patchIslandAppearance as jest.Mock).mockResolvedValue({
    islandThemeId: pack.id,
    buildingThemes: {},
    version: 6,
    islandThemeAppliedBy: 'me',
  });
  const screen = await render(<Hall e={env(serverState())} />);

  await openDecor(screen);
  await act(async () => fireEvent.press(screen.getByTestId(`hall-decor-apply-${pack.id}`)));

  await waitFor(() =>
    expect(
      within(screen.getByTestId(`hall-decor-row-${pack.id}`)).getByText(
        t('islandThemes.ui.applied'),
      ),
    ).toBeTruthy(),
  );
  const patch = patchIslandAppearance as jest.Mock;
  expect(patch).toHaveBeenCalledTimes(1);
  expect(patch.mock.calls[0][0]).toBe(ISLAND);
  expect(patch.mock.calls[0][1]).toEqual({ islandThemeId: pack.id, expectedVersion: 5 });
  expect(claimIslandTheme).not.toHaveBeenCalled();
  expect(screen.getByTestId('hall-decor-apply-default')).toBeTruthy();
  // 홈 지도는 홈 스냅샷으로 그린다 — 켠 뒤 스냅샷을 다시 읽어 홈으로 돌아가면 새 테마가 보이게 한다
  expect(retryHome).toHaveBeenCalledTimes(1);
});

test('[적용] 실패면 홈 스냅샷을 다시 읽지 않는다', async () => {
  (getMyInventory as jest.Mock).mockResolvedValue(myInventory([pack.id]));
  (getIslandInventory as jest.Mock).mockResolvedValue(islandInventory('default'));
  (patchIslandAppearance as jest.Mock).mockRejectedValue(new Error('network'));
  const screen = await render(<Hall e={env(serverState())} />);

  await openDecor(screen);
  await act(async () => fireEvent.press(screen.getByTestId(`hall-decor-apply-${pack.id}`)));
  await waitFor(() => expect(patchIslandAppearance).toHaveBeenCalledTimes(1));
  expect(retryHome).not.toHaveBeenCalled();
  expect(screen.getByTestId(`hall-decor-apply-${pack.id}`)).toBeTruthy();
});
