# 크리스마스 섬 테마 작업 원본

앱 번들에 들어가지 않는 원본이다. 앱이 쓰는 팩은 `src/assets/ota/themes/christmas/`.
그림 픽셀은 모두 코덱스(codex) 이미지 생성 결과다. 코드는 자르기·크기 조정·알파 정리·합성·측정만 했다(색을 바꾸거나 새로 그리지 않음).

| 파일                                                           | 내용                                                                                                                      | 앱 팩으로 가는 법                                                                                   |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `home-day.png`, `home-night.png`                               | 겨울 홈 섬(트리 자리 B 정리판) 1536×1024 RGBA. 알파는 `backgrounds/island/ocean/home-{day,night}.png` 와 픽셀 단위로 같다 | `npm run gen:tile-atlas -- --theme christmas` → `home/atlas-{day,night}.png`                        |
| `props/<kind>/{day,night,glow}.png`                            | 소품 3배 원본(트리 495×948 등). `props/xmas-tree/bulbs.json` 은 3배 캔버스 좌표                                           | 2/3 로 줄여 2배판(아래)                                                                             |
| `effects/paw-*.png`, `effects/sleigh/*`, `effects/sparkle.png` | 발자국·썰매·반짝임 3배 원본                                                                                               | 2/3 로 줄여 2배판                                                                                   |
| `npc/bulbs.json`                                               | 루돌프 뿔 전구 좌표(192 캔버스 px)                                                                                        | 1/2 해서 지도 px                                                                                    |
| `merchant/*`                                                   | 장터 화면 원본(배경 1024×1536, 스노볼 900×1000, 가게 루돌프 700×700)                                                      | 앱은 시안용 축소본(`site/img/globe-bg-night.jpg`·`shop-globe.png`·`shop-rudolph.png`)을 그대로 쓴다 |

줄이는 법: RGBA 는 premultiplied(알파를 곱한 상태) LANCZOS 로 줄인 뒤 알파 3 이하를 0(RGB 도 0)으로, 빛 그림(RGB)은 LANCZOS 후 최대 채널 2 이하를 0 으로. 2배판 크기는 `manifest.json` 의 w·h × 2 이고 jest 가 검사한다.

코덱스 생성 기록(프롬프트·세션·측정): 시안 작업 폴더 `xmas-mock/{home2,props2,rudolph/B-lights,focus,hall}/notes.md`(2026-11-29~30).
