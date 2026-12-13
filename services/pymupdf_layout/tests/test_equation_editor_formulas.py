"""Formulas written by an equation editor (MathType / Word) and publisher typesetting: variables in the
body's italic text font, only the symbols in a symbol font, the formula split into many small lines in
no reading order, sub- / superscripts as smaller spans of the text font.

  - a display formula whose variable names are short italic text-font tokens is one display region;
  - a selection reaching only part of such a formula (ending at the subscript of its last term) still
    yields the whole formula, without its pieces left in the text;
  - an endpoint inside a display formula never jumps to a neighbouring prose line;
  - inline formulas of the text font with scripts become LaTeX written from the PDF's characters, and
    citation / footnote marks, units and nested scripts are left alone.

Synthetic PDFs and hand-made lines only (original text); the PaddleOCR service is never contacted.
"""

import io
from dataclasses import dataclass

import pymupdf
import pytest
from fastapi.testclient import TestClient

import main
import math_regions

W, H = 612.0, 792.0


@dataclass
class _Span:
    text: str
    bbox: tuple
    size: float = 12.0
    font: str = "TimesNewRomanPSMT"


@dataclass
class _Line:
    text: str
    bbox: tuple
    spans: list


def _line(*spans):
    return _Line("".join(s.text for s in spans), (min(s.bbox[0] for s in spans), min(s.bbox[1] for s in spans), max(s.bbox[2] for s in spans), max(s.bbox[3] for s in spans)), list(spans))


IT, RM, SYM = "TimesNewRomanPS-ItalicMT", "TimesNewRomanPSMT", "SymbolMT"


# --- display rows -------------------------------------------------------------------------------


def test_short_italic_variable_names_do_not_count_as_prose_words():
    # "Q(AB | u) = q(u | AB) + w for k" : only "=" and "+" are in a symbol font
    row = _line(
        _Span("Q", (0.30, 0.40, 0.31, 0.42), font=IT), _Span("(", (0.31, 0.40, 0.315, 0.42), font=RM), _Span("AB", (0.315, 0.40, 0.33, 0.42), font=IT),
        _Span("|", (0.33, 0.40, 0.333, 0.42), font=RM), _Span("u", (0.333, 0.40, 0.34, 0.42), font=IT), _Span(")", (0.34, 0.40, 0.345, 0.42), font=RM),
        _Span("", (0.35, 0.40, 0.36, 0.42), font=SYM), _Span("q", (0.37, 0.40, 0.375, 0.42), font=IT), _Span("(", (0.375, 0.40, 0.38, 0.42), font=RM),
        _Span("u", (0.38, 0.40, 0.385, 0.42), font=IT), _Span("|", (0.385, 0.40, 0.388, 0.42), font=RM), _Span("AB", (0.388, 0.40, 0.40, 0.42), font=IT),
        _Span(")", (0.40, 0.40, 0.405, 0.42), font=RM), _Span("", (0.41, 0.40, 0.42, 0.42), font=SYM), _Span("w", (0.42, 0.40, 0.43, 0.42), font=IT),
        _Span("for", (0.45, 0.40, 0.47, 0.42), font=IT), _Span("k", (0.475, 0.40, 0.48, 0.42), font=IT),
    )
    regions = math_regions.find_regions([row], ["full"], cm_text=False)
    assert len(regions) == 1 and regions[0].display


def test_italic_prose_with_a_symbol_is_not_a_display_formula():
    row = _line(_Span("The ", (0.1, 0.4, 0.13, 0.42), font=RM), _Span("estimated", (0.13, 0.4, 0.2, 0.42), font=IT), _Span(" value  high", (0.2, 0.4, 0.3, 0.42), font=SYM))
    prose = _line(_Span("an ", (0.1, 0.5, 0.12, 0.52), font=IT), _Span("emphasised", (0.12, 0.5, 0.2, 0.52), font=IT), _Span(" word  x", (0.2, 0.5, 0.25, 0.52), font=RM))
    for line in (row, prose):
        assert not any(r.display for r in math_regions.find_regions([line], ["full"], cm_text=False))


# --- inline formulas with scripts in the text font ---------------------------------------------


