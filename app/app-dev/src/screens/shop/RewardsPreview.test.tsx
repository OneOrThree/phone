import { previewItems } from './previewItems';
import { act, fireEvent, render } from '@testing-library/react-native';
import RewardsPreview from './RewardsPreview';
import { t } from '@/i18n';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

test('웹 표본에서 출석·광고·결제 완료와 초기화를 확인한다', async () => {
  const view = await render(<RewardsPreview />);
  await fireEvent.press(view.getByLabelText(t('common.close')));
  await fireEvent.press(view.getByLabelText(t('attendance.available')));
  await fireEvent.press(view.getByText(t('rewards.claim', { count: 30 })));
  await fireEvent.press(view.getByText(t('common.ok')));
  await fireEvent.press(view.getByText('상점 열기'));
  expect(view.getByText(/1,?230마리/)).toBeTruthy();
  await fireEvent.press(view.getByLabelText(t('rewards.ad', { count: 30 })));
  await fireEvent.press(await view.findByText('물고기 30마리 받기', {}, { timeout: 4500 }));
  expect(view.getByText(/1,?260마리/)).toBeTruthy();
  await fireEvent.press(view.getByText('곰돌이 인형'));
  await fireEvent.press(view.getByText('2,900원 구매'));
  await fireEvent.press(view.getByText('2,900원 구매 확정'));
  expect(view.getByText('구매 완료')).toBeTruthy();
  await fireEvent.press(view.getByText('상점으로 돌아가기'));
  expect(view.getByText(t('ui.shop.owned'))).toBeTruthy();
  expect(view.getByText(/1,?260마리/)).toBeTruthy();
  await fireEvent.press(view.getByText('초기화'));
  expect(view.getByText(t('rewards.claim', { count: 30 }))).toBeTruthy();
}, 10000);

test('상점으로 바로 들어가 광고와 결제를 취소해도 보유 상태가 유지된다', async () => {
  const view = await render(<RewardsPreview start="shop" />);
  expect(view.getByText(t('ui.shop.dogShop'))).toBeTruthy();
  await fireEvent.press(view.getByLabelText(t('rewards.ad', { count: 30 })));
  await fireEvent.press(view.getByText(t('common.cancel')));
  expect(view.getByText(/1,?200마리/)).toBeTruthy();
  await fireEvent.press(view.getByText('곰돌이 인형'));
  await fireEvent.press(view.getByText('2,900원 구매'));
  await fireEvent.press(view.getByText(t('common.cancel')));
  expect(view.getByText('2,900원 구매')).toBeTruthy();
  expect(view.queryByText('구매 완료')).toBeNull();
});

test.each([
  ['오리 인형', '1,500원'],
  ['버터 방울 목걸이', '900원'],
  ['버터 리본', '900원'],
])('%s 선택 시 결제창과 구매 내역에 상품과 가격이 일치한다', async (name, price) => {
  const view = await render(<RewardsPreview start="shop" />);
  if (name.startsWith('버터')) await fireEvent.press(view.getByText('목'));
  await fireEvent.press(view.getByText(name));
  await fireEvent.press(view.getByText(price + ' 구매'));
  expect(view.getByText(name + ' · 내 꾸미기')).toBeTruthy();
  await fireEvent.press(view.getByText(price + ' 구매 확정'));
  await fireEvent.press(view.getByText('구매 내역 보기'));
  expect(view.getByText(price)).toBeTruthy();
  await fireEvent.press(view.getByText(name));
  expect(view.queryByText(price + ' 구매')).toBeNull();
  await fireEvent.press(view.getByText('구매 내역으로 돌아가기'));
  expect(view.getByText(t('ui.shop.purchaseHistory'))).toBeTruthy();
  expect(view.getByText(name)).toBeTruthy();
});

test('상품 광고는 섬 광고와 대기 시간을 공유하고 구매는 별도로 확정한다', async () => {
  const view = await render(<RewardsPreview start="shop" />);
  await fireEvent.press(view.getByText('곰돌이 인형'));
  await fireEvent.press(view.getByText('광고 +30마리 (0/5)'));
  expect(view.getByText('3초 후 보상 받기')).toBeDisabled();
  await fireEvent.press(view.getByText(t('common.cancel')));
  await fireEvent.press(view.getByText('광고 +30마리 (0/5)'));
  await fireEvent.press(await view.findByText('물고기 30마리 받기', {}, { timeout: 4500 }));
  expect(view.getByText(/1,230마리/)).toBeTruthy();
  expect(view.getByText(t('rewards.cooldown', { count: 5 }))).toBeDisabled();
  await fireEvent.press(view.getByLabelText(t('common.back')));
  expect(view.getByLabelText(t('rewards.cooldown', { count: 5 }))).toBeDisabled();
  await fireEvent.press(view.getByText('동글 빵'));
  expect(view.getByText(t('rewards.cooldown', { count: 5 }))).toBeDisabled();
  await fireEvent.press(view.getByText('물고기 90마리로 구매'));
  await fireEvent.press(view.getByText('구매하기'));
  expect(view.getByText('남은 섬 물고기 1,140마리')).toBeTruthy();
}, 10000);

