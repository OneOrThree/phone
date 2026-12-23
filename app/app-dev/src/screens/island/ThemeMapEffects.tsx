// 홈 섬 테마 겨울 연출(단위 L) — 눈 판·하늘 썰매·눈길 발자국·전구 반짝임.
// 배터리 원칙: 프레임마다 JS 가 깨지 않고 다시 그리지 않는다. 그림은 미리 구운 RN 이미지(baked/, scripts/build-theme-effects.py)
// 이고 움직임은 네이티브 transform·opacity 다. JS 는 전구의 850ms 박자, 썰매의 출발·도착, 발자국을 찍을 때
// 값을 갱신한다. 앱이 백그라운드·지도가 가려짐·모션 줄이기·절전 모드면 루프를 멈추고 움직이는 효과 뷰를
// 떼어 낸다.
import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, AppState, Easing, Image, Platform, StyleSheet, View } from 'react-native';
import * as Device from 'expo-device';
import type { IslandThemePack, ThemeBakedEffects } from '@/assets/ota/themes';
import { frameSteps, playMotion } from '@/components/catMotion';
import { MotionFrameImage } from '@/components/village-motion/VillageThemeTint';
import { THEME_FILL } from './themeMap';

type Point = { x: number; y: number };
const MAP_W = 1536;

/**
 * 기기 단계 — 저사양이면 눈 판 1장·썰매 없음. 판정은 expo-device 의 메모리·출시 연식(알 수 없으면 full).
 * 단계별 값은 이 표 한 곳에서 고친다.
 */
export const THEME_EFFECT_TIERS = {
  full: { snowLayers: 3, sleigh: true, footprints: true, twinkle: true, transition: true },
  low: { snowLayers: 1, sleigh: false, footprints: true, twinkle: true, transition: false },
} as const;
export type ThemeEffectTier = keyof typeof THEME_EFFECT_TIERS;
const LOW_MEMORY_BYTES = 3 * 1024 ** 3;
const LOW_YEAR_CLASS = 2018;
export function themeEffectTier(
  totalMemory: number | null = Device.totalMemory,
  yearClass: number | null = Device.deviceYearClass,
): ThemeEffectTier {
  if (totalMemory !== null && totalMemory < LOW_MEMORY_BYTES) return 'low';
  if (yearClass !== null && yearClass <= LOW_YEAR_CLASS) return 'low';
  return 'full';
}

/**
 * 앱이 앞에 있는지 — 백그라운드면 모든 루프를 멈춘다. 시작 직후 상태를 아직 모를 때(unknown)는 앞으로 본다
 * (안드로이드는 첫 변경 이벤트 전까지 unknown 이라 그때 멈추면 홈에 들어와도 눈이 안 온다).
 */
export function useAppActive() {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s !== 'background'));
    return () => sub.remove();
  }, []);
  return active;
}

/** 지도 하나당 850ms 타이머 하나. 두 박자 사이에는 값 갱신이 없고, 전환할 때 네이티브 opacity만 바꾼다. */
export function useBulbPhase(running: boolean) {
  const phase = useMemo(
    () => (running ? new Animated.Value(0, { useNativeDriver: Platform.OS !== 'web' }) : null),
    [running],
  );
  useEffect(() => {
    if (!phase) return;
    let second = false;
    const timer = setInterval(() => {
      second = !second;
      phase.setValue(second ? 1 : 0);
    }, 850);
    return () => clearInterval(timer);
  }, [phase]);
  return phase;
}

type BatteryModule = typeof import('expo-battery');
let battery: BatteryModule | null | undefined;
// expo-battery 는 네이티브 모듈이라 그 모듈이 없는 옛 바이너리(같은 런타임으로 OTA 를 받은 경우)에서는 불러오는 순간 던진다.
// 늦게·한 번만 불러오고, 없으면 절전 모드를 모르는 것(false)으로 둔다.
function loadBattery(): BatteryModule | null {
  if (battery === undefined) {
    try {
      battery = require('expo-battery') as BatteryModule;
    } catch {
      battery = null;
    }
  }
  return battery;
}

