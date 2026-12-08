import { t } from '@/i18n';
import React, { useContext, useEffect, useRef } from 'react';
import { Animated, StyleSheet, View, type ImageSourcePropType, type ViewStyle } from 'react-native';
import { MotionContext } from '@/design-system/primitives';
import { frameSteps, playMotion } from '../catMotion';
import { MotionFrameImage, VillageThemeTint, type MotionStep } from './VillageThemeTint';

export type ObservatoryRankState = 'normal' | 'rank-updated' | 'rank-changed';
export type ObservatoryDayNight = 'day' | 'night';

const frames: readonly ImageSourcePropType[] = [
  require('@/assets/village-world/motion/observatory/frame-0.png'),
  require('@/assets/village-world/motion/observatory/frame-1.png'),
  require('@/assets/village-world/motion/observatory/frame-2.png'),
  require('@/assets/village-world/motion/observatory/frame-3.png'),
];
// 밤 프레임은 낮 frame-0~3 과 크기·발밑 기준점이 같다(night-frame-0 은 정본 밤 레이어 crop).
const nightFrames: readonly ImageSourcePropType[] = [
  require('@/assets/village-world/motion/observatory/night-frame-0.png'),
  require('@/assets/village-world/motion/observatory/night-frame-1.png'),
  require('@/assets/village-world/motion/observatory/night-frame-2.png'),
  require('@/assets/village-world/motion/observatory/night-frame-3.png'),
];
const sequence = [0, 1, 2, 3] as const;
const frameDuration = 220;
// 한 번 열고 닫힌 기본 프레임(0번)으로 돌아와 머문다.
const arrivalSteps: readonly MotionStep[] = [
  ...frameSteps(sequence, frameDuration),
  [0, frameDuration],
];

/** 전망대 진입 시 4프레임 모션을 한 번 재생하고 닫힌 기본 프레임으로 돌아간다. */
export function VillageObservatoryMotion({
  rankState = 'normal',
  dayNight = 'day',
  generation = 0,
  showFrames = true,
  themed = false,
  frameSources,
  children,
  reduceMotion = false,
  night = false,
  style,
  testID = 'village-observatory-motion',
}: {
  rankState?: ObservatoryRankState;
  dayNight?: ObservatoryDayNight;
  generation?: number;
  showFrames?: boolean;
  /** 건물 테마가 적용되면 현재 프레임 위에 테마 착색을 덧입힌다. */
  themed?: boolean;
  /** 섬 테마 겨울판처럼 다른 그림으로 같은 움직임을 돌릴 때(같은 캔버스·같은 프레임 수). 없으면 기본 그림. */
  children?: React.ReactNode;
  frameSources?: { day: readonly ImageSourcePropType[]; night: readonly ImageSourcePropType[] };
  reduceMotion?: boolean;
  /** 밤 마을이면 같은 모션을 밤 프레임으로 재생한다. */
  night?: boolean;
  style?: ViewStyle;
  testID?: string;
}) {
  const motionDisabled = useContext(MotionContext) || reduceMotion;
  const elapsed = useRef(new Animated.Value(0)).current;
  const rankLabel =
    rankState === 'rank-updated'
      ? t('ui.village.rankingUpdated')
      : rankState === 'rank-changed'
        ? t('ui.village.rankingChanged')
        : undefined;

  useEffect(() => {
    if (motionDisabled || generation === 0) {
      elapsed.setValue(0);
      return;
    }
    const animation = playMotion(elapsed, sequence.length * frameDuration, false);
    return () => animation.stop();
  }, [dayNight, elapsed, generation, motionDisabled]);

  return (
    <View
      testID={testID}
      // 장식 레이어다. 상태 안내는 실제 건물 버튼 라벨 하나에만 둔다.
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      aria-hidden
      accessibilityLabel={t('ui.village.observatory', {
        v0: dayNight === 'day' ? t('ui.village.day') : t('ui.village.night'),
        v1: rankLabel ? `, ${rankLabel}` : '',
      })}
      style={[styles.root, style]}
    >
      {showFrames &&
        (night ? (frameSources?.night ?? nightFrames) : (frameSources?.day ?? frames)).map(
          (source, index) => (
            <MotionFrameImage
              key={index}
              elapsed={elapsed}
              steps={arrivalSteps}
              index={index}
              testID={`village-observatory-frame-${index}`}
              source={source}
              style={styles.frame}
            />
          ),
        )}
      {showFrames && children}
      {showFrames && themed && (
        <VillageThemeTint
          sources={night ? (frameSources?.night ?? nightFrames) : (frameSources?.day ?? frames)}
          elapsed={elapsed}
          steps={arrivalSteps}
          testID="village-observatory-theme-tint"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { width: '100%', height: '100%', position: 'relative' },
  frame: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' },
});
