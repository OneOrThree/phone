// 홈 섬 테마의 지도 위 RN 층 — 소품(발밑 y 로 고양이와 앞뒤를 맞춘다)과, 걷는 것의 zIndex 를 띠가 바뀔 때만 고치는 래퍼.
// 소품은 터치를 가로채지 않고(pointerEvents none) 스크린리더에도 읽히지 않는 장식이다.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, View } from 'react-native';
import type { IslandThemePack } from '@/assets/ota/themes';
import type { DepthTrack, DepthZ } from './themeMap';

/** 배치표의 소품을 그린다. 부모는 고양이와 같은 월드 컨테이너(지도 원점·배율)여야 zIndex 로 앞뒤가 섞인다. */
export function ThemeProps({
  pack,
  scale: s,
  night,
  depthZ,
}: {
  pack: IslandThemePack;
  scale: number;
  night: boolean;
  depthZ: DepthZ;
}) {
  return pack.home.layout.props.map((p, i) => {
    const art = pack.props[p.kind];
    if (!art) return null;
    return (
      <View
        key={`${p.kind}-${i}`}
        testID={`theme-prop-${p.kind}`}
        pointerEvents="none"
        accessible={false}
        importantForAccessibility="no-hide-descendants"
        style={{
          position: 'absolute',
          left: (p.x - p.w / 2) * s,
          top: (p.y - p.h) * s,
          width: p.w * s,
          height: p.h * s,
          zIndex: depthZ.prop(p.y),
        }}
      >
        <Image
          testID="theme-prop-art"
          source={night ? art.night : art.day}
          resizeMode="stretch"
          style={StyleSheet.absoluteFill}
        />
      </View>
    );
  });
}

/**
 * 걷는 고양이의 바깥 뷰 — zIndex 만 자기 state 로 쥔다. 발밑 y 는 track 으로 받아 띠(depthZ)가 바뀔 때만 이 뷰가 다시
 * 그려진다(지도 전체 리렌더 없음, GROMO-2371). depthZ 가 없으면(테마 소품 없음) fallbackZ 그대로다.
 */
export function YSortedAnimatedView({
  depthZ,
  track,
  fallbackZ,
  style,
  children,
  ...rest
}: React.ComponentProps<typeof Animated.View> & {
  depthZ: DepthZ | null;
  track: DepthTrack;
  fallbackZ: number;
}) {
  const [z, setZ] = useState(() => (depthZ ? depthZ.actor(track.get()) : fallbackZ));
  const last = useRef(z);
  useEffect(() => {
    if (!depthZ) return;
    const apply = (y: number) => {
      const next = depthZ.actor(y);
      if (next === last.current) return;
      last.current = next;
      setZ(next);
    };
    apply(track.get());
    return track.subscribe(apply);
  }, [depthZ, track]);
  return (
    <Animated.View {...rest} style={[style, { zIndex: depthZ ? z : fallbackZ }]}>
      {children}
    </Animated.View>
  );
}
