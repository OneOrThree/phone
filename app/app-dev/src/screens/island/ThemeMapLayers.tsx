// 홈 섬 테마의 지도 위 RN 층 — 소품(발밑 y 로 고양이와 앞뒤를 맞춘다)과, 걷는 것의 zIndex 를 띠가 바뀔 때만 고치는 래퍼.
// 소품은 터치를 가로채지 않고(pointerEvents none) 스크린리더에도 읽히지 않는 장식이다.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, View } from 'react-native';
import type { IslandThemePack, BulbPatchArt } from '@/assets/ota/themes';
import { THEME_FILL, type DepthTrack, type DepthZ } from './themeMap';
import { TREE_LIGHT, TwinkleLights } from './ThemeMapEffects';

/** 시설·트리가 이미 차지하는 층 안에서 전구 부분만 합성한다. */
export function BulbPatch({
  patch,
  phase,
  scale,
}: {
  patch: BulbPatchArt;
  phase: Animated.Value;
  scale: number;
}) {
  return (
    <Animated.Image
      testID="theme-bulb-patch"
      accessible={false}
      source={patch.image}
      resizeMode="stretch"
      fadeDuration={0}
      style={{
        position: 'absolute',
        left: patch.x * scale,
        top: patch.y * scale,
        width: patch.w * scale,
        height: patch.h * scale,
        opacity: phase,
      }}
    />
  );
}

/** 배치표의 소품을 그린다. 부모는 고양이와 같은 월드 컨테이너(지도 원점·배율)여야 zIndex 로 앞뒤가 섞인다. */
export function ThemeProps({
  pack,
  scale: s,
  night,
  depthZ,
  running,
  twinkle,
  bulbPhase,
  opacity,
}: {
  pack: IslandThemePack;
  scale: number;
  night: boolean;
  depthZ: DepthZ;
  /** 바닥 전환 동안만 — 소품이 그 단계에 맞춰 나타나거나 사라지는 네이티브 드라이버 opacity. 평소엔 없다. */
  opacity?: Animated.Value;
  /** 반짝임 루프를 돌릴지(앱이 앞·지도가 보임·모션 줄이기 아님). 멈추면 고정 박자로 서 있다. */
  running: boolean;
  /** 기기 단계가 반짝임을 허락하는지. */
  twinkle: boolean;
  bulbPhase: Animated.Value | null;
}) {
  const baked = pack.baked;
  return pack.home.layout.props.map((p, i) => {
    const art = pack.props[p.kind];
    if (!art) return null;
    // 밤 빛은 미리 구운 알파 빛(검정 바탕 → 알파)을 소품 상자에 그대로 얹는다 — 고양이가 앞에 서면 같이 가려진다.
    const patch = pack.lights?.[night ? 'night' : 'day']?.props[p.kind];
    const glow = !patch && night && p.glow && art.glow ? baked?.propGlow[p.kind] : undefined;
    const Box = opacity ? Animated.View : View;
    return (
      <Box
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
          ...(opacity && { opacity }),
        }}
      >
        <Image
          testID="theme-art"
          source={night ? art.night : art.day}
          resizeMode="stretch"
          style={THEME_FILL}
        />
        {glow !== undefined && art.glow && (
          <Image
            testID="theme-glow"
            source={glow}
            resizeMode="stretch"
            style={[
              THEME_FILL,
              {
                // 전구가 반짝이는 소품(트리)의 빛은 TREE_LIGHT 한 곳에서 세기를 줄인다.
                opacity:
                  baked?.twinkle?.kind === p.kind
                    ? art.glow.opacity * TREE_LIGHT.baseGlowScale
                    : art.glow.opacity,
              },
            ]}
          />
        )}
        {patch && bulbPhase && <BulbPatch patch={patch} phase={bulbPhase} scale={s} />}
        {!patch && twinkle && baked?.twinkle && baked.twinkle.kind === p.kind && (
          <TwinkleLights twinkle={baked.twinkle} night={night} running={running} />
        )}
      </Box>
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
