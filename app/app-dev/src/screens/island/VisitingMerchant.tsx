// 시즌 방문 상인(테마 팩 merchant) — 홈 섬 걷는 칸을 천천히 돌아다니고, 누르면 부모 콜백을 부른다.
// 위치는 기기마다 따로다(서버 동기화 없음). 몸은 RN 뷰라 고양이·소품과 발밑 y 로 앞뒤가 맞고, 걷기·걸음 프레임은
// 네이티브 드라이버로 돌아 프레임마다 JS 가 깨지 않는다(JS 는 걷는 칸 하나에 한 번). 밤 뿔 전구 빛은 미리 구운 알파 빛을
// 같은 프레임 계단으로 얹고 opacity 하나만 네이티브 루프로 반짝인다.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';
import type { ThemeMerchant, ThemeWalkFrames } from '@/assets/ota/themes';
import { t } from '@/i18n';
import { Text } from '@/design-system/typography';
import { semanticTokens, primitiveTokens } from '@/design-system/tokens';
import { frameSteps, playMotion } from '@/components/catMotion';
import { MotionFrameImage } from '@/components/village-motion/VillageThemeTint';
import type { NavGrid } from '@/utils/nav-path';
import {
  DEPTH_BASE_Z,
  merchantPauseMs,
  pickMerchantPath,
  THEME_FILL,
  type DepthZ,
} from './themeMap';
import { useBeatOpacity } from './ThemeMapEffects';

type Point = { x: number; y: number };

/**
 * 누른 뒤 그 자리에 서서 말풍선을 쉬는 시간 — 부모가 talking 을 알려 주지 않을 때의 기본 동작이다.
 * talking 을 넘기면 true 인 동안 계속 서 있고, false 가 되면 MERCHANT_RESUME_MS 뒤 다시 걷는다.
 */
export const MERCHANT_TALK_MS = 8000;
/** 대화가 끝난 뒤 다시 걷기까지(시안 resumeRuds 0.8초). */
export const MERCHANT_RESUME_MS = 800;
/** 시안 makeWalker: 처음 0.6초 쉬고 걷기 시작. */
const FIRST_PAUSE_MS = 600;

/**
 * 상인 몸(VisitingMerchant)·말풍선(MerchantBubble)이 같이 보는 걷기 상태.
 * xy 는 네이티브 드라이버 값이라 JS 는 지금 구간(segment)으로 자리를 계산한다.
 */
export type MerchantRuntime = {
  xy: Animated.ValueXY;
  /** 멈춘 자리(걷는 중이면 지금 구간의 출발점). */
  at: Point;
  segment: { from: Point; to: Point; t0: number; ms: number } | null;
  /** 걷기 프레임 시계의 시작(ms). 서 있으면 null. */
  walkStartedAt: number | null;
  flip: boolean;
  /** 이 시각까지 말풍선을 쉬고 서 있는다(누름). */
  talkUntil: number;
  onTalk: Set<() => void>;
};

export function createMerchantRuntime(start: Point): MerchantRuntime {
  return {
    xy: new Animated.ValueXY(start),
    at: start,
    segment: null,
    walkStartedAt: null,
    flip: false,
    talkUntil: 0,
    onTalk: new Set(),
  };
}

/** now 의 발밑 자리·방향·걷기 프레임(서 있으면 'idle'). */
export function merchantPose(rt: MerchantRuntime, now: number, walkFps: number, frames: number) {
  const g = rt.segment;
  const k = g ? Math.min(1, Math.max(0, (now - g.t0) / Math.max(1, g.ms))) : 0;
  const x = g ? g.from.x + (g.to.x - g.from.x) * k : rt.at.x;
  const y = g ? g.from.y + (g.to.y - g.from.y) * k : rt.at.y;
  const frame =
    rt.walkStartedAt === null
      ? ('idle' as const)
      : Math.floor(((now - rt.walkStartedAt) / 1000) * walkFps) % frames;
  return { x, y, flip: rt.flip, frame };
}

