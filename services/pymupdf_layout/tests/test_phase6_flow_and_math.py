"""Phase 6.1 / 6.2 -- reading-order flow across columns, page numbers left out by position, formula
regions (font-based detection, placeholders, the mathRegions flag) and /layout/formula.

Synthetic PDFs only; the PaddleOCR service is never contacted (httpx is monkeypatched).
"""

import io
from dataclasses import dataclass

import pymupdf
import pytest
from fastapi.testclient import TestClient

import main
import math_regions

W, H = 612.0, 792.0


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    # page 1: two columns of prose, a page number at the bottom
    page = doc.new_page(width=W, height=H)
    left = ["Left column opens the paragraph here", "and the left column carries on further", "until the left column finally ends."]
    right = ["Right column continues the same text", "and the right column carries on again", "until the whole paragraph is done."]
    for k, text in enumerate(left):
        page.insert_text((50, 100 + 14 * k), text, fontname="helv", fontsize=10)
    for k, text in enumerate(right):
        page.insert_text((320, 100 + 14 * k), text, fontname="helv", fontsize=10)
    page.insert_text((300, 760), "2", fontname="helv", fontsize=10)
    # page 2: one prose line with an inline formula set in a math (Symbol) font
    page = doc.new_page(width=W, height=H)
    page.insert_text((50, 100), "Let", fontname="helv", fontsize=10)
    page.insert_text((70, 100), "a", fontname="symb", fontsize=10)
    page.insert_text((80, 100), "be the layer input of the whole network.", fontname="helv", fontsize=10)
    buf = io.BytesIO()
    doc.save(buf)
    doc.close()
    return buf.getvalue()


@pytest.fixture()
def doc_id(client):
    res = client.post("/document/register", files={"file": ("p6.pdf", _pdf_bytes(), "application/pdf")})
    assert res.status_code == 200
    did = res.json()["documentId"]
    yield did
    client.post("/document/close", json={"documentId": did})


def _ep(page, x, y, text, direction):
    return {"pageNumber": page, "xNorm": x / W, "yNorm": y / H, "boundaryText": text, "direction": direction}


def test_left_then_right_column_in_reading_order_without_page_number(client, doc_id):
    res = client.post("/layout/selection", json={
        "documentId": doc_id,
        "start": _ep(1, 52, 97, "Left column opens the paragraph here", "forward"),
        "end": _ep(1, 480, 125, "until the whole paragraph is done.", "backward"),
    })
    assert res.status_code == 200
    text = res.json()["reconstructedText"]
    order = ["Left column opens", "left column carries", "left column finally", "Right column continues", "right column carries", "whole paragraph is done."]
    positions = [text.find(p) for p in order]
    assert all(p >= 0 for p in positions), text
    assert positions == sorted(positions), text
    assert "\n2" not in text and not text.rstrip().endswith("2")


def _select_formula_line(client, doc_id, math):
    body = {
        "documentId": doc_id,
        "start": _ep(2, 51, 97, "Let", "forward"),
        "end": _ep(2, 260, 97, "be the layer input of the whole network.", "backward"),
    }
    if math:
        body["mathRegions"] = True
    return client.post("/layout/selection", json=body)


def test_math_regions_flag_off_keeps_text_unchanged(client, doc_id):
    res = _select_formula_line(client, doc_id, math=False)
    assert res.status_code == 200
    body = res.json()
    # as before Phase 6.2: a one-line, one-block selection is left to the client's own text
    assert body["reconstructedText"] is None
    assert not body.get("mathRegions")


def test_math_regions_flag_on_returns_placeholder_and_region(client, doc_id):
    res = _select_formula_line(client, doc_id, math=True)
    assert res.status_code == 200
    body = res.json()
    regions = body["mathRegions"]
    assert len(regions) == 1
    region = regions[0]
    assert region["placeholder"] in body["reconstructedText"]
    assert region["pageNumber"] == 2 and region["display"] is False
    x0, y0, x1, y1 = region["bbox"]
    assert 0 <= x0 < x1 <= 1 and 0 <= y0 < y1 <= 1
    assert body["reconstructedText"].startswith("Let")
    assert body["reconstructedText"].rstrip().endswith("network.")


