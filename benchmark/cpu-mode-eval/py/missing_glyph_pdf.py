"""Writes missing-glyph.pdf: English text whose "=" signs have no usable character code, so the PDF
layout service must recover them by OCR of the page image (missing-character recovery), as in PDFs
with an embedded math font that lacks a ToUnicode mapping.

Each "=" is drawn as two vector strokes. In missing-glyph.pdf the text layer holds the control code
U+0002 there (written in white), as with an embedded math font that lacks a ToUnicode mapping; in
missing-glyph-gap.pdf it holds nothing (a gap with ink), as with a glyph drawn as a path. Only text
written for this check.

python missing_glyph_pdf.py <out dir>
"""
import sys
from pathlib import Path

import pymupdf

LINES = [
    "In the first experiment we set t \x02 200 and a \x02 5 for every parcel.",
    "The learning rate was fixed at r \x02 0.01 during the whole training.",
]


def build(out: Path, control: bool) -> None:
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    font = pymupdf.Font("helv")
    size = 11
    y = 120
    for line in LINES:
        x = 72
        for ch in line:
            width = font.text_length(ch if ch != "\x02" else "=", fontsize=size)
            if ch == "\x02":
                if control:
                    page.insert_text((x, y), ch, fontname="helv", fontsize=size, color=(1, 1, 1))
                for dy in (-4.6, -2.4):
                    page.draw_line((x + 0.8, y + dy), (x + width - 0.8, y + dy), color=(0, 0, 0), width=0.7)
            else:
                page.insert_text((x, y), ch, fontname="helv", fontsize=size)
            x += width
        y += 18
    doc.save(out)
    print(out)


if __name__ == "__main__":
    build(Path(sys.argv[1]) / "missing-glyph.pdf", control=True)
    build(Path(sys.argv[1]) / "missing-glyph-gap.pdf", control=False)