test('섬 꾸미기는 물고기로 구매하고 섬 공동 구매에 기록한다', async () => {
  const view = await render(<RewardsPreview start="shop" />);
  await fireEvent.press(view.getByText('건물'));
  await fireEvent.press(view.getByText('마을회관 딸기 테마'));
  await fireEvent.press(view.getByText('450마리로 구매'));
  await fireEvent.press(view.getByText(t('common.ok')));
  await fireEvent.press(view.getByLabelText(t('common.back')));
  expect(view.getByText(/750마리/)).toBeTruthy();
  await fireEvent.press(view.getByText(t('ui.shop.purchaseHistory')));
  expect(view.getByText('마을회관 딸기 테마')).toBeTruthy();
});

test('상점은 섬 물고기 잔액과 상품별 광고 및 결제 선택지를 구분한다', async () => {
  const view = await render(<RewardsPreview start="shop" />);
  expect(view.getByText(/1,?200마리/)).toBeTruthy();
  expect(view.getByLabelText(t('rewards.ad', { count: 30 }))).toBeTruthy();
  await fireEvent.press(view.getByText('목'));
  await fireEvent.press(view.getByLabelText(/버터 리본, 90마리.*900원/s));
  expect(view.getByText('광고 +30마리 (0/5)')).toBeTruthy();
  expect(view.getByText('900원 구매')).toBeTruthy();
});

test.each([
  ['곰돌이 인형', 450, '750'],
  ['버터 리본', 90, '1,110'],
] as const)(
  '%s 물고기 구매를 취소하면 잔액이 유지되고 확정하면 한 번만 차감한다',
  async (name, price, left) => {
    const view = await render(<RewardsPreview start="shop" />);
    if (price === 90) await fireEvent.press(view.getByText('목'));
    await fireEvent.press(view.getByText(name));
    await fireEvent.press(view.getByText('물고기 ' + price + '마리로 구매'));
    await fireEvent.press(view.getByText(t('common.cancel')));
    await fireEvent.press(view.getByText('물고기 ' + price + '마리로 구매'));
    await fireEvent.press(view.getByText('구매하기'));
    expect(view.getByText('남은 섬 물고기 ' + left + '마리')).toBeTruthy();
    await fireEvent.press(view.getByText('구매 내역 보기'));
    expect(view.getByText(price + '마리')).toBeTruthy();
    await fireEvent.press(view.getByText(name));
    expect(view.queryByText('물고기 ' + price + '마리로 구매')).toBeNull();
    expect(view.queryByText('광고 +30마리 (0/5)')).toBeNull();
  },
);

test('섬 물고기가 부족하면 광고와 카드 결제만 선택할 수 있다', async () => {
  const view = await render(<RewardsPreview start="shop" />);
  await fireEvent.press(view.getByText('건물'));
  for (const building of ['마을회관', '게시판']) {
    await fireEvent.press(view.getByText(building + ' 딸기 테마'));
    await fireEvent.press(view.getByText('450마리로 구매'));
    await fireEvent.press(view.getByText(t('common.ok')));
    await fireEvent.press(view.getByLabelText(t('common.back')));
  }
  await fireEvent.press(view.getByText('머리'));
  await fireEvent.press(view.getByText('곰돌이 인형'));
  expect(view.getByText('물고기 450마리로 구매')).toBeDisabled();
  expect(view.getByText('광고 +30마리 (0/5)')).toBeEnabled();
  expect(view.getByText('2,900원 구매')).toBeEnabled();
});

test('개인 상품은 등급별 가격표를 적용한다', () => {
  expect(previewItems).toHaveLength(20);
  expect(new Set(previewItems.map((i) => [i.price, i.amount].join('/')))).toEqual(
    new Set(['90/900', '180/1500', '450/2900', '900/4900']),
  );
});

async function watchBothWinterAds(view: Awaited<ReturnType<typeof render>>) {
  for (const label of [t('islandThemes.ui.winterAds'), t('islandThemes.ui.winterLast')]) {
    await fireEvent.press(view.getByText(label));
    for (let i = 0; i < 3; i++)
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });
    await fireEvent.press(view.getByText('물고기 30마리 받기'));
    if (label === t('islandThemes.ui.winterAds')) {
      expect(view.queryByText(t('islandThemes.ui.complete'))).toBeNull();
      expect(
        view.getByText(t('islandThemes.ui.winterBonus', { watched: 1, count: 30 })),
      ).toBeTruthy();
      expect(view.getByText(t('rewards.cooldown', { count: 5 }))).toBeDisabled();
      await act(async () => {
        jest.advanceTimersByTime(300000);
      });
    }
  }
}