def test_subscript_of_an_italic_token_becomes_latex():
    line = _line(
        _Span("Defining ", (0.10, 0.50, 0.18, 0.52), font=RM), _Span("Q", (0.18, 0.50, 0.19, 0.52), font=IT), _Span("(", (0.19, 0.50, 0.195, 0.52), font=RM),
        _Span("AB", (0.195, 0.50, 0.21, 0.52), font=IT), _Span("|", (0.21, 0.50, 0.213, 0.52), font=RM), _Span("uv", (0.213, 0.50, 0.225, 0.52), font=IT),
        _Span("k", (0.225, 0.506, 0.229, 0.5195), size=8.0, font=IT), _Span(") similarly", (0.229, 0.50, 0.30, 0.52), font=RM),
    )
    regions = math_regions.find_script_formulas([line], set(), cm_text=False)
    assert len(regions) == 1
    assert regions[0].latex == r"Q(AB\mid uv_{k})"
    texts, applied = math_regions.apply_regions([line], [line.text], regions, first_id=0)
    assert texts[0].split() == ["Defining", math_regions.placeholder(0), "similarly"]


def test_superscript_then_subscript_of_one_base_and_a_following_relation():
    line = _line(
        _Span("when ", (0.10, 0.50, 0.15, 0.52), font=RM), _Span("r", (0.15, 0.50, 0.157, 0.52), font=IT),
        _Span("AB", (0.157, 0.4995, 0.172, 0.5125), size=8.0, font=IT), _Span("k+j", (0.174, 0.507, 0.19, 0.5195), size=8.0, font=IT),
        _Span(" = 2 holds", (0.19, 0.50, 0.28, 0.52), font=RM),
    )
    regions = math_regions.find_script_formulas([line], set(), cm_text=False)
    assert [r.latex for r in regions] == ["r^{AB}_{k+j} = 2"]


def test_greek_base_with_a_subscript():
    line = _line(_Span("If ", (0.1, 0.5, 0.13, 0.52), font=RM), _Span("λ ", (0.13, 0.5, 0.145, 0.52), font=IT), _Span("k ", (0.143, 0.506, 0.15, 0.5195), size=8.0, font=IT), _Span("= 1 then", (0.15, 0.5, 0.22, 0.52), font=RM))
    regions = math_regions.find_script_formulas([line], set(), cm_text=False)
    assert [r.latex for r in regions] == [r"\lambda _{k}= 1"]


@pytest.mark.parametrize("spans", [
    # a citation mark after an upright word
    [_Span("as shown before", (0.1, 0.5, 0.25, 0.52), font=RM), _Span("12", (0.25, 0.497, 0.262, 0.51), size=8.0, font=RM)],
    # a footnote mark after "et al."
    [_Span("Smith et al.", (0.1, 0.5, 0.22, 0.52), font=IT), _Span("3", (0.22, 0.497, 0.226, 0.51), size=8.0, font=RM)],
    # a unit and a chemical formula in the upright text font
    [_Span("an area of 5 km", (0.1, 0.5, 0.25, 0.52), font=RM), _Span("2", (0.25, 0.497, 0.256, 0.51), size=8.0, font=RM)],
    [_Span("emitted CO", (0.1, 0.5, 0.2, 0.52), font=RM), _Span("2", (0.2, 0.506, 0.206, 0.5195), size=8.0, font=RM)],
    # a superscript number after an italic word (not a one-letter variable)
    [_Span("the ", (0.1, 0.5, 0.13, 0.52), font=RM), _Span("species", (0.13, 0.5, 0.2, 0.52), font=IT), _Span("4", (0.2, 0.497, 0.206, 0.51), size=8.0, font=RM)],
    # a script of a script (nested): not written from positions
    [_Span("set ", (0.1, 0.5, 0.14, 0.52), font=RM), _Span("x", (0.14, 0.5, 0.147, 0.52), font=IT), _Span("k", (0.147, 0.506, 0.152, 0.5195), size=8.0, font=IT), _Span("ab", (0.152, 0.511, 0.16, 0.522), size=6.0, font=IT)],
])
def test_marks_units_and_nested_scripts_are_left_as_text(spans):
    assert math_regions.find_script_formulas([_line(*spans)], set(), cm_text=False) == []