/**
 * 절전 모드(iOS 저전력 모드·Android 배터리 세이버)인지 — 켜고 끌 때 바로 바뀐다. 켜져 있으면 겨울 연출 루프를 모두 멈춘다.
 */
export function useLowPowerMode() {
  const [low, setLow] = useState(false);
  useEffect(() => {
    const b = loadBattery();
    if (!b) return;
    let alive = true;
    // 모듈이 있어도 플랫폼·테스트 목업에 따라 함수가 없거나 약속을 안 돌려줄 수 있어 모두 감싼다.
    Promise.resolve()
      .then(() => b.isLowPowerModeEnabledAsync())
      .then((on) => alive && setLow(on === true))
      .catch(() => {});
    let sub: { remove?: () => void } | null | undefined = null;
    try {
      sub = b.addLowPowerModeListener(({ lowPowerMode }) => setLow(lowPowerMode === true));
    } catch {
      sub = null;
    }
    return () => {
      alive = false;
      if (typeof sub?.remove === 'function') sub.remove();
    };
  }, []);
  return low;
}

/**
 * value 를 0→1 로 periodMs 마다 되풀이한다. 반복은 네이티브 iterations(-1)라 바퀴마다 JS 를 거치지 않는다(catMotion
 * playMotion 과 같은 방식, 네이티브 드라이버가 없는 웹만 Animated.loop). 멈추면 0.
 */
function useLoop(value: Animated.Value, periodMs: number, running: boolean) {
  useEffect(() => {
    value.setValue(0);
    if (!running) return;
    const timing = Animated.timing(value, {
      toValue: 1,
      duration: periodMs,
      easing: Easing.linear,
      useNativeDriver: true,
      ...(Platform.OS !== 'web' && { iterations: -1 }),
    } as Animated.TimingAnimationConfig);
    const animation = Platform.OS === 'web' ? Animated.loop(timing) : timing;
    animation.start();
    return () => animation.stop();
  }, [value, periodMs, running]);
}

/** 사인 한 바퀴(0→1)를 k = 0.5 + 0.5·sin(2π·v + phase) 로 바꾸는 interpolate 표(촘촘한 꺾은선). */
function sineRange(phase: number, map: (k: number) => number, samples = 24) {
  const inputRange = Array.from({ length: samples + 1 }, (_, i) => i / samples);
  return {
    inputRange,
    outputRange: inputRange.map((v) => map(0.5 + 0.5 * Math.sin(2 * Math.PI * v + phase))),
  };
}

// 시안 twinkle 의 전구 박자(1.5 + (i%5)·0.4 rad/s)를 위상 묶음 3개로 줄였다. 묶음 g 의 각속도·시작 위상.
const TWINKLE_GROUPS = [
  { radPerSec: 1.5, phase: 0 },
  { radPerSec: 2.1, phase: 2.1 },
  { radPerSec: 2.7, phase: 4.2 },
];
const STAR_RAD_PER_SEC = 0.9;

/**
 * 전구가 반짝이는 소품(트리)의 빛 세기 — 이 표 한 곳에서 고친다. 값은 그 층의 opacity(0~1)이고 k(0~1)는 박자다.
 * 시안(lights·twinkle, 더하기 합성): 트리 빛 0.45, 전구 밤 0.3+0.7k · 낮 0.1+0.5k, 별 밤 0.25+0.3k · 낮 0.08+0.12k,
 * 반짝임 최대 1. 오스카 피드백(2026-12-04 「전구가 너무 과하게 밝다」)으로 시안의 약 2/3 로 낮췄다.
 * 같은 배경에서 잰 트리 상자 평균 밝기 증가(밤): 시안 +0.142, 시안 값 그대로 +0.044, 이 값 +0.029(트리 그림만 0.356 기준).
 */
