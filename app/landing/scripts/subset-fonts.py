#!/usr/bin/env python3
"""랜딩 문구를 기준으로 자체 호스팅 글꼴을 갱신하거나 누락 문자를 검사한다."""

from __future__ import annotations

import argparse
import html
import io
from pathlib import Path
import sys
import tempfile
from urllib.request import urlopen

try:
    import brotli  # noqa: F401 — WOFF2 읽기·쓰기에 필요한 선택 의존성 확인
    from fontTools import subset
    from fontTools.ttLib import TTFont
except ImportError:
    sys.exit('글꼴 도구가 필요합니다: python -m pip install "fonttools[woff]==4.62.1" "Brotli==1.2.0"')


LANDING = Path(__file__).resolve().parents[1]
FONT_DIR = LANDING / "public/assets/fonts"
PRETENDARD_URL = (
    "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/"
    "packages/pretendard/dist/web/variable/woff2/PretendardVariable.woff2"
)
BASE_RANGES = (
    (0x0020, 0x007E),
    (0x00A0, 0x00FF),
    (0x1100, 0x11FF),
    (0x3130, 0x318F),
    (0xA960, 0xA97F),
    (0xD7B0, 0xD7FF),
)


def collect_characters() -> tuple[set[int], int]:
    paths = {path for path in (LANDING / "src").rglob("*") if path.is_file()}
    for extension in ("html", "ts", "css"):
        paths.update(LANDING.glob(f"*.{extension}"))
    characters = {code for start, end in BASE_RANGES for code in range(start, end + 1)}
    count = 0
    for path in sorted(paths):
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # src에 추가된 이미지 등 바이너리는 문구가 아니다.
        characters.update(map(ord, html.unescape(text)))
        count += 1
    return characters, count


def supported_characters(font: TTFont) -> set[int]:
    return {code for table in font["cmap"].tables if table.isUnicode() for code in table.cmap}


def rename_pretendard(font: TTFont) -> None:
    # 수정본의 내부 이름에는 원본의 Reserved Font Name을 쓰지 않는다.
    names = {
        1: "Catus Landing Sans",
        3: "CatusLandingSans-1.3.9-LandingSubset",
        4: "Catus Landing Sans",
        6: "CatusLandingSansVariable-Regular",
        16: "Catus Landing Sans",
        25: "CatusLandingSans",
    }
    for instance in font["fvar"].instances:
        if instance.postscriptNameID == 0xFFFF:
            continue
        subfamily = font["name"].getDebugName(instance.subfamilyNameID) or "Regular"
        suffix = "".join(char for char in subfamily if char.isascii() and char.isalnum())
        names[instance.postscriptNameID] = f"CatusLandingSansVariable-{suffix}"
    for record in font["name"].names:
        if record.nameID in names:
            record.string = names[record.nameID].encode(record.getEncoding())


def describe_missing(characters: set[int]) -> str:
    return ", ".join(f"U+{code:04X} {chr(code)!r}" for code in sorted(characters))


def inspect_or_generate(
    source: Path, output: Path, characters: set[int], check: bool, rename: bool = False
) -> tuple[bytes | None, bool]:
    with TTFont(source, recalcTimestamp=False) as font:
        original_characters = supported_characters(font)
        required = characters & original_characters
        existing_characters: set[int] = set()
        if output.exists():
            with TTFont(output) as existing:
                existing_characters = supported_characters(existing)
        if check:
            missing = required - existing_characters
            if missing:
                print(f"누락: {output.name}: {describe_missing(missing)}", file=sys.stderr)
                return None, False
            print(f"통과: {output.name}: 소스·기본 범위의 원본 지원 문자 {len(required)}개 모두 포함")
            return None, True

        # 이전 문구가 없어져도 이미 제공하던 문자 지원은 줄이지 않는다.
        required |= existing_characters & original_characters
        options = subset.Options()
        options.name_IDs = ["*"]
        options.name_languages = ["*"]
        options.name_legacy = True
        options.layout_features = ["*"]
        subsetter = subset.Subsetter(options=options)
        subsetter.populate(unicodes=required)
        subsetter.subset(font)
        if rename:
            rename_pretendard(font)
        font.flavor = "woff2"
        buffer = io.BytesIO()
        font.save(buffer)
        payload = buffer.getvalue()

    with TTFont(io.BytesIO(payload)) as generated:
        missing = required - supported_characters(generated)
        if missing:
            raise ValueError(f"{output.name} 생성 결과에 누락 문자: {describe_missing(missing)}")
        print(
            f"생성: {output.name}: {len(supported_characters(generated))}개 문자, "
            f"{len(generated.getGlyphOrder())}개 글리프, {len(payload) / 1024:.1f} KiB"
        )
    return payload, True


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="파일을 바꾸지 않고 현재 소스의 문자 누락 검사")
    parser.add_argument(
        "--pretendard-source",
        type=Path,
        default=Path(tempfile.gettempdir()) / "catus-pretendard-full.woff2",
        help="Pretendard v1.3.9 원본 WOFF2 경로 (기본: 임시 폴더/catus-pretendard-full.woff2)",
    )
    parser.add_argument("--download", action="store_true", help="원본이 없으면 고정된 공식 v1.3.9 URL에서 내려받기")
    args = parser.parse_args()
    if not args.pretendard_source.exists():
        if not args.download:
            parser.error("Pretendard 원본이 없습니다. --pretendard-source 경로 또는 --download를 지정하세요.")
        args.pretendard_source.parent.mkdir(parents=True, exist_ok=True)
        with urlopen(PRETENDARD_URL, timeout=30) as response:
            payload = response.read()
        with TTFont(io.BytesIO(payload)):
            pass  # 잘못된 다운로드로 원본 경로를 만들지 않는다.
        args.pretendard_source.write_bytes(payload)
        print(f"원본 다운로드: {args.pretendard_source}")

    characters, count = collect_characters()
    print(f"문구 수집: {count}개 텍스트 파일")
    fonts = (
        (args.pretendard_source, FONT_DIR / "pretendard-variable.woff2", True),
        (LANDING.parent / "app-dev/src/assets/fonts/gowun-dodum.ttf", FONT_DIR / "gowun-dodum.woff2", False),
    )
    generated_files: list[tuple[Path, bytes]] = []
    valid = True
    for source, output, rename in fonts:
        payload, passed = inspect_or_generate(source, output, characters, args.check, rename)
        valid &= passed
        if payload is not None:
            generated_files.append((output, payload))
    # 두 글꼴 모두 생성·검증한 다음 교체한다.
    for output, payload in generated_files:
        temporary = output.with_suffix(".woff2.tmp")
        temporary.write_bytes(payload)
        temporary.replace(output)
    return 0 if valid else 1


if __name__ == "__main__":
    sys.exit(main())