def test_scripts_of_math_font_spans_are_left_to_the_font_based_detection():
    line = _line(_Span("let ", (0.1, 0.5, 0.14, 0.52), font=RM), _Span("x", (0.14, 0.5, 0.147, 0.52), font="CMMI10"), _Span("k", (0.147, 0.506, 0.152, 0.5195), size=8.0, font="CMMI7"))
    assert math_regions.find_script_formulas([line], set(), cm_text=False) == []


# --- placement of display formulas on partially selected lines ----------------------------------


def test_partial_line_of_a_display_formula_is_replaced_whole_keeping_its_number():
    piece_a = _line(_Span("", (0.40, 0.55, 0.405, 0.57), font="MT-Extra"))
    piece_b = _line(_Span("", (0.36, 0.55, 0.37, 0.57), font=SYM))
    region = math_regions.Region(members=[(0, 0), (1, 0)], bbox=(0.3, 0.5, 0.6, 0.6), display=True, tag="2")
    # the browser's text of the partially selected piece holds other pieces and the number
    texts, applied = math_regions.apply_regions([piece_a, piece_b], ["  (2)", piece_b.text], [region], first_id=0)
    assert len(applied) == 1
    joined = " ".join(texts)
    assert "" not in joined and "" not in joined and "(2)" in joined and math_regions.placeholder(0) in joined


def test_a_partly_selected_equation_number_never_blocks_the_formula():
    formula = _line(_Span("", (0.36, 0.55, 0.37, 0.57), font=SYM))
    number = _line(_Span("(1)", (0.85, 0.55, 0.88, 0.57), font=RM))
    region = math_regions.Region(members=[(0, 0)], bbox=(0.3, 0.5, 0.6, 0.6), display=True, tag="1", tag_members=[(1, 0)])
    texts, applied = math_regions.apply_regions([formula, number], [formula.text, "1"], [region], first_id=0)
    assert len(applied) == 1 and texts[1].strip() == ""


def test_prose_beside_a_piece_marks_it_inline():
    piece = _line(_Span("∑", (0.40, 0.50, 0.42, 0.53), font="CMEX10"))
    prose = _line(_Span("we write the total as", (0.10, 0.505, 0.39, 0.525), font="CMR10"))
    region = math_regions.Region(members=[(0, 0)], bbox=piece.bbox, display=True)
    assert math_regions.has_prose_beside([piece, prose], region, [piece], cm_text=True)
    assert not math_regions.has_prose_beside([piece], region, [piece], cm_text=True)


# --- end to end: a selection over an equation-editor fraction ----------------------------------


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=W, height=H)
    page.insert_text((60, 100), "Under equal priors the posterior of the class is computed as follows:", fontname="tiro", fontsize=11)
    page.insert_text((60, 114), "for every observation of the series.", fontname="tiro", fontsize=11)
    # the formula, piece by piece as an equation editor writes it: Q(AB|u) = q(u|AB) / (q(u|AB) + q(u|C)) for k = 1
    pieces = [  # (x, baseline, text, font, size)
        (190, 150, "Q", "tiit", 11), (198, 150, "(", "tiro", 11), (202, 150, "AB", "tiit", 11), (218, 150, "|", "tiro", 11), (221, 150, "u", "tiit", 11), (227, 150, ")", "tiro", 11),
        (236, 150, "=", "symb", 11),
        (270, 141, "q", "tiit", 11), (276, 141, "(", "tiro", 11), (280, 141, "u", "tiit", 11), (286, 141, "|", "tiro", 11), (289, 141, "AB", "tiit", 11), (305, 141, ")", "tiro", 11),
        (250, 160, "q", "tiit", 11), (256, 160, "(", "tiro", 11), (260, 160, "u", "tiit", 11), (266, 160, "|", "tiro", 11), (269, 160, "AB", "tiit", 11), (285, 160, ")", "tiro", 11),
        (292, 160, "+", "symb", 11),
        (302, 160, "q", "tiit", 11), (308, 160, "(", "tiro", 11), (312, 160, "u", "tiit", 11), (318, 160, "|", "tiro", 11), (321, 160, "C", "tiit", 11), (329, 160, ")", "tiro", 11),
        (345, 150, "for", "tiit", 11), (362, 150, "k", "tiit", 11), (370, 150, "=", "symb", 11), (380, 150, "1", "tiro", 11),
        (530, 150, "(1)", "tiro", 11),
    ]
    for x, y, text, font, size in pieces:
        page.insert_text((x, y), text, fontname=font, fontsize=size)
    page.draw_line((248, 147), (336, 147), width=0.5)
    page.insert_text((60, 190), "Since the posterior is later used as new evidence, extremes are avoided.", fontname="tiro", fontsize=11)
    buf = io.BytesIO()
    doc.save(buf)
    doc.close()
    return buf.getvalue()


