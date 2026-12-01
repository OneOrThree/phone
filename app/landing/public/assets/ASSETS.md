# 랜딩페이지 에셋 출처

이 폴더의 일러스트는 이 저장소의 활성 Catus 2.0 앱 `app/app-dev/src/assets/`에 이미 포함된 원본을 재사용한다. 아래 원본 경로는 해당 폴더를 기준으로 한다. 참조 웹사이트의 그림은 복사하지 않았다.

Pillow로 이미지를 WebP로 변환했다. 섬 전경 세 장은 가로 1200px로 비율을 유지해 축소했고, 파비콘은 128×128 PNG로 축소했다. 나머지는 원본 크기와 투명도를 유지했다. 그림의 내용과 구도는 편집하지 않았다. 섬 전경은 quality 86, 투명 에셋은 quality 90, method 6으로 저장했다.

| 랜딩 파일 | 앱 원본 | 크기 | 배경 | 용량 |
| --- | --- | --- | --- | --- |
| `raft.webp` | `reference-v2/boat-raft-cat.png` | 440×317 | 투명 | 31.7 KB |
| `island-start.webp` | `backgrounds/island/base/day.png` | 1200×800 | 불투명 | 225.2 KB |
| `island-grown.webp` | `backgrounds/island/growth/05-final-shop/day.png` | 1200×800 | 불투명 | 242.9 KB |
| `island-night.webp` | `backgrounds/island/growth/05-final-shop/night.png` | 1200×800 | 불투명 | 198.7 KB |
| `fish.webp` | `redesign/fish.png` | 96×96 | 투명 | 3.3 KB |
| `fish-gold.webp` | `redesign/fish-gold.png` | 96×96 | 투명 | 3.3 KB |
| `mailbox.webp` | `buildings/mailbox/day.png` | 550×849 | 투명 | 65.1 KB |
| `cat-black.webp` | `characters/cat/black/idle.png` | 512×512 | 투명 | 19.0 KB |
| `cat-cream.webp` | `characters/cat/cream/idle.png` | 512×512 | 투명 | 25.9 KB |
| `cat-ginger.webp` | `characters/cat/ginger/idle.png` | 512×512 | 투명 | 29.8 KB |
| `cat-calico.webp` | `characters/cat/calico/idle.png` | 512×512 | 투명 | 28.9 KB |
| `cat-gray.webp` | `characters/cat/gray/idle.png` | 512×512 | 투명 | 28.0 KB |
| `cat-white.webp` | `characters/cat/white/idle.png` | 512×512 | 투명 | 26.2 KB |
| `icon.png` | `icon.png` | 128×128 | 불투명 | 19.4 KB |

## 글꼴

- `fonts/gowun-dodum.woff2`: 앱의 `fonts/gowun-dodum.ttf`를 fontTools와 Brotli로 서브셋 WOFF2 변환했다. 글자 모양은 수정하지 않았다. [Gowun Dodum 원 프로젝트](https://github.com/yangheeryu/Gowun-Dodum), [Google Fonts 라이선스 원문](https://github.com/google/fonts/blob/main/ofl/gowundodum/OFL.txt). 저작권 고지와 SIL OFL 1.1 전문은 `fonts/GowunDodum-OFL.txt`에 포함했다.
- `fonts/pretendard-variable.woff2`: [Pretendard 공식 저장소](https://github.com/orioncactus/pretendard)의 v1.3.9 배포본을 fontTools로 서브셋했다. `wght` 가변 축의 원본 범위(45–930)를 유지했다. 수정본에는 Reserved Font Name을 사용하지 않도록 내부 패밀리·PostScript 이름을 `Catus Landing Sans`·`CatusLandingSans`로 바꿨으며 가변 글꼴의 각 굵기 이름도 같은 규칙을 적용한다. CSS의 `@font-face` 별칭과 파일 이름은 그대로 사용한다. 원본 다운로드: `https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/packages/pretendard/dist/web/variable/woff2/PretendardVariable.woff2`. [해당 버전의 라이선스](https://github.com/orioncactus/pretendard/blob/v1.3.9/LICENSE)를 `fonts/Pretendard-OFL.txt`에 포함했다.

두 글꼴은 랜딩 루트의 HTML·TS·CSS와 `src/` 아래 모든 UTF-8 텍스트 파일에 쓰인 문자, 인쇄 가능한 ASCII(`U+0020–007E`), Latin-1(`U+00A0–00FF`), 한글 자모(`U+1100–11FF`, `U+3130–318F`, `U+A960–A97F`, `U+D7B0–D7FF`) 중 원본이 지원하는 글리프를 유지한다. HTML 엔티티도 실제 문자로 읽는다. 재생성할 때 기존 WOFF2의 지원 문자도 보존하므로 문구를 지워도 기존 문자 지원은 줄어들지 않는다. `scripts/subset-fonts.py`가 생성 결과의 cmap을 원본과 대조하며, 문자 수·글리프 수·용량을 출력한다.

원본부터 지원하지 않던 장식 기호(`✳`, `⤵` 등)는 CSS에 지정된 다음 글꼴 또는 시스템 글꼴로 표시된다. 새 문구를 추가하면 아래 명령으로 서브셋을 갱신해야 한 문장 안에 시스템 글꼴이 섞이지 않는다. 앱 원본 글꼴은 수정하지 않는다.

### 문구 변경 후 글꼴 갱신

저장소 루트에서 실행한다. 가상환경은 처음 한 번 만들고, 이후에는 재생성·검사 명령만 실행한다.

```sh
python3 -m venv /tmp/catus-fonts-env
/tmp/catus-fonts-env/bin/python -m pip install 'fonttools[woff]==4.62.1' 'Brotli==1.2.0'
/tmp/catus-fonts-env/bin/python app/landing/scripts/subset-fonts.py --download --pretendard-source /tmp/catus-pretendard-full.woff2
/tmp/catus-fonts-env/bin/python app/landing/scripts/subset-fonts.py --check --pretendard-source /tmp/catus-pretendard-full.woff2
```

`--download`는 지정한 원본이 없을 때만 위의 고정된 v1.3.9 URL을 사용한다. 이미 내려받은 원본은 `--pretendard-source`로 지정할 수 있다. `--check`는 글꼴을 수정하지 않으며 현재 소스·기본 범위에서 원본이 지원하지만 배포 글꼴에 빠진 문자가 있으면 해당 문자와 코드 포인트를 출력하고 종료 코드 1을 반환한다. 원본부터 지원하지 않는 문자는 실패로 처리하지 않는다. 생성 시 원본 타임스탬프를 유지하므로 같은 소스·원본·기존 문자 집합·도구 버전으로 재실행하면 동일한 파일이 나온다.

글꼴을 재배포할 때 위 저작권 고지와 라이선스를 함께 유지한다. 페이지는 이 폴더의 글꼴을 직접 제공하므로 외부 글꼴 CDN에 방문자 요청을 보내지 않는다.