export const TREE_LIGHT = {
  /** 밤 트리 빛 그림(manifest glowOpacity 0.45)에 곱하는 값 → 0.3. */
  baseGlowScale: 2 / 3,
  /** 전구 빛 층: opacity = min + range·k. */
  bulbs: { night: { min: 0.15, range: 0.45 }, day: { min: 0.05, range: 0.25 } },
  /** 별 빛. */
  star: { night: { min: 0.15, range: 0.2 }, day: { min: 0.04, range: 0.08 } },
  /** 4갈래 반짝임 최대 opacity(k > 0.86 구간에서만 보인다). */
  sparkleMax: 0.6,
} as const;
/** 모션 줄이기·멈춤일 때의 고정 박자(시안 reduce: 전구 0.6, 별 0.5). */
const STILL_K = 0.6,
  STILL_STAR_K = 0.5;

/**
 * 전구 반짝임(시안 twinkle) — 소품 상자 안에 겹친다. 묶음마다 빛·반짝임 층 2장이 Animated.Value 하나로 돌고, 별은 따로다
 * (애니메이션 값 4개, 뷰 7장). 세기는 TREE_LIGHT, 반짝임은 k > 0.86 일 때만. 멈추면 고정 박자로 서 있다.
 */
export const TwinkleLights = memo(function TwinkleLights({
  twinkle,
  night,
  running,
}: {
  twinkle: NonNullable<ThemeBakedEffects['twinkle']>;
  night: boolean;
  running: boolean;
}) {
  const time = night ? 'night' : 'day';
  const bulbs = TREE_LIGHT.bulbs[time],
    star = TREE_LIGHT.star[time];
  const glow = (k: number) => bulbs.min + bulbs.range * k;
  const starAt = (k: number) => star.min + star.range * k;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {twinkle.star && (
        <TwinkleGroup
          beat={{ radPerSec: STAR_RAD_PER_SEC, phase: 0 }}
          running={running}
          layers={[{ source: twinkle.star, map: starAt, still: starAt(STILL_STAR_K) }]}
          night={night}
          testID="theme-twinkle-star"
        />
      )}
      {twinkle.groups.map((group, g) => (
        <TwinkleGroup
          key={g}
          beat={TWINKLE_GROUPS[g % TWINKLE_GROUPS.length]}
          running={running}
          night={night}
          layers={[
            { source: group.glow, map: glow, still: glow(STILL_K) },
            { source: group.sparkle, map: sparkleAt, still: 0, samples: 48 },
          ]}
          testID={`theme-twinkle-${g}`}
        />
      ))}
    </View>
  );
});
const sparkleAt = (k: number) => TREE_LIGHT.sparkleMax * Math.max(0, (k - 0.86) / 0.14);

/**
 * 사인 박자 opacity 하나(시안 rudGlow 처럼 통째로 반짝이는 빛). running 이면 네이티브 루프 interpolate, 아니면 고정 값.
 * map 은 k(0~1) → opacity.
 */
export function useBeatOpacity(
  running: boolean,
  radPerSec: number,
  map: (k: number) => number,
  stillK = STILL_K,
) {
  const value = useRef(new Animated.Value(0)).current;
  useLoop(value, (2 * Math.PI * 1000) / radPerSec, running);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const animated = useMemo(() => value.interpolate(sineRange(0, map)), [value]);
  return running ? animated : map(stillK);
}