@pytest.fixture()
def doc_id(client):
    res = client.post("/document/register", files={"file": ("editor.pdf", _pdf_bytes(), "application/pdf")})
    assert res.status_code == 200
    did = res.json()["documentId"]
    yield did
    client.post("/document/close", json={"documentId": did})


def _ep(x, y, text, direction):
    return {"pageNumber": 1, "xNorm": x / W, "yNorm": y / H, "boundaryText": text, "direction": direction}


def _select(client, doc_id, start, end):
    res = client.post("/layout/selection", json={"documentId": doc_id, "start": start, "end": end, "mathRegions": True})
    assert res.status_code == 200, res.text
    return res.json()


def _assert_whole_formula(body):
    display = [r for r in body["mathRegions"] if r["display"]]
    assert len(display) == 1, body
    x0, y0, x1, y1 = display[0]["bbox"]
    # numerator (from y 133) to denominator (to y 160), "Q" (x 190) to the condition "for k = 1" (to x 385); never the number at x 530
    assert y0 * H <= 133 and y1 * H >= 160 and x0 * W <= 191 and x1 * W >= 384 and x1 * W < 500, display[0]["bbox"]
    assert display[0]["tag"] == "1"
    return display[0]


def _text_beside(body, region):
    """The selected text with the formula's placeholder and its number removed."""
    return body["reconstructedText"].replace(region["placeholder"], " ").replace("(1)", " ")


def test_prose_then_the_formula_up_to_its_last_subscript_is_one_whole_formula(client, doc_id):
    body = _select(client, doc_id, _ep(61, 96, "Under equal priors the posterior of the class is computed as follows:", "forward"), _ep(384, 147, "1", "backward"))
    region = _assert_whole_formula(body)
    rest = _text_beside(body, region)
    assert "computed as follows:" in rest
    # no piece of the formula left in the text: nothing follows the prose but the formula
    assert rest.split("of the series.")[1].strip() == "", rest


def test_selection_starting_inside_the_formula_does_not_jump_to_the_prose_above(client, doc_id):
    body = _select(client, doc_id, _ep(191, 147, "Q AB u q u AB", "forward"), _ep(300, 186, "Since the posterior is later used as new evidence", "backward"))
    region = _assert_whole_formula(body)
    rest = _text_beside(body, region)
    assert "Under equal priors" not in rest and "every observation" not in rest
    assert rest.split()[:3] == ["Since", "the", "posterior"], rest


def test_the_number_is_carried_by_the_formula_not_repeated_in_the_text(client, doc_id):
    body = _select(client, doc_id, _ep(191, 147, "Q AB u q u AB", "forward"), _ep(300, 186, "Since the posterior is later used as new evidence", "backward"))
    region = _assert_whole_formula(body)
    assert "(1)" not in body["reconstructedText"].replace(region["placeholder"], " ")


@pytest.mark.parametrize("latex, tidy", [
    (r"y=\frac{a}{b}\quad for t\in T", r"y=\frac{a}{b}\quad \text{for } t\in T"),
    (r"f(x)=\begin{cases}1 & if x>0\\ 0 & otherwise\end{cases}", r"f(x)=\begin{cases}1 & \text{if } x>0\\ 0 & \text{otherwise }\end{cases}"),
    (r"x=1 \text{ if } y", r"x=1 \text{ if } y"),
    (r"\forall x \in X", r"\forall x \in X"),
    (r"x_{for}+\mathrm{for} t", r"x_{for}+\mathrm{for} t"),
])
def test_words_of_a_formula_are_written_as_text(latex, tidy):
    assert main._tidy_formula_latex(latex) == tidy