export function VisitingMerchant({
  art,
  runtime: rt,
  nav,
  scale: s,
  night,
  reduceMotion,
  depthZ,
  onPress,
  glow = null,
  glowRunning = false,
  talking,
}: {
  art: ThemeMerchant;
  runtime: MerchantRuntime;
  nav: NavGrid;
  scale: number;
  night: boolean;
  reduceMotion: boolean;
  depthZ: DepthZ | null;
  onPress: () => void;
  /** 밤 뿔 전구 빛(미리 구운 알파 빛, 프레임별). 없으면 빛 없이 그린다. */
  glow?: ThemeWalkFrames | null;
  /** 뿔 전구 반짝임 루프를 돌릴지(앱이 앞·지도가 보임·모션 줄이기 아님). */
  glowRunning?: boolean;
  /**
   * 부모의 대화창·장터·미리보기가 열려 있는지. true 인 동안 그 자리에 서서 말풍선을 쉬고, false 가 되면 다시 걷는다.
   * undefined 면 누른 뒤 MERCHANT_TALK_MS 만 서 있는다.
   */
  talking?: boolean;
}) {
  const zOf = (footY: number) => (depthZ ? depthZ.actor(footY) : DEPTH_BASE_Z);
  const zRef = useRef(zOf);
  zRef.current = zOf;
  const [z, setZ] = useState(() => zOf(rt.at.y));
  const [moving, setMoving] = useState(false);
  const [flip, setFlip] = useState(rt.flip);
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;
  // 걷기 사슬을 누름에서 다시 잡을 수 있게 둔다.
  const schedule = useRef<(ms: number) => void>(() => {});
  useEffect(() => {
    setZ(zRef.current(rt.at.y));
  }, [depthZ, rt]);

  // 걷기 프레임: 6장을 walkFps 로 네이티브 드라이버가 돈다(고양이 스프라이트와 같은 방식).
  const walkElapsed = useRef(new Animated.Value(0)).current;
  const walkSteps = useMemo(
    () =>
      frameSteps(
        art.day.walk.map((_, i) => i),
        1000 / art.walkFps,
      ),
    [art],
  );
  useEffect(() => {
    if (!moving) {
      walkElapsed.setValue(0);
      return;
    }
    const animation = playMotion(walkElapsed, walkSteps.length * (1000 / art.walkFps), true);
    return () => animation.stop();
  }, [moving, walkElapsed, walkSteps, art.walkFps]);

  useEffect(() => {
    let alive = true,
      timer: ReturnType<typeof setTimeout> | undefined;
    const stand = () => {
      rt.segment = null;
      rt.walkStartedAt = null;
      setMoving(false);
    };
    const walk = (path: Point[], i: number) => {
      if (!alive) return;
      if (i >= path.length) {
        stand();
        schedule.current(merchantPauseMs(Math.random));
        return;
      }
      const from = rt.at,
        to = path[i];
      const ms = (Math.hypot(to.x - from.x, to.y - from.y) / art.speed) * 1000;
      if (Math.abs(to.x - from.x) > 0.5) {
        rt.flip = to.x < from.x;
        setFlip(rt.flip);
      }
      rt.segment = { from, to, t0: Date.now(), ms };
      if (rt.walkStartedAt === null) {
        rt.walkStartedAt = Date.now();
        setMoving(true);
      }
      // 구간 안에서 한 번이라도 앞이면 앞에 둔다 — 트리 앞을 지나는 동안 가려졌다 나타나지 않게.
      setZ(zRef.current(Math.max(from.y, to.y)));
      Animated.timing(rt.xy, {
        toValue: to,
        duration: ms,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished || !alive) return;
        rt.at = to;
        rt.segment = null;
        setZ(zRef.current(to.y));
        walk(path, i + 1);
      });
    };
    const go = () => {
      if (!alive || reduceMotion) return;
      const wait = rt.talkUntil - Date.now();
      // 대화 중(talking)이면 기다리지 않는다 — 대화가 끝나는 때 아래 talking 효과가 다시 잡는다.
      if (wait === Infinity) return;
      if (wait > 0) return schedule.current(wait);
      const path = pickMerchantPath(nav, rt.at, Math.random);
      if (!path) return schedule.current(merchantPauseMs(Math.random));
      walk(path, 1);
    };
    schedule.current = (ms) => {
      clearTimeout(timer);
      timer = setTimeout(go, ms);
    };
    // 모션 줄이기면 시안처럼 걷지 않고 서 있기만 한다.
    if (!reduceMotion) schedule.current(FIRST_PAUSE_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
      rt.xy.stopAnimation();
      // 멈춘 자리를 기억한다 — 다시 마운트돼도(낮·밤 전환 등) 순간이동하지 않는다.
      const p = merchantPose(rt, Date.now(), art.walkFps, art.day.walk.length);
      rt.at = { x: p.x, y: p.y };
      rt.xy.setValue(rt.at);
      stand();
    };
  }, [nav, reduceMotion, rt, art]);

  // 시안 openGuide: 누르면 그 자리에 서서 말풍선을 쉬고, 잠시 뒤 다시 걷는다.
  // 지금 자리(걷는 중이면 구간 중간)에 세우고 말풍선을 숨긴다. until 까지 다시 걷지 않는다(Infinity = talking 이 풀릴 때까지).
  const standStill = (until: number) => {
    const now = Date.now();
    const p = merchantPose(rt, now, art.walkFps, art.day.walk.length);
    rt.xy.stopAnimation();
    rt.at = { x: p.x, y: p.y };
    rt.xy.setValue(rt.at);
    rt.segment = null;
    rt.walkStartedAt = null;
    setMoving(false);
    setZ(zRef.current(rt.at.y));
    rt.talkUntil = until;
    rt.onTalk.forEach((listener) => listener());
    if (!reduceMotion && until !== Infinity) schedule.current(until - now);
  };
  const standRef = useRef(standStill);
  standRef.current = standStill;
  // 부모가 대화 흐름을 알려 주면 그 동안 계속 서 있고, 끝나면 잠시 뒤 다시 걷는다.
  useEffect(() => {
    if (talking === undefined) return;
    if (talking) standRef.current(Infinity);
    else if (rt.talkUntil === Infinity) {
      rt.talkUntil = Date.now() + MERCHANT_RESUME_MS;
      if (!reduceMotion) schedule.current(MERCHANT_RESUME_MS);
    }
  }, [talking, rt, reduceMotion]);
  // 시안 openGuide: 누르면 그 자리에 서서 말풍선을 쉰다. 부모가 talking 을 true 로 바꾸면 대화가 끝날 때까지 이어진다.
  const talkingRef = useRef(talking);
  talkingRef.current = talking;
  const press = () => {
    // 이미 대화 중이면(부모 흐름이 열림) 계속 서 있는다 — 8초 타이머로 걷기 시작하지 않게.
    standStill(talkingRef.current ? Infinity : Date.now() + MERCHANT_TALK_MS);
    onPressRef.current();
  };

  // 시안 rudGlow: 전구 0.4 + 0.5k, 2 rad/s 언저리 박자 — 뿔 빛 전체를 한 박자로 반짝인다(Animated.Value 1개).
  const glowOpacity = useBeatOpacity(glowRunning && night && !!glow, 2.5, (k) => 0.4 + 0.5 * k);
  const size = art.size * s;
  const frames = night ? art.night : art.day;
  // 시안 hitRudolph: 발밑 기준 가로 ±0.45·size, 세로 발밑 위 0.85·size ~ 발밑 아래 8px.
  const hit = {
    left: size * 0.05,
    top: size * (art.footY - 0.85),
    width: size * 0.9,
    height: size * 0.85 + 8 * s,
  };
  // 누르는 자리는 그림 안 hit 를 가운데 두고 최소 44pt 로 넓힌다. 부모 경계 밖 터치는 버려지므로(hitSlop 도 마찬가지)
  // 지도를 줄여도 이 자리가 잘리지 않게, 부모 상자를 그림과 누르는 자리를 모두 덮는 크기로 키우고 그림은 그 안에 다시 놓는다.
  const touchW = Math.max(semanticTokens.size.tapMin, hit.width),
    touchH = Math.max(semanticTokens.size.tapMin, hit.height);
  const touchX = hit.left + hit.width / 2 - touchW / 2,
    touchY = hit.top + hit.height / 2 - touchH / 2;
  const boxX = Math.min(0, touchX),
    boxY = Math.min(0, touchY);
  const boxW = Math.max(size, touchX + touchW) - boxX,
    boxH = Math.max(size, touchY + touchH) - boxY;
  return (
    <Animated.View
      testID="visiting-merchant"
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: -size / 2 + boxX,
        top: -size * art.footY + boxY,
        width: boxW,
        height: boxH,
        zIndex: z,
        transform: [
          { translateX: Animated.multiply(rt.xy.x, s) },
          { translateY: Animated.multiply(rt.xy.y, s) },
        ],
      }}
    >
      <View
        pointerEvents="none"
        style={[
          { position: 'absolute', left: -boxX, top: -boxY, width: size, height: size },
          flip && { transform: [{ scaleX: -1 }] },
        ]}
      >
        <Image
          testID="visiting-merchant-idle"
          source={frames.idle}
          resizeMode="stretch"
          style={[THEME_FILL, { opacity: moving ? 0 : 1 }]}
        />
        <View style={[StyleSheet.absoluteFill, { opacity: moving ? 1 : 0 }]}>
          {frames.walk.map((source, index) => (
            <MotionFrameImage
              key={index}
              elapsed={walkElapsed}
              steps={walkSteps}
              index={index}
              source={source}
              style={THEME_FILL}
            />
          ))}
        </View>
        {night && glow && (
          <Animated.View
            testID="visiting-merchant-glow"
            style={[StyleSheet.absoluteFill, { opacity: glowOpacity }]}
          >
            <Image
              source={glow.idle}
              resizeMode="stretch"
              style={[THEME_FILL, { opacity: moving ? 0 : 1 }]}
            />
            <View style={[StyleSheet.absoluteFill, { opacity: moving ? 1 : 0 }]}>
              {glow.walk.map((source, index) => (
                <MotionFrameImage
                  key={index}
                  elapsed={walkElapsed}
                  steps={walkSteps}
                  index={index}
                  source={source}
                  style={THEME_FILL}
                />
              ))}
            </View>
          </Animated.View>
        )}
      </View>
      <Pressable
        testID="visiting-merchant-press"
        accessibilityRole="button"
        accessibilityLabel={t(art.nameKey)}
        onPress={press}
        style={{
          position: 'absolute',
          left: touchX - boxX,
          top: touchY - boxY,
          width: touchW,
          height: touchH,
        }}
      />
    </Animated.View>
  );
}

