import type { ThemeLayout, ThemePropArt } from '@/assets/ota/themes';
import React from 'react';
import { Image, View } from 'react-native';

/**
 * 테마 팩의 집중섬 소품(낮 그림만 — 집중섬에는 밤 표현이 없다).
 * 좌표는 지도 px(1536×1024), 발밑 가운데 기준. 터치·낚시 조작을 가로채지 않고(pointerEvents none),
 * 앞뒤 순서는 고양이와 같은 기준(발밑 y 지도 %)으로 정한다.
 */
export function FishingThemeProps({
  layout,
  props,
  size,
  sizeY,
}: {
  layout: ThemeLayout;
  props: Record<string, ThemePropArt>;
  size: number;
  sizeY: number;
}) {
  return (
    <>
      {layout.props.map((p, n) => {
        const art = props[p.kind];
        if (!art) return null;
        return (
          <View
            key={n}
            testID={`fishing-theme-prop-${p.kind}`}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: ((p.x - p.w / 2) / 1536) * size,
              top: ((p.y - p.h) / 1024) * sizeY,
              width: (p.w / 1536) * size,
              height: (p.h / 1024) * sizeY,
              zIndex: 20 + Math.round((p.y / 1024) * 100),
            }}
          >
            <Image
              source={art.day}
              resizeMode="stretch"
              style={{ width: '100%', height: '100%' }}
            />
          </View>
        );
      })}
    </>
  );
}
