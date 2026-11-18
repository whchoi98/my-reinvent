"""Builds the two small mono fonts the site serves from the D2Coding originals.

The site uses the mono face only for session codes, times and numbers, so the fonts keep
Basic Latin and a few marks. D2Coding is a reserved font name (SIL OFL 1.1), so the
modified files carry the family name "RI Mono".

Usage:
    uv run --with fonttools --with brotli python tools/fonts/subset_d2coding.py <source dir> web/app/fonts

<source dir> holds D2Coding.ttf and D2CodingBold.ttf (npm package @kfonts/d2coding, folder src/).
"""
from __future__ import annotations

import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

FAMILY = "RI Mono"
UNICODES = [*range(0x20, 0x7F), 0xA0, 0x2013, 0x2026]
FACES = (("D2Coding.ttf", "ri-mono-400.woff2", "Regular"), ("D2CodingBold.ttf", "ri-mono-700.woff2", "Bold"))
KEPT_NAMES = (0, 13, 14)  # copyright, license, license URL


def build(source: Path, target: Path, style: str) -> None:
    font = TTFont(source)
    options = subset.Options()
    options.layout_features = []
    options.name_IDs = ["*"]
    options.notdef_outline = True
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=UNICODES)
    subsetter.subset(font)

    names = font["name"]
    names.names = [record for record in names.names if record.nameID in KEPT_NAMES]
    for name_id, value in ((1, FAMILY), (2, style), (4, f"{FAMILY} {style}"), (6, f"RIMono-{style}")):
        names.setName(value, name_id, 3, 1, 0x409)

    font.flavor = "woff2"
    font.save(target)


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    source_dir, target_dir = Path(sys.argv[1]), Path(sys.argv[2])
    target_dir.mkdir(parents=True, exist_ok=True)
    for source, target, style in FACES:
        build(source_dir / source, target_dir / target, style)
        print(f"{target}: {(target_dir / target).stat().st_size} bytes")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
