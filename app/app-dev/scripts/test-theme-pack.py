"""섬 테마 팩 픽셀 검사 (requirements-tile-atlas.txt 환경).

- 해안선: 테마 홈 아틀라스의 알파 == v1 아틀라스 알파(같은 생성기·같은 해안선이면 픽셀 하나까지 같다),
  집중섬 땅 알파 == 원래 ocean/focus-day.png 알파.
- 홈 소품: 그림 바닥(불투명 맨 아래 줄)이 섬 땅 위(알파 255)에 있고, 불투명 픽셀이 건물 그림(placement.json rect 에 놓은
  테마 겨울판 모든 프레임 + 우체통은 앱처럼 24px 위 자리까지)과 한 픽셀도 겹치지 않는다.
- 집중섬 소품: 그림 바닥이 땅 위(알파 255)이고 물 칸(constants/fishing-island.json 의 '0')이 아니다.

구조 검사(등록·크기·문구 키)는 src/assets/ota/themes/index.test.ts(jest)에 있다.
실행: python3 scripts/test-theme-pack.py
"""
import json
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

APP = Path(__file__).resolve().parents[1]
ASSETS = APP / "src/assets"
PACKS = ASSETS / "ota/themes"
OCEAN = ASSETS / "backgrounds/island/ocean"
VISIBLE = 32  # 이 알파 이상을 "보이는 픽셀"로 본다
# 앱 타일 섬은 우체통을 placement.json 자리보다 24px 위에 그린다(tileFacilities.ts TILE_MAILBOX_Y_OFFSET).
MAIL_Y_OFFSET = -24
# 축음기는 모닥불 위로 옮겨 그린다(tileFacilities.ts TILE_GRAM_OFFSET). 옛 자리와 새 자리 둘 다 소품이 가리면 안 된다.
GRAM_OFFSET = (99, -81)
# placement.json id -> (앱 건물 id = 테마 buildings/<id>/, 기본 레이어 backgrounds/island/layers/day/<파일>)
PLACEMENT_IDS = {
    "town-hall": ("hall", "hall.png"),
    "noticeboard": ("board", "notice-board.png"),
    "gramophone": ("gram", "gramophone.png"),
    "library": ("library", "library.png"),
    "mailbox": ("mail", "mailbox.png"),
    "observatory": ("tower", "observatory.png"),
    "shop": ("shop", "shop.png"),
}


def alpha(path):
    return np.asarray(Image.open(path).convert("RGBA"))[..., 3]


def packs():
    return sorted(p.parent for p in PACKS.glob("*/manifest.json"))


def prop_alpha(pack, place):
    """배치 한 칸을 지도 위에 그렸을 때의 보이는 픽셀(낮·밤 합집합) 마스크와 그 바닥 줄 좌표."""
    mask = np.zeros((1024, 1536), bool)
    x0, y0 = round(place["x"] - place["w"] / 2), round(place["y"] - place["h"])
    for time in ("day", "night"):
        im = Image.open(pack / f"props/{place['kind']}/{time}.png").convert("RGBa")
        a = np.asarray(im.resize((place["w"], place["h"]), Image.Resampling.LANCZOS).convert("RGBA"))[..., 3]
        mask[y0 : y0 + place["h"], x0 : x0 + place["w"]] |= a >= VISIBLE
    ys, xs = np.nonzero(mask)
    bottom = ys.max()
    return mask, [(int(x), int(bottom)) for x in xs[ys == bottom]]