def test_layout_formula_posts_region_images_and_keeps_failures(client, doc_id, monkeypatch):
    sent = {}

    class _Resp:
        status_code = 200

        def json(self):
            return {"model": "PP-FormulaNet_plus-M", "formulas": [{"latex": "a", "error": None}]}

    def _fake_post(url, files, timeout):
        sent["url"], sent["n"] = url, len(files)
        assert files[0][1][1].startswith(b"\x89PNG")
        return _Resp()

    monkeypatch.setattr(main.httpx, "post", _fake_post)
    regions = [{"pageNumber": 2, "bbox": [0.1, 0.11, 0.14, 0.13], "display": False}, {"pageNumber": 2, "bbox": [0.1, 0.11, 0.14, 0.13], "display": True}]
    res = client.post("/layout/formula", json={"documentId": doc_id, "regions": regions})
    assert res.status_code == 200
    body = res.json()
    assert sent["url"].endswith("/formula") and sent["n"] == 2
    assert body["results"][0]["latex"] == "a"
    assert body["results"][1]["error"] == "missing_result"  # never silently dropped


def test_layout_formula_unreachable_service_marks_every_region(client, doc_id, monkeypatch):
    def _down(*_a, **_k):
        raise ConnectionError("down")

    monkeypatch.setattr(main.httpx, "post", _down)
    res = client.post("/layout/formula", json={"documentId": doc_id, "regions": [{"pageNumber": 2, "bbox": [0.1, 0.11, 0.14, 0.13], "display": False}]})
    assert res.status_code == 200
    assert res.json()["results"][0]["error"].startswith("formula_service_unreachable")


def test_layout_formula_rejects_bad_page(client, doc_id):
    res = client.post("/layout/formula", json={"documentId": doc_id, "regions": [{"pageNumber": 9, "bbox": [0.1, 0.1, 0.2, 0.2], "display": False}]})
    assert res.status_code == 400


# --- math_regions on hand-made lines -------------------------------------------------------


@dataclass
class _Span:
    text: str
    bbox: tuple
    size: float = 10.0
    font: str = "Times-Roman"


@dataclass
class _Line:
    text: str
    bbox: tuple
    spans: list


def _line(*spans):
    return _Line("".join(s.text for s in spans), (min(s.bbox[0] for s in spans), min(s.bbox[1] for s in spans), max(s.bbox[2] for s in spans), max(s.bbox[3] for s in spans)), list(spans))


def test_inline_formula_region_and_offset_placement():
    # "b" is both a formula and a letter of "bias": only the formula span is replaced
    line = _line(_Span("the bias ", (0.10, 0.10, 0.20, 0.12)), _Span("b", (0.20, 0.10, 0.21, 0.12), font="CMMI10"), _Span(" is added", (0.21, 0.10, 0.30, 0.12)))
    regions = math_regions.find_regions([line], ["full"], cm_text=False)
    assert len(regions) == 1 and not regions[0].display
    texts, applied = math_regions.apply_regions([line], [line.text], regions, first_id=0)
    assert texts[0].split() == ["the", "bias", math_regions.placeholder(0), "is", "added"]
    assert applied[0][0] == 0
    assert math_regions.text_latex([line], regions[0]) == "b"


def test_display_formula_with_equation_number_tag():
    line = _line(_Span("y", (0.40, 0.30, 0.41, 0.32), font="CMMI10"), _Span(" = ", (0.41, 0.30, 0.44, 0.32), font="CMR10"), _Span("x", (0.44, 0.30, 0.45, 0.32), font="CMMI10"), _Span("(3)", (0.85, 0.30, 0.88, 0.32), font="Times-Roman"))
    regions = math_regions.find_regions([line], ["full"], cm_text=False)
    assert len(regions) == 1
    assert regions[0].display and regions[0].tag == "3"
    assert regions[0].bbox[2] < 0.85  # the tag is not part of the formula image


def test_plain_prose_has_no_regions():
    line = _line(_Span("Plain prose without any formula at all.", (0.1, 0.1, 0.5, 0.12)))
    assert math_regions.find_regions([line], ["full"], cm_text=False) == []