test('한국 시간 1월 20일에는 루돌프 장터에서 광고를 완료한 뒤 크리스마스 섬을 적용한다', async () => {
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2027-01-20T23:53:00+09:00'));
    const view = await render(<RewardsPreview start="christmas" />);
    expect(view.getByText(/1\/20까지 획득/)).toBeTruthy();
    await fireEvent.press(view.getByTestId('merchant-take'));
    await fireEvent.press(view.getByText('취소'));
    await fireEvent.press(view.getByText(t('islandThemes.ui.buy')));
    expect(view.queryByText(/7,900원/)).toBeNull();
    await watchBothWinterAds(view);
    expect(view.getByText(t('islandThemes.ui.complete'))).toBeTruthy();
    await fireEvent.press(view.getByText('나중에 적용'));
    expect(view.queryByText('낮으로')).toBeNull();
    await fireEvent.press(view.getByText('상점 열기'));
    const apply = async (id: string) => {
      await fireEvent.press(view.getByTestId('theme-card-' + id));
      await fireEvent.press(view.getByTestId('merchant-take'));
    };
    await apply('christmas');
    expect(view.getByText('낮으로')).toBeTruthy();
    await fireEvent.press(view.getByText('상점 열기'));
    expect(view.getByText(/1,?260마리/)).toBeTruthy();
    expect(view.getByLabelText(/크리스마스 섬, 개인 보유, 적용 중/)).toBeTruthy();
    jest.setSystemTime(new Date('2027-01-21T00:00:00+09:00'));
    await view.rerender(<RewardsPreview start="christmas" />);
    await apply('default');
    await fireEvent.press(view.getByText('상점 열기'));
    expect(view.getByLabelText(/소다 섬, 무료 · 기본 제공, 적용 중/)).toBeTruthy();
    expect(view.getByText(/1,?260마리/)).toBeTruthy();
    expect(view.queryByTestId('theme-card-soda-theme')).toBeNull();
    await apply('christmas');
    expect(view.getByText('낮으로')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

test('크리스마스 광고 시청 후 지금 적용하기를 선택하면 섬이 바뀐다', async () => {
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2027-01-15T12:00:00+09:00'));
    const view = await render(<RewardsPreview start="christmas" />);
    await fireEvent.press(view.getByText(t('islandThemes.ui.buy')));
    expect(view.queryByText(/7,900원/)).toBeNull();
    await watchBothWinterAds(view);
    expect(view.queryByText('낮으로')).toBeNull();
    await fireEvent.press(view.getByText('지금 적용하기'));
    expect(view.getByText('낮으로')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

test('섬 테마는 건물과 분리되고 상세 화면을 닫아도 카드 위치가 유지된다', async () => {
  jest.useFakeTimers();
  try {
    jest.setSystemTime(new Date('2027-01-10T00:00:00+09:00'));
    const view = await render(<RewardsPreview start="shop" />);
    await fireEvent.press(view.getByText('건물'));
    expect(view.queryByTestId('theme-card-soda-theme')).toBeNull();
    await fireEvent.press(view.getByText('섬 테마'));
    const ids = () => view.getAllByTestId(/^theme-card-/).map((el) => el.props.testID);
    expect(ids()).toEqual(['theme-card-default', 'theme-card-christmas']);
    await fireEvent.press(view.getByTestId('theme-card-christmas'));
    await fireEvent.press(view.getByText(t('islandThemes.ui.buy')));
    expect(view.queryByText(/7,900원/)).toBeNull();
    await watchBothWinterAds(view);
    await fireEvent.press(view.getByText('나중에 적용'));
    await fireEvent.press(view.getByText('상점 열기'));
    expect(ids()).toEqual(['theme-card-default', 'theme-card-christmas']);
    expect(view.getByLabelText(/크리스마스 섬, 개인 보유, 보유 중/)).toBeTruthy();
    await fireEvent.press(view.getByLabelText('크리스마스 랜턴 장식 보기'));
    await fireEvent.press(view.getByText(t('rewards.fishConfirm', { count: 90 })));
    expect(view.getByText(/1,?170마리/)).toBeTruthy();
    expect(view.queryByLabelText('크리스마스 랜턴 장식 보기')).toBeNull();
    await fireEvent.press(view.getByTestId('theme-card-christmas'));
    expect(view.queryByText(t('islandThemes.ui.buy'))).toBeNull();
    expect(view.getByText(t('islandThemes.ui.apply'))).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

test('출석 2배를 받으면 상점 광고도 5분 동안 대기한다', async () => {
  const view = await render(<RewardsPreview />);
  await fireEvent.press(view.getByText(t('rewards.claim', { count: 30 })));
  await fireEvent.press(view.getByText(t('rewards.double', { count: 30 }) + ' (0/5)'));
  await fireEvent.press(await view.findByText('물고기 30마리 받기', {}, { timeout: 4500 }));
  expect(view.getByText(t('rewards.total', { base: 30, bonus: 30, count: 60 }))).toBeTruthy();
  await fireEvent.press(view.getByText(t('common.ok')));
  await fireEvent.press(view.getByText('상점 열기'));
  expect(view.getByText(/1,?260마리/)).toBeTruthy();
  expect(view.getByText(t('rewards.cooldown', { count: 5 }))).toBeDisabled();
}, 10000);