def building_mask(pack):
    """건물 그림 보이는 픽셀 — 테마 겨울판이 있으면 그 모든 프레임, 없으면 기본 레이어."""
    placement = json.loads((ASSETS / "backgrounds/island/placement.json").read_text())
    mask = np.zeros((1024, 1536), bool)
    for asset in placement["assets"]:
        bid, layer = PLACEMENT_IDS[asset["id"]]
        x, y, w, h = asset["rect"]
        frames = sorted((pack / "buildings" / bid).glob("*.png"))
        crops = [alpha(f) for f in frames] or [alpha(ASSETS / "backgrounds/island/layers/day" / layer)[y : y + h, x : x + w]]
        shifts = {"mail": [(0, 0), (0, MAIL_Y_OFFSET)], "gram": [(0, 0), GRAM_OFFSET]}.get(bid, [(0, 0)])
        for dx, dy in shifts:
            for a in crops:
                density, extra = divmod(a.shape[0], h)
                assert density >= 1 and extra == 0 and a.shape[1] == w * density, (bid, a.shape)
                if density > 1:
                    a = np.asarray(Image.fromarray(a).resize((w, h), Image.Resampling.LANCZOS))
                mask[y + dy : y + dy + h, x + dx : x + dx + w] |= a >= VISIBLE
    return mask


class ThemePackTest(unittest.TestCase):
    def test_packs_exist(self):
        self.assertTrue(packs(), f"{PACKS} 에 manifest.json 이 있는 테마가 없다")

    def test_home_coastline_matches_v1(self):
        for pack in packs():
            for time, v1 in (("day", "tileset@2x.png"), ("night", "tileset-night@2x.png")):
                with self.subTest(pack=pack.name, time=time):
                    got = alpha(pack / f"home/atlas-{time}.png")
                    want = alpha(ASSETS / f"village-world/v1/{v1}")
                    self.assertEqual(got.shape, want.shape)
                    self.assertEqual(int((got != want).sum()), 0, "해안선(알파)이 기본 지도와 다르다")

    def test_transition_stages_coastline_matches_home(self):
        """전환 중간 단계 섬은 기본 홈 섬과 해안선(알파)이 픽셀 하나까지 같다 — 덮개로 얹어도 바다와 어긋나지 않게."""
        for pack in packs():
            for f in sorted((pack / "transition").glob("stage*-*.*")):
                time = f.stem.split("-")[1]
                with self.subTest(pack=pack.name, file=f.name):
                    got, want = alpha(f), alpha(OCEAN / f"home-{time}.png")
                    self.assertEqual(got.shape, want.shape)
                    self.assertEqual(int((got != want).sum()), 0, "해안선(알파)이 기본 홈 섬과 다르다")

    def test_focus_coastline_matches_original(self):
        for pack in packs():
            if not (pack / "focus/day.png").exists():
                continue
            with self.subTest(pack=pack.name):
                self.assertTrue(np.array_equal(alpha(pack / "focus/day.png"), alpha(OCEAN / "focus-day.png")))

    def test_home_props_stand_on_land_and_clear_buildings(self):
        for pack in packs():
            land = alpha(OCEAN / "home-day.png")
            buildings = building_mask(pack)
            for place in json.loads((pack / "layout.home.json").read_text())["props"]:
                with self.subTest(pack=pack.name, kind=place["kind"], at=(place["x"], place["y"])):
                    mask, foot = prop_alpha(pack, place)
                    self.assertTrue(all(land[y, x] == 255 for x, y in foot), "그림 바닥이 바다·해안 띠 위에 있다")
                    self.assertEqual(int((mask & buildings).sum()), 0, "건물 그림과 겹친다")

    def test_focus_props_stand_on_dry_land(self):
        grid = json.loads((APP / "src/constants/fishing-island.json").read_text())
        for pack in packs():
            path = pack / "layout.focus.json"
            if not path.exists():
                continue
            land = alpha(OCEAN / "focus-day.png")
            for place in json.loads(path.read_text())["props"]:
                with self.subTest(pack=pack.name, kind=place["kind"], at=(place["x"], place["y"])):
                    _, foot = prop_alpha(pack, place)
                    for x, y in foot:
                        cell = grid["cells"][int(y / 1024 * grid["rows"]) * grid["cols"] + int(x / 1536 * grid["cols"])]
                        self.assertEqual(land[y, x], 255, "그림 바닥이 바다 위에 있다")
                        self.assertNotEqual(cell, "0", "그림 바닥이 물 칸(연못·개울)에 있다")


if __name__ == "__main__":
    unittest.main()