def test_page_number_block_only_in_the_margin_band():
    @dataclass
    class _B:
        bbox: tuple
        lines: list

    assert main._is_page_number_block(_B((0.49, 0.95, 0.51, 0.97), [_Line("2", (0, 0, 0, 0), [])]))
    assert not main._is_page_number_block(_B((0.1, 0.40, 0.12, 0.42), [_Line("2", (0, 0, 0, 0), [])]))


# --- Phase 6 confirmation fix: publisher math fonts, unreadable glyphs, gutter pieces --------


def test_symbolic_font_and_unreadable_glyphs_are_math():
    sym = _Span("\u00fe", (0.1, 0.1, 0.11, 0.12), font="AdvP4C4E74")
    ctrl = _Span("\x04", (0.1, 0.1, 0.11, 0.12), font="AdvPSSAB-R")
    word_with_ligature = _Span("classi\ue001cation", (0.1, 0.1, 0.2, 0.12), font="AdvPSSAB-R")
    assert not math_regions.is_math_span(sym, False)
    with math_regions.using_symbolic_fonts(["AdvP4C4E74"]):
        assert math_regions.is_math_span(sym, False)
    assert math_regions.is_math_span(ctrl, False)
    assert not math_regions.is_math_span(word_with_ligature, False)


def test_publisher_fraction_is_one_display_region_with_its_numerator():
    # the BLR formula of the confirmation report: "1" over "1 + exp(-theta ...)" set in fonts with
    # their own encodings; the numerator is a line of its own above the denominator row
    numerator = _line(_Span("1", (0.705, 0.074, 0.712, 0.084), font="AdvPSSAB-R"))
    denominator = _line(
        _Span("1", (0.604, 0.091, 0.611, 0.103), font="AdvPSSAB-R"),
        _Span(" \u00fe", (0.611, 0.091, 0.624, 0.103), font="AdvP4C4E74"),
        _Span(" exp", (0.624, 0.091, 0.65, 0.103), font="AdvPSSAB-R"),
        _Span("\x04", (0.66, 0.091, 0.671, 0.103), font="AdvP4C4E74"),
        _Span("h", (0.671, 0.091, 0.677, 0.103), font="AdvPSMP10"),
        _Span("t", (0.677, 0.094, 0.681, 0.103), size=5.6, font="AdvPS595D"),
        _Span("z", (0.744, 0.091, 0.75, 0.103), font="AdvPS595D"),
        _Span("\u00f0 \u00de;", (0.767, 0.091, 0.788, 0.103), font="AdvP4C4E74"),
    )
    with math_regions.using_symbolic_fonts(["AdvP4C4E74"]):
        regions = math_regions.find_regions([numerator, denominator], ["right", "right"], cm_text=False)
        assert len(regions) == 1 and regions[0].display
        assert regions[0].bbox[1] <= 0.074  # the numerator is inside the image
        assert "?" in regions[0].source_text and "\x04" not in regions[0].source_text
        assert math_regions.text_latex([numerator, denominator], regions[0]) is None


def test_untrusted_encoding_is_never_written_as_latex_from_text():
    line = _line(_Span("Let ", (0.1, 0.1, 0.13, 0.12)), _Span("h", (0.13, 0.1, 0.14, 0.12), font="AdvPSMP10"), _Span(" denote", (0.14, 0.1, 0.2, 0.12)))
    regions = math_regions.find_regions([line], ["full"], cm_text=False)
    assert len(regions) == 1
    assert math_regions.text_latex([line], regions[0]) is None  # "h" prints theta: read the image


def test_small_piece_in_the_gutter_band_never_splits_the_columns():
    assert main._column_of(main.Block(blockId="1:1", bbox=(0.487, 0.64, 0.494, 0.65), lines=[])) == "left"
    assert main._column_of(main.Block(blockId="1:2", bbox=(0.505, 0.64, 0.51, 0.65), lines=[])) == "right"
    assert main._column_of(main.Block(blockId="1:3", bbox=(0.09, 0.03, 0.91, 0.05), lines=[])) == "full"


