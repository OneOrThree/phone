"""섬 테마 겨울 연출 재료를 미리 굽는다 — 앱이 RN 이미지 + 네이티브 드라이버 opacity·transform 만으로 그리게 한다.

코덱스 그림을 자르기·크기 조정·알파 정리·합성만 한다(새로 그리거나 색을 바꾸지 않는다).

- 빛 그림(검정 바탕 RGB, 원래 더하기 합성용) -> 알파 정리: a = max(r,g,b), 색 = rgb / a. 보통 합성(src-over)으로 얹으면
  "빛 + 바탕 × (1 − a)" 가 되어 RN 뷰 단에서 블렌드 모드 없이(안드로이드 API 26–28 포함) 더하기 합성에 가깝게 보인다.
  - ``baked/glow-<kind>.png``: 소품 밤 빛(props/<kind>/glow.png).
  - ``baked/twinkle-<g>.png`` (g = 0..GROUPS-1): 전구가 있는 소품(props/<kind>/bulbs.json)의 전구 i (i % GROUPS == g) 둘레
    (반지름 max(3r, 2) 지도 px) 를 빛 그림에서 잘라 모은 층. 시안 twinkle 의 전구별 박자를 묶음 박자로 줄였다.
  - ``baked/twinkle-sparkle-<g>.png``: 같은 묶음의 짝수 번째 전구(시안 i % 2 == 0) 자리에 4갈래 반짝임(effects/sparkle.png,
    SPARKLE_MAP 지도 px)을 얹은 층.
  - ``baked/twinkle-star.png``: 별 둘레(반지름 1.6r).
  - ``baked/merchant-glow-{idle,walk-<i>}.png``: 방문 상인 프레임별 빛(npc/glow-*.png)에서 뿔 전구 둘레(max(3r, 3))만.
  - ``baked/sleigh-glow-<i>.png``: 썰매 코 빛(effects/sleigh/glow-<i>.png) 전체.
- 눈 판 ``baked/snow-<layer>.png``: 코덱스 눈송이 6장(effects/snow-<k>.png)을 SNOW_SHEET 지도 px 정사각 판에 흩어 놓는다.
  위아래·좌우로 이어 붙어도 끊기지 않게 가장자리를 넘는 눈송이는 반대편에도 그린다. 겹(먼·중간·가까운)마다 크기·속도가
  다르다(시안 drawSnow 의 9~22px · 14~40px/s 를 세 겹으로 나눔, 밀도도 시안과 같다).
- ``baked/index.ts``: 위 그림의 정적 require 와 눈 판 크기·속도(팩 index.ts 가 그대로 넣는다).
- 결정적: 같은 입력이면 같은 바이트(고정 시드, PNG 메타데이터 없음).

사용법:
  python3 scripts/build-theme-effects.py --theme christmas   # 그 테마의 baked/ 생성
  python3 scripts/build-theme-effects.py --check             # 모든 테마를 임시 경로에 만들어 비교, 다르면 exit 1

의존성: ``python3 -m pip install -r scripts/requirements-tile-atlas.txt``
"""
import argparse
import json
import random
import re
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

APP = Path(__file__).resolve().parents[1]
PACKS = APP / "src/assets/ota/themes"
GROUPS = 3
SPARKLE_MAP = 26  # 시안 twinkle 의 밤 반짝임 최대 크기(지도 px)
SNOW_SHEET = 512  # 눈 판 한 변(지도 px)
SNOW_SCALE = 1.5  # 눈 판 해상도 = 지도 px × 이 값(눈송이는 흐려도 되는 그림이라 메모리를 아낀다)
# 겹: (이름, 눈송이 크기 범위 지도 px, 내리는 속도 지도 px/초, 판 하나의 눈송이 수, 시드)
SNOW_LAYERS = [
    ("far", (9, 13), 18, 5, 11),
    ("mid", (13, 17), 26, 5, 23),
    ("near", (17, 22), 35, 5, 37),
]


def to_alpha(rgb):
    """검정 바탕 빛(RGB) -> RGBA. a = max(r,g,b), 색 = rgb / a (a = 0 이면 투명)."""
    c = np.asarray(rgb.convert("RGB"), dtype=np.float64) / 255.0
    a = c.max(axis=2)
    safe = np.where(a > 0, a, 1.0)[..., None]
    out = np.zeros(c.shape[:2] + (4,), np.uint8)
    out[..., :3] = np.clip(np.round(c / safe * 255.0), 0, 255).astype(np.uint8)
    out[..., 3] = np.round(a * 255.0).astype(np.uint8)
    out[a == 0] = 0
    return Image.fromarray(out, "RGBA")