/**
 * 상인 머리 위 말풍선(시안 bubble) — 건물·트리 위 층에 따로 두고 같은 xy 로 따라간다. 대사 키를 bubbleIntervalMs 마다
 * 번갈아 보이고, 한 바퀴의 82% 동안 보였다가 쉰다(앞뒤 6% 흐려짐). 누른 뒤·대화 중(talkUntil)에는 쉰다.
 * JS 는 한 바퀴에 한 번만 깨고, 흐려짐은 네이티브 드라이버가 돈다.
 */
export function MerchantBubble({
  art,
  lines,
  runtime: rt,
  scale: s,
  reduceMotion,
  paused = false,
}: {
  art: ThemeMerchant;
  /** i18n 키 목록(bubbles.sell 또는 bubbles.owned). */
  lines: readonly string[];
  runtime: MerchantRuntime;
  scale: number;
  reduceMotion: boolean;
  /** 앱이 백그라운드거나 지도가 가려졌으면 말풍선 주기를 멈추고 숨긴다. */
  paused?: boolean;
}) {
  const opacity = useRef(new Animated.Value(0)).current;
  const [index, setIndex] = useState(0);
  const period = art.bubbleIntervalMs;
  useEffect(() => {
    let n = 0,
      timer: ReturnType<typeof setTimeout> | undefined,
      fade: Animated.CompositeAnimation | null = null;
    const cycle = () => {
      fade?.stop();
      if (Date.now() < rt.talkUntil) opacity.setValue(0);
      else {
        setIndex(n++ % lines.length);
        if (reduceMotion) opacity.setValue(1);
        else {
          const edge = period * 0.06;
          opacity.setValue(0);
          fade = Animated.sequence([
            Animated.timing(opacity, { toValue: 1, duration: edge, useNativeDriver: true }),
            Animated.delay(period * 0.82 - 2 * edge),
            Animated.timing(opacity, { toValue: 0, duration: edge, useNativeDriver: true }),
          ]);
          fade.start();
        }
      }
      timer = setTimeout(cycle, period);
    };
    if (paused) {
      opacity.setValue(0);
      return;
    }
    cycle();
    const hush = () => {
      fade?.stop();
      opacity.setValue(0);
    };
    rt.onTalk.add(hush);
    return () => {
      clearTimeout(timer);
      fade?.stop();
      rt.onTalk.delete(hush);
    };
  }, [lines, period, reduceMotion, rt, opacity, paused]);
  const text = lines.length ? t(lines[index % lines.length]) : '';
  // 꼬리 끝 = 발밑 위 size·1.02 − 10(지도 px) — 시안 bubble 의 자리.
  const tipY = -(art.size * 1.02 - 10) * s;
  return (
    <Animated.View
      testID="visiting-merchant-bubble"
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        position: 'absolute',
        left: -styles.anchor.width / 2,
        top: tipY,
        width: styles.anchor.width,
        height: 0,
        opacity,
        transform: [
          { translateX: Animated.multiply(rt.xy.x, s) },
          { translateY: Animated.multiply(rt.xy.y, s) },
        ],
      }}
    >
      <View style={styles.bubbleWrap}>
        <View style={styles.bubble}>
          <Text numberOfLines={2} style={styles.text}>
            {text}
          </Text>
        </View>
        <View style={styles.tailEdge} />
        <View style={styles.tail} />
      </View>
    </Animated.View>
  );
}