def test_digit_against_content_in_the_top_band_is_not_a_page_number():
    numerator = main.Block(blockId="3:31", bbox=(0.705, 0.074, 0.712, 0.084), lines=[main.Line(text="1", bbox=(0.705, 0.074, 0.712, 0.084), spans=[])])
    formula = main.Block(blockId="3:32", bbox=(0.604, 0.080, 0.82, 0.105), lines=[main.Line(text="x", bbox=(0.604, 0.08, 0.82, 0.105), spans=[])])
    page = main.PageBlocks(pageNumber=3, width=600, height=800, blocks=[numerator, formula])
    assert main._is_page_number_block(numerator)  # by text and position alone
    assert not main._is_page_number_block(numerator, page)  # but it sits on the formula


def test_unreadable_glyph_becomes_a_formula_region_instead_of_failing():
    collector = main._MathCollector()
    token = main._math_collector.set(collector)
    try:
        line = main.Line(text="a b", bbox=(0.1, 0.1, 0.3, 0.12), spans=[])
        page = main.PageBlocks(pageNumber=1, width=600, height=800, blocks=[])
        placeholder = main._unreadable_glyph_region(1, page, (0.15, 0.1, 0.16, 0.12), [line])
    finally:
        main._math_collector.reset(token)
    assert placeholder == math_regions.placeholder(0)
    assert collector.regions[0].sourceText == "?" and not collector.regions[0].display
    # without a math-aware request the old behaviour (422) is kept
    assert main._unreadable_glyph_region(1, page, (0.15, 0.1, 0.16, 0.12), [line]) is None


def test_declared_symbolic_text_fonts_are_not_formula_fonts():
    # pdfTeX declares every embedded Type 1 font Symbolic, the body's as well
    def span(text, font):
        return main.Span(text=text, bbox=(0.1, 0.1, 0.2, 0.12), size=10.0, font=font)
    prose = [span("The function represents the remaining mapping to be fitted " * 4, "NimbusRomNo9L-Regu")]
    italic = [span("fewer", "NimbusRomNo9L-ReguItal"), span("e.g", "NimbusRomNo9L-ReguItal")]
    math = [span("x", "CMMI10"), span("(", "CMR10"), span("\u00fe", "ABCDEF+AdvP4C4E74")]
    block = main.Block(blockId="1:0", bbox=(0.1, 0.1, 0.9, 0.5), lines=[main.Line(text="", bbox=(0.1, 0.1, 0.9, 0.12), spans=prose + italic + math)])
    fonts = main._formula_fonts_among(["NimbusRomNo9L-Regu", "NimbusRomNo9L-ReguItal", "CMMI10", "CMR10", "AdvP4C4E74"], [block])
    assert fonts == ["AdvP4C4E74", "CMMI10", "CMR10"]


def test_partial_line_search_ignores_whitespace_differences():
    assert math_regions._find_standalone("Let f (θ) be a noisy objec-", "f(θ)") == (4, 9)
    assert math_regions._find_standalone("the bias b is", "b") == (9, 10)  # never inside "bias"


def test_gap_between_two_math_spans_is_part_of_the_formula():
    f = main.Span(text="f", bbox=(0.669, 0.565, 0.677, 0.58), size=9.7, font="CMMI10")
    paren = main.Span(text="(", bbox=(0.679, 0.565, 0.685, 0.58), size=9.7, font="CMR10")
    word = main.Span(text="Let", bbox=(0.641, 0.565, 0.663, 0.58), size=9.7, font="NimbusRomNo9L-Regu")
    line = main.Line(text="Let f(", bbox=(0.641, 0.565, 0.685, 0.58), spans=[word, f, paren])
    page = main.PageBlocks(pageNumber=2, width=612, height=792, blocks=[main.Block(blockId="2:0", bbox=line.bbox, lines=[line])], symbolicFonts=["CMMI10", "CMR10"])
    assert main._gap_between_math_spans(page, (0.677, 0.565, 0.679, 0.58), [line])
    assert not main._gap_between_math_spans(page, (0.663, 0.565, 0.669, 0.58), [line])