def crops(glow, bulbs, scale, radius):
    """빛 그림에서 전구 둘레 원만 남긴다(나머지는 검정). bulbs = [x, y, r] 지도 px, 상자 왼쪽 위 기준.
    시안은 정사각으로 잘랐는데, 알파로 정리하면 둘레의 옅은 빛이 네모 가장자리로 보여서 원 가장자리 30% 를 부드럽게 줄인다."""
    src = np.asarray(glow.convert("RGB"), dtype=np.float64)
    h, w = src.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w] + 0.5
    keep = np.zeros((h, w))
    for x, y, r in bulbs:
        R = radius(r) * scale
        d = np.hypot(xx - x * scale, yy - y * scale)
        keep = np.maximum(keep, np.clip((R - d) / (0.3 * R), 0, 1))
    return Image.fromarray(np.round(src * keep[..., None]).astype(np.uint8), "RGB")


def save(im, path):
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, format="PNG", optimize=True)


def snow_sheet(flakes, size_range, count, seed):
    """눈송이를 흩어 놓은 이음매 없는 판(RGBA)."""
    px = round(SNOW_SHEET * SNOW_SCALE)
    sheet = Image.new("RGBA", (px, px), (0, 0, 0, 0))
    rng = random.Random(seed)
    for _ in range(count):
        flake = flakes[rng.randrange(len(flakes))]
        size = round(rng.uniform(*size_range) * SNOW_SCALE)
        im = flake.resize((size, size), Image.Resampling.LANCZOS)
        cx, cy = rng.uniform(0, px), rng.uniform(0, px)
        for dx in (-px, 0, px):
            for dy in (-px, 0, px):
                x, y = round(cx + dx - size / 2), round(cy + dy - size / 2)
                if x + size > 0 and y + size > 0 and x < px and y < px:
                    layer = Image.new("RGBA", (px, px), (0, 0, 0, 0))
                    layer.paste(im, (x, y))
                    sheet = Image.alpha_composite(sheet, layer)
    return sheet