/** 한 박자로 같이 도는 층들(Animated.Value 하나). */
function TwinkleGroup({
  beat,
  running,
  night,
  layers,
  testID,
}: {
  beat: { radPerSec: number; phase: number };
  running: boolean;
  night: boolean;
  layers: { source: number; map: (k: number) => number; still: number; samples?: number }[];
  testID: string;
}) {
  const value = useRef(new Animated.Value(0)).current;
  useLoop(value, (2 * Math.PI * 1000) / beat.radPerSec, running);
  // 낮·밤·박자가 같으면 interpolate 노드를 다시 만들지 않는다(map 은 렌더마다 새 함수).
  const opacities = useMemo(
    () => layers.map((l) => value.interpolate(sineRange(beat.phase, l.map, l.samples))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [value, beat.phase, night, layers.length],
  );
  return layers.map((l, i) => (
    <Animated.Image
      key={i}
      testID={i === 0 ? testID : undefined}
      source={l.source}
      resizeMode="stretch"
      style={[THEME_FILL, { opacity: running ? opacities[i] : l.still }]}
    />
  ));
}

/**
 * 눈 판(시안 drawSnow) — 화면에 붙은 층이라 지도를 끌고 집어도 다시 그리지 않는다. 겹마다 판을 바둑판으로 깔고 그 한 장
 * 높이만큼 translateY 로 내려 이음매 없이 되풀이하고, 좌우로 살짝 흔든다(겹마다 Animated.Value 2개, 뷰 1장 움직임).
 * 판 크기·속도는 지도 px 라 홈 기본 배율(base)을 곱해 화면 크기로 바꾼다.
 */
export const SnowLayers = memo(function SnowLayers({
  snow,
  layers,
  base,
  width,
  height,
}: {
  snow: ThemeBakedEffects['snow'];
  layers: number;
  base: number;
  width: number;
  height: number;
}) {
  // 저사양 1장이면 가운데 겹(중간 크기·속도)을 쓴다.
  const picked =
    layers >= snow.length
      ? snow
      : snow.slice(Math.floor((snow.length - layers) / 2)).slice(0, layers);
  return (
    <View
      testID="theme-snow"
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, styles.clip]}
    >
      {picked.map((layer, i) => (
        <SnowLayer
          key={i}
          layer={layer}
          sway={SNOW_SWAY[i % SNOW_SWAY.length]}
          base={base}
          width={width}
          height={height}
        />
      ))}
    </View>
  );
});
// 겹마다 좌우 흔들림(화면 pt 진폭, 한 번 오가는 ms) — 시안 눈송이 sin 흔들림(8~25px, 5~16초)을 겹 단위로.
const SNOW_SWAY = [
  { amp: 6, ms: 9000 },
  { amp: 8, ms: 7000 },
  { amp: 10, ms: 5500 },
];
const SNOW_OPACITY = 0.9;

function SnowLayer({
  layer,
  sway,
  base,
  width,
  height,
}: {
  layer: ThemeBakedEffects['snow'][number];
  sway: { amp: number; ms: number };
  base: number;
  width: number;
  height: number;
}) {
  const fall = useRef(new Animated.Value(0)).current;
  const side = useRef(new Animated.Value(0)).current;
  const tile = layer.size * base;
  useLoop(fall, (layer.size / layer.speed) * 1000, true);
  useLoop(side, sway.ms, true);
  const swayX = useMemo(
    () => side.interpolate(sineRange(0, (k) => (k * 2 - 1) * sway.amp, 16)),
    [side, sway.amp],
  );
  const cols = Math.ceil(width / tile) + 1,
    rows = Math.ceil(height / tile) + 1;
  const tiles = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      tiles.push(
        <Image
          key={`${r}-${c}`}
          source={layer.image}
          resizeMode="stretch"
          style={{ position: 'absolute', left: c * tile, top: r * tile, width: tile, height: tile }}
        />,
      );
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: -tile / 2,
        top: -tile,
        width: cols * tile,
        height: rows * tile,
        opacity: SNOW_OPACITY,
        transform: [
          { translateX: swayX },
          { translateY: fall.interpolate({ inputRange: [0, 1], outputRange: [0, tile] }) },
        ],
      }}
    >
      {tiles}
    </Animated.View>
  );
}

// 시안 drawSleigh: 처음 4초 뒤, 그 뒤 20~40초마다 170 지도px/초로 가로지른다. y 110~350, 위아래 4px·420ms 사인 흔들림.
const SLEIGH = {
  firstMs: 4000,
  gapMs: [20000, 40000],
  speed: 170,
  y: [110, 350],
  margin: 150,
  bob: 4,
};
const sleighBobMs = 2 * Math.PI * 420;