const TAIL = 7;
const styles = {
  anchor: { width: 240 },
  ...StyleSheet.create({
    // 꼬리 끝이 앵커(높이 0) 위 가장자리에 닿게 아래에서 쌓는다.
    bubbleWrap: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      paddingBottom: TAIL,
    },
    // DESIGN.md 바다 말풍선과 같은 모양: Paper 90% · 반경 Control · Brown 1.5 선 · 아래 꼬리 · 글자 sm 14.
    bubble: {
      backgroundColor: `${semanticTokens.color.surface}E6`,
      borderColor: semanticTokens.color.outline,
      borderWidth: 1.5,
      borderRadius: semanticTokens.radius.control,
      paddingHorizontal: primitiveTokens.space[3],
      paddingVertical: primitiveTokens.space[1],
      maxWidth: 240,
    },
    text: {
      fontSize: semanticTokens.typography.label,
      color: semanticTokens.color.text,
      textAlign: 'center',
    },
    tailEdge: {
      position: 'absolute',
      bottom: -1.5,
      width: 0,
      height: 0,
      borderLeftWidth: TAIL + 1.5,
      borderRightWidth: TAIL + 1.5,
      borderTopWidth: TAIL + 1.5,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      borderTopColor: semanticTokens.color.outline,
    },
    tail: {
      position: 'absolute',
      bottom: 0.5,
      width: 0,
      height: 0,
      borderLeftWidth: TAIL,
      borderRightWidth: TAIL,
      borderTopWidth: TAIL,
      borderLeftColor: 'transparent',
      borderRightColor: 'transparent',
      borderTopColor: semanticTokens.color.surface,
    },
  }),
};