def build(theme, out):
    pack = PACKS / theme
    manifest = json.loads((pack / "manifest.json").read_text())
    scale = manifest["scale"]
    files = []  # (index.ts 키 경로, 파일 이름)

    def put(im, name):
        save(im, out / name)
        files.append(name)

    glow_kinds = sorted(p.parent.name for p in (pack / "props").glob("*/glow.png"))
    for kind in glow_kinds:
        put(to_alpha(Image.open(pack / "props" / kind / "glow.png")), f"glow-{kind}.png")

    twinkle = next(iter(sorted((pack / "props").glob("*/bulbs.json"))), None)
    twinkle_kind = None
    if twinkle:
        twinkle_kind = twinkle.parent.name
        data = json.loads(twinkle.read_text())
        glow = Image.open(twinkle.parent / "glow.png")
        sparkle = to_alpha(Image.open(pack / "effects/sparkle.png"))
        S = round(SPARKLE_MAP * scale)
        sparkle = sparkle.resize((S, S), Image.Resampling.LANCZOS)
        for g in range(GROUPS):
            group = [b for i, b in enumerate(data["bulbs"]) if i % GROUPS == g]
            put(to_alpha(crops(glow, group, scale, lambda r: max(r * 3, 2))), f"twinkle-{g}.png")
            layer = Image.new("RGBA", glow.size, (0, 0, 0, 0))
            for i, (x, y, _r) in enumerate(data["bulbs"]):
                if i % GROUPS != g or i % 2:
                    continue
                one = Image.new("RGBA", glow.size, (0, 0, 0, 0))
                one.paste(sparkle, (round(x * scale - S / 2), round(y * scale - S / 2)))
                layer = Image.alpha_composite(layer, one)
            put(layer, f"twinkle-sparkle-{g}.png")
        if data.get("star"):
            put(to_alpha(crops(glow, [data["star"]], scale, lambda r: r * 1.6)), "twinkle-star.png")

    npc = pack / "npc/bulbs.json"
    merchant_frames = 0
    if npc.exists():
        data = json.loads(npc.read_text())
        radius = lambda r: max(r * 3, 3)  # noqa: E731 — 시안 rudGlow: max(r·3, 6) (192 캔버스) = 3 지도 px
        put(to_alpha(crops(Image.open(pack / "npc/glow-idle.png"), data["idle"], scale, radius)), "merchant-glow-idle.png")
        for i, bulbs in enumerate(data["walk"]):
            put(
                to_alpha(crops(Image.open(pack / f"npc/glow-walk-{i}.png"), bulbs, scale, radius)),
                f"merchant-glow-walk-{i}.png",
            )
        merchant_frames = len(data["walk"])

    sleigh = sorted((pack / "effects/sleigh").glob("glow-*.png"))
    for i in range(len(sleigh)):
        put(to_alpha(Image.open(pack / f"effects/sleigh/glow-{i}.png")), f"sleigh-glow-{i}.png")

    flakes = [Image.open(p).convert("RGBA") for p in sorted((pack / "effects").glob("snow-*.png"))]
    snow = []
    if flakes:
        for name, size_range, speed, count, seed in SNOW_LAYERS:
            put(snow_sheet(flakes, size_range, count, seed), f"snow-{name}.png")
            snow.append((name, speed))

    req = lambda name: f"require('./{name}')"  # noqa: E731
    lines = [
        "// 생성물 — scripts/build-theme-effects.py 가 만든다. 손으로 고치지 말고 스크립트를 다시 돌린다.",
        "import type { ThemeBakedEffects } from '../../types';",
        "",
        "const baked: ThemeBakedEffects = {",
        "  propGlow: {",
        *[f"    {ts_key(k)}: {req(f'glow-{k}.png')}," for k in glow_kinds],
        "  },",
    ]
    if twinkle_kind:
        lines += [
            "  twinkle: {",
            f"    kind: '{twinkle_kind}',",
            "    groups: [",
            *[
                f"      {{ glow: {req(f'twinkle-{g}.png')}, sparkle: {req(f'twinkle-sparkle-{g}.png')} }},"
                for g in range(GROUPS)
            ],
            "    ],",
            f"    star: {req('twinkle-star.png') if (out / 'twinkle-star.png').exists() else 'null'},",
            "  },",
        ]
    else:
        lines.append("  twinkle: null,")
    if merchant_frames:
        lines += [
            "  merchantGlow: {",
            f"    idle: {req('merchant-glow-idle.png')},",
            "    walk: [",
            *[f"      {req(f'merchant-glow-walk-{i}.png')}," for i in range(merchant_frames)],
            "    ],",
            "  },",
        ]
    else:
        lines.append("  merchantGlow: null,")
    if sleigh:
        lines += [
            "  sleighGlow: [",
            *[f"    {req(f'sleigh-glow-{i}.png')}," for i in range(len(sleigh))],
            "  ],",
        ]
    else:
        lines.append("  sleighGlow: null,")
    lines += [
        "  snow: [",
        *[
            f"    {{ image: {req(f'snow-{name}.png')}, size: {SNOW_SHEET}, speed: {speed} }},"
            for name, speed in snow
        ],
        "  ],",
        "};",
        "",
        "export default baked;",
        "",
    ]
    (out / "index.ts").write_text("\n".join(lines))
    return files + ["index.ts"]


def ts_key(k):
    """prettier quoteProps 'as-needed' 와 같은 모양 — 식별자면 따옴표 없이."""
    return k if re.fullmatch(r"[A-Za-z_$][\w$]*", k) else f"'{k}'"


def themes():
    return sorted(p.parent.name for p in PACKS.glob("*/manifest.json"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--theme")
    args = ap.parse_args()
    ids = [args.theme] if args.theme else themes()
    if not args.check:
        for theme in ids:
            out = PACKS / theme / "baked"
            for old in out.glob("*"):
                old.unlink()
            build(theme, out)
        return
    bad = []
    with tempfile.TemporaryDirectory() as tmp:
        for theme in ids:
            names = build(theme, Path(tmp) / theme)
            have = sorted(p.name for p in (PACKS / theme / "baked").glob("*"))
            if have != sorted(names):
                bad.append(f"{theme}/baked 파일 목록")
            for name in names:
                a, b = PACKS / theme / "baked" / name, Path(tmp) / theme / name
                if not a.exists():
                    continue
                same = (
                    a.read_bytes() == b.read_bytes()
                    if name.endswith(".ts")
                    else np.array_equal(np.asarray(Image.open(a)), np.asarray(Image.open(b)))
                )
                if not same:
                    bad.append(f"{theme}/baked/{name}")
    if bad:
        print("테마 연출 재료가 최신이 아님: " + ", ".join(bad) + " (npm run gen:theme-effects)", file=sys.stderr)
        sys.exit(1)
    print("theme-effects 산출물이 최신이다")


if __name__ == "__main__":
    main()