/** 하늘 썰매 — 날 때만 뷰가 있고, 출발·도착에만 JS 가 깬다. 지도 원점에 둔 1×1 앵커 안에서 지도 px × scale 로 움직인다. */
export function SkySleigh({
  art,
  glow,
  scale: s,
  night,
}: {
  art: NonNullable<IslandThemePack['effects']['sleigh']>;
  glow: readonly number[] | null;
  scale: number;
  night: boolean;
}) {
  const [flight, setFlight] = useState<{ dir: 1 | -1; y: number; n: number } | null>(null);
  const flightCount = useRef(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (!flight) {
      const n = flightCount.current++;
      const wait =
        n === 0
          ? SLEIGH.firstMs
          : SLEIGH.gapMs[0] + Math.random() * (SLEIGH.gapMs[1] - SLEIGH.gapMs[0]);
      timer = setTimeout(
        () =>
          setFlight({
            dir: Math.random() < 0.5 ? 1 : -1,
            y: SLEIGH.y[0] + Math.random() * (SLEIGH.y[1] - SLEIGH.y[0]),
            n,
          }),
        wait,
      );
    }
    return () => clearTimeout(timer);
  }, [flight]);
  if (!flight) return null;
  return (
    <SleighFlight
      key={flight.n}
      art={art}
      glow={glow}
      scale={s}
      night={night}
      dir={flight.dir}
      y={flight.y}
      onDone={() => setFlight(null)}
    />
  );
}

function SleighFlight({
  art,
  glow,
  scale: s,
  night,
  dir,
  y,
  onDone,
}: {
  art: NonNullable<IslandThemePack['effects']['sleigh']>;
  glow: readonly number[] | null;
  scale: number;
  night: boolean;
  dir: 1 | -1;
  y: number;
  onDone: () => void;
}) {
  const from = dir > 0 ? -SLEIGH.margin : MAP_W + SLEIGH.margin,
    to = dir > 0 ? MAP_W + SLEIGH.margin : -SLEIGH.margin;
  const x = useRef(new Animated.Value(from)).current;
  const bob = useRef(new Animated.Value(0)).current;
  const elapsed = useRef(new Animated.Value(0)).current;
  const frameMs = 1000 / art.fps;
  const steps = useMemo(
    () =>
      frameSteps(
        art.day.map((_, i) => i),
        frameMs,
      ),
    [art, frameMs],
  );
  const done = useRef(onDone);
  done.current = onDone;
  useLoop(bob, sleighBobMs, true);
  useEffect(() => {
    const frames = playMotion(elapsed, steps.length * frameMs, true);
    const fly = Animated.timing(x, {
      toValue: to,
      duration: (Math.abs(to - from) / SLEIGH.speed) * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    fly.start(({ finished }) => finished && done.current());
    return () => {
      fly.stop();
      frames.stop();
    };
  }, [x, elapsed, steps, frameMs, from, to]);
  const bobY = useMemo(
    () => bob.interpolate(sineRange(0, (k) => (k * 2 - 1) * SLEIGH.bob, 16)),
    [bob],
  );
  const w = art.w * s,
    h = art.h * s;
  return (
    <Animated.View
      testID="theme-sleigh"
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: -w / 2,
        top: (y - art.h / 2) * s,
        width: w,
        height: h,
        transform: [
          { translateX: Animated.multiply(x, s) },
          { translateY: Animated.multiply(bobY, s) },
          ...(dir < 0 ? [{ scaleX: -1 }] : []),
        ],
      }}
    >
      {(night ? art.night : art.day).map((source, i) => (
        <MotionFrameImage
          key={`f${i}`}
          elapsed={elapsed}
          steps={steps}
          index={i}
          source={source}
          style={THEME_FILL}
        />
      ))}
      {night &&
        glow?.map((source, i) => (
          <MotionFrameImage
            key={`g${i}`}
            elapsed={elapsed}
            steps={steps}
            index={i}
            source={source}
            style={THEME_FILL}
          />
        ))}
    </Animated.View>
  );
}

