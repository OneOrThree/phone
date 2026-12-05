// 섬 테마 바닥 전환 덮개 — 지형 캔버스 바로 위(건물·소품·고양이 아래)에 섬 그림을 겹쳐 단계별로 바꾼다(계획: themeMap
// planThemeTransition). 움직임은 전부 네이티브 드라이버 opacity 이고 JS 는 단계마다 한 번만 깬다. 전환이 끝나면 부모가 뗀다.
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing } from 'react-native';
import { THEME_FILL, type ThemeTransitionPlan } from './themeMap';

/** 덮개 그림이 다 디코드되기를 기다리는 최대 시간 — 넘으면 그냥 시작한다(그림은 로컬 번들이라 보통 바로 뜬다). */
export const TRANSITION_PRELOAD_MS = 600;
/** 새 지형 아틀라스가 뜨기를 기다리는 최대 시간 — 넘으면 그냥 걷어 낸다(빈 바다가 잠깐 보일 수 있다). */
export const TRANSITION_READY_FALLBACK_MS = 1500;

export function ThemeTransitionCover({
  plan,
  left,
  top,
  width,
  height,
  targetReady,
  propsOpacity,
  onCovered,
  onFinal,
  onDone,
}: {
  plan: ThemeTransitionPlan;
  /** 지도 원점(화면 pt)과 섬 그림 크기(1536×1024 × 배율). 전환 동안 지도는 움직이지 않는다. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** 새 지형 아틀라스가 디코드돼 그려졌는지(onCovered 뒤). */
  targetReady: boolean;
  /** 테마 소품의 opacity — 테마로 갈 땐 마지막 단계 동안 0→1, 기본 섬으로 갈 땐 첫 단계 동안 1→0. */
  propsOpacity: Animated.Value;
  /** 첫 그림이 다 덮었다 — 지형 아틀라스를 바꿀 때(계획이 그러면 건물·소품도). */
  onCovered: () => void;
  /** 마지막 단계 시작 — 건물·소품을 새 테마로 바꿀 때(objectsAt 'final'). */
  onFinal: () => void;
  onDone: () => void;
}) {
  const frames = plan.frames;
  const values = useRef(
    frames.map((_, i) => new Animated.Value(plan.startOpaque && i === 0 ? 1 : 0)),
  ).current;
  const cover = useRef(new Animated.Value(1)).current;
  const calls = useRef({ onCovered, onFinal, onDone });
  calls.current = { onCovered, onFinal, onDone };
  const ready = useRef(targetReady);
  ready.current = targetReady;
  const waiting = useRef<(() => void) | null>(null);
  const [loaded, setLoaded] = useState(0);
  const started = useRef(false);
  const live = useRef({
    anims: [] as Animated.CompositeAnimation[],
    timers: [] as ReturnType<typeof setTimeout>[],
  });

  // 새 아틀라스가 뜨면 기다리던 마지막 단계를 잇는다.
  useEffect(() => {
    if (!targetReady || !waiting.current) return;
    const go = waiting.current;
    waiting.current = null;
    go();
  }, [targetReady]);

  useEffect(() => {
    const own = live.current;
    return () => {
      own.anims.forEach((a) => a.stop());
      own.timers.forEach((t) => clearTimeout(t));
    };
  }, []);

  useEffect(() => {
    if (started.current) return;
    const start = () => {
      if (started.current) return;
      started.current = true;
      const fade = (v: Animated.Value, toValue: number, next?: () => void) => {
        const a = Animated.timing(v, {
          toValue,
          duration: plan.stepMs,
          easing: Easing.linear,
          useNativeDriver: true,
        });
        live.current.anims.push(a);
        a.start(({ finished }) => finished && next?.());
      };
      const afterTarget = (go: () => void) => {
        if (ready.current) return go();
        waiting.current = go;
        live.current.timers.push(
          setTimeout(() => {
            const pending = waiting.current;
            waiting.current = null;
            pending?.();
          }, TRANSITION_READY_FALLBACK_MS),
        );
      };
      const finish = () => {
        if (plan.endMatchesTarget) return afterTarget(() => calls.current.onDone());
        if (plan.propsFade === 'in') propsOpacity.setValue(0);
        calls.current.onFinal();
        afterTarget(() => {
          if (plan.propsFade === 'in') fade(propsOpacity, 1);
          fade(cover, 0, () => calls.current.onDone());
        });
      };
      const step = (k: number) => {
        if (k >= frames.length) return finish();
        fade(values[k], 1, () => {
          if (k === 0) calls.current.onCovered();
          step(k + 1);
        });
      };
      // 기본 섬으로 갈 때는 첫 단계 동안 테마 소품이 사라진다.
      if (plan.propsFade === 'out') fade(propsOpacity, 0);
      if (plan.startOpaque) {
        calls.current.onCovered();
        step(1);
      } else step(0);
    };
    if (loaded >= frames.length) return start();
    const t = setTimeout(start, TRANSITION_PRELOAD_MS);
    live.current.timers.push(t);
    return () => clearTimeout(t);
  }, [loaded, frames, plan, values, cover, propsOpacity]);

  return (
    <Animated.View
      testID="theme-transition"
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left, top, width, height, opacity: cover }}
    >
      {frames.map((source, i) => (
        <Animated.Image
          key={i}
          testID={`theme-transition-frame-${i}`}
          source={source}
          resizeMode="stretch"
          onLoad={() => setLoaded((n) => n + 1)}
          style={[THEME_FILL, { opacity: values[i] }]}
        />
      ))}
    </Animated.View>
  );
}
