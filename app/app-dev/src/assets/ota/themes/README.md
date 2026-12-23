# 섬 테마 팩

테마 하나 = 이 아래 폴더 하나. 화면 코드는 테마 이름을 모르고 `index.ts` 의 `getIslandThemePack(islandThemeId)` 가 돌려주는 팩(`types.ts` 의 `IslandThemePack`)으로만 그린다. `'default'`·모르는 ID 는 `null` → 기본 섬.

기획: [docs/prd/fishcat/christmas-island-theme/implementation-plan.md](../../../../../../docs/prd/fishcat/christmas-island-theme/implementation-plan.md) 4.1.

## 폴더

```
themes/
  index.ts            등록표(테마 하나에 import 한 줄 + 목록 한 칸)·getIslandThemePack
  types.ts            팩 타입(필드마다 단위·쓰는 법 주석)
  index.test.ts       등록·크기·배치·문구 키 검사(jest)
  <id>/
    manifest.json     숫자·i18n 키(이름·설명·소품 크기·건물 프레임 수·방문 상인·효과 크기)
    index.ts          manifest + 그림 정적 require → IslandThemePack
    layout.home.json  홈 소품 배치(발밑 가운데 x·y, 그리는 w·h, glow)
    layout.focus.json 집중섬 소품 배치
    home/atlas-{day,night}.png   홈 땅 아틀라스(생성물, 아래)
    focus/day.png               집중섬 땅(1536×1024, 낮만)
    props/<kind>/{day,night,glow}.png (+ bulbs.json)
    buildings/<building>/{day,night}-<n>.png   건물 겨울판 n번 프레임
    lights/                     낮·밤 둘째 박자에 겹치는 전구 조각과 배치 좌표
    npc/                        방문 상인 지도 그림·빛·전구·대화창 얼굴
    merchant/                   장터 화면 그림(배경·파는 물건·가게 상인)
    effects/                    눈송이·발자국·썰매·반짝임
    hall/card.jpg               「섬 꾸미기」 목록·카드용 그림
    baked/                      미리 구운 연출 재료(생성물 — 빛 알파 정리·전구 묶음·눈 판, index.ts 포함)
    transition/stage<n>-{day,night}.webp  켜고 끌 때 바닥 전환 중간 단계 섬(1536×1024, 알파 = 기본 홈 섬, 기본 섬 → 테마 순서)
```

작업 원본(큰 그림·아틀라스 입력)은 앱 번들 밖 `scripts/source-art/themes/<id>/` 에 둔다.

## 크기 규칙

- 좌표·크기 단위는 **지도 px**(홈 섬·집중섬 그림 1536×1024 의 픽셀). 소품·효과·방문 상인 그림 파일은 그리는 크기의 `manifest.scale`(2)배다 — 홈 최대 줌에서 폰 화면 1지도px ≈ 2.1 화면px 라 2배면 충분하다.
- 예외: 건물은 placement.json의 같은 rect에 그린다. 크리스마스 낮·밤 정지 그림은 3~4배, 동작 프레임은 2배, 트리는 3배다. 대화창 얼굴은 몽돌 등과 같은 512×512, 집중섬 땅은 원래 `ocean/focus-day.png` 와 같은 1536×1024, 홈 아틀라스는 v1 과 같은 4096×2048.
- 낮·밤 각각 전구의 홀수 칸은 기본 그림에 들어 있다. 둘째 박자에는 시설과 트리마다 해당 시간대의 투명 조각 하나를 겹친다.
- 빛 그림(`glow`)은 검정 바탕 RGB 라 더하기 합성(Skia `blendMode="plus"`)으로 얹는다. 낮·밤 그림과 같은 캔버스다.
- 전구 좌표(`bulbs.json`)는 지도 px, 그리는 상자 왼쪽 위 기준.

## 바꾸지 않는 것

길·해안선·걷는 칸(`v1/nav.json`)은 테마마다 같다. 이동 서버가 같은 파일로 고양이 경로를 검사하기 때문이다. 홈 아틀라스는 기본 원화와 해안선 알파가 픽셀 하나까지 같아야 만들어지고, 격자도 v1 `tileset.json`·`tilemap.json` 을 그대로 쓴다.

## 새 테마 추가

1. `scripts/source-art/themes/<id>/home-{day,night}.png`(1536×1024, 알파 = `backgrounds/island/ocean/home-*.png`)를 넣고 `npm run gen:tile-atlas -- --theme <id>` 로 `home/` 아틀라스를 만든다.
2. 이 폴더 구조대로 그림·`manifest.json`·`layout.*.json`·`index.ts` 를 만들고, 문구를 `src/i18n/locales/{ko,en}.json` 의 `islandThemes.<id>.*` 에 넣는다.
3. `index.ts` 등록표에 한 줄 더한다. 서버 카탈로그의 islandThemeId 와 같은 ID 여야 한다.
4. `npm run gen:theme-effects -- --theme <id>` 로 `baked/`(빛·전구 반짝임 묶음·썰매 빛·눈 판)를 만든다. 지도는 이것을 RN 이미지로 얹고
   네이티브 드라이버 opacity·transform 만 돌린다(프레임마다 JS·캔버스 다시 그리기 없음, `screens/island/ThemeMapEffects.tsx`).
5. 검사: `npx jest src/assets/ota/themes`, `npm run test:theme-pack`(해안선·소품이 바다/건물 위에 없음), `npm run gen:tile-atlas:check`,
   `npm run gen:theme-effects:check`.

건물 프레임을 더하면(예: `buildings/hall/day-1.png`) `<id>/index.ts` 의 `day`·`night` 배열에 require 를 이어 붙인다 — 빠뜨리면 jest 가 「폴더의 그림은 모두 팩이 쓴다」에서 잡는다.