/**
 * 눈길 발자국(시안 trackPrints·drawPrints) — 내 고양이가 한 칸 걸을 때마다(걸음 이벤트) 13 지도px 넘게 걸었으면 한 쌍을
 * 찍고, 6초 동안 네이티브 드라이버로 옅어진 뒤 뗀다. 동시에 남는 수는 FOOTPRINT_MAX. 모닥불 가까이선 더 옅다.
 */
export type FootprintFeed = {
  emit: (from: Point, to: Point) => void;
  subscribe: (listener: (from: Point, to: Point) => void) => () => void;
};
export function createFootprintFeed(): FootprintFeed {
  const listeners = new Set<(from: Point, to: Point) => void>();
  return {
    emit: (from, to) => listeners.forEach((l) => l(from, to)),
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
export const FOOTPRINT_MAX = 24;
const FOOTPRINT = { every: 13, side: 3, fadeMs: 6000, alpha: 0.8 };
// 모닥불(FireMotion 상자 405,437 140×93 의 가운데) 둘레 95px 안은 0.4배(시안 drawPrints).
const FIRE = { x: 475, y: 483, r: 95, k: 0.4 };

type Print = { id: number; x: number; y: number; rot: number; alpha: number };

export function FootprintLayer({
  feed,
  art,
  scale: s,
  night,
}: {
  feed: FootprintFeed;
  art: NonNullable<IslandThemePack['effects']['footprints']>;
  scale: number;
  night: boolean;
}) {
  const [prints, setPrints] = useState<Print[]>([]);
  useEffect(() => {
    let dist = 0,
      side = 1,
      id = 0;
    return feed.subscribe((from, to) => {
      const dx = to.x - from.x,
        dy = to.y - from.y;
      dist += Math.hypot(dx, dy);
      if (dist < FOOTPRINT.every) return;
      dist = 0;
      side = -side;
      const a = Math.atan2(dy, dx);
      const x = to.x - Math.sin(a) * FOOTPRINT.side * side,
        y = to.y + Math.cos(a) * FOOTPRINT.side * side;
      const fire = Math.hypot(x - FIRE.x, y - FIRE.y) < FIRE.r ? FIRE.k : 1;
      const print = { id: id++, x, y, rot: a + Math.PI / 2, alpha: FOOTPRINT.alpha * fire };
      setPrints((prev) => [...prev.slice(-(FOOTPRINT_MAX - 1)), print]);
    });
  }, [feed]);
  const drop = useRef((pid: number) => setPrints((prev) => prev.filter((p) => p.id !== pid)));
  const size = art.size * s;
  return (
    <>
      {prints.map((p) => (
        <Paw
          key={p.id}
          print={p}
          source={night ? art.night : art.day}
          size={size}
          scale={s}
          onDone={drop.current}
        />
      ))}
    </>
  );
}

const Paw = memo(function Paw({
  print,
  source,
  size,
  scale: s,
  onDone,
}: {
  print: Print;
  source: number;
  size: number;
  scale: number;
  onDone: (id: number) => void;
}) {
  const opacity = useRef(new Animated.Value(print.alpha)).current;
  useEffect(() => {
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: FOOTPRINT.fadeMs,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => finished && onDone(print.id));
    return () => fade.stop();
  }, [opacity, onDone, print.id]);
  return (
    <Animated.Image
      testID="theme-footprint"
      source={source}
      resizeMode="stretch"
      style={{
        position: 'absolute',
        left: print.x * s - size / 2,
        top: print.y * s - size / 2,
        width: size,
        height: size,
        opacity,
        transform: [{ rotate: `${print.rot}rad` }],
      }}
    />
  );
});

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });
