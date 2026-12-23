/** 집중섬 테마 — 테마 없음 = 기존 땅, 팩에 집중섬이 있으면 땅·소품 교체. 소품은 터치를 가로채지 않는다. */
import React from 'react';
import { render } from '@testing-library/react-native';
import { getIslandThemePack } from '@/assets/ota/themes';

jest.mock('@/utils/layout', () => ({
  useAppLayout: () => ({
    width: 402,
    height: 874,
    fontScale: 1,
    compact: false,
    landscape: false,
    tablet: false,
    contentWidth: 402,
    gutter: 20,
    modalWidth: 340,
    insets: { top: 52, bottom: 32, left: 0, right: 0 },
  }),
}));

const { FishingIsland } = require('./FishingIsland') as typeof import('./FishingIsland');
const baseGround = require('@/assets/backgrounds/island/ocean/focus-day.png');
const pack = getIslandThemePack('christmas')!;

const draw = (themeId?: string | null) =>
  render(
    <FishingIsland focus={{ x: 50, y: 50 }} spots={[]} onRaft={jest.fn()} themeId={themeId}>
      {() => null}
    </FishingIsland>,
  );
const grounds = (screen: Awaited<ReturnType<typeof draw>>) => [
  screen.getByTestId('fishing-ground').props.source,
];

test.each([[undefined], [null], ['default'], ['no-such-theme']])(
  '테마 %s 면 기존 땅 그림이고 소품이 없다',
  async (themeId) => {
    const screen = await draw(themeId);
    expect(grounds(screen)).toContain(baseGround);
    expect(grounds(screen)).not.toContain(pack.focus!.ground);
    expect(screen.queryAllByTestId(/^fishing-theme-prop-/)).toHaveLength(0);
  },
);

test('집중섬이 있는 테마면 땅이 바뀌고 배치표 소품이 그려진다', async () => {
  const screen = await draw(pack.id);
  expect(grounds(screen)).toContain(pack.focus!.ground);
  expect(grounds(screen)).not.toContain(baseGround);
  const props = screen.getAllByTestId(/^fishing-theme-prop-/);
  expect(props).toHaveLength(pack.focus!.layout.props.length);
  for (const node of props) expect(node.props.pointerEvents).toBe('none');
});
