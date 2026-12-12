"""Two-column detection under a long full-width front matter, and superscript digits of a one-line
selection.

- A first page whose full-width title / authors / abstract outnumber 15 % of its lines is still
  two-column when no line crosses the gutter where the columns stand side by side (the demo
  paper's first page read its columns row by row, interleaved); full-width lines among side-by-side
  pieces keep a page single-column as before.
- A one-line selection holding superscript digits is read from PyMuPDF (which keeps "³" / "²"),
  because the browser's text layer flattens them to plain digits; any other one-line selection, or
  one whose ends cannot be placed exactly, keeps the browser's native text.

Synthetic PDFs only.
"""

import pymupdf
import pytest
from fastapi.testclient import TestClient

import main

W, H = 612.0, 792.0
LEFT = ["The left column opens the introduction", "and the left column carries the text on", "until the left column reaches its end,", "where the text has to continue in the", "next column at the top of the page and", "the left column finally ends here now"]
RIGHT = ["so the right column continues the text", "and the right column carries on again", "and again the right column goes on far", "while the right column fills its space", "until the right column comes to an end", "and the whole paragraph is done here."]
SUP_LINE = [("Clouds mask many acquisitions", 10, 0), ("3-5", 7, -4), (", and the area is 5 m", 10, 0), ("2", 7, -4), (" in all.", 10, 0)]


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    # page 1: a long full-width front matter (title, authors, abstract) above two columns
    page = doc.new_page(width=W, height=H)
    for k in range(12):
        page.insert_text((50, 60 + 13 * k), f"Full width front matter line number {k + 1} that runs across the whole page width here.", fontname="helv", fontsize=10)
    for k, text in enumerate(LEFT):
        page.insert_text((50, 260 + 14 * k), text, fontname="helv", fontsize=10)
    for k, text in enumerate(RIGHT):
        page.insert_text((320, 260 + 14 * k), text, fontname="helv", fontsize=10)
    # page 2: one column, side-by-side pieces (a two-column table) between full-width lines
    page = doc.new_page(width=W, height=H)
    for k in range(4):
        y = 100 + 40 * k
        page.insert_text((50, y), f"Left cell of the table row number {k + 1} here", fontname="helv", fontsize=10)
        page.insert_text((320, y), f"Right cell of the table row number {k + 1} here", fontname="helv", fontsize=10)
        page.insert_text((50, y + 18), f"A full width sentence between the table rows, number {k + 1}, across the page.", fontname="helv", fontsize=10)
    # page 3: a paragraph whose first line holds a superscript citation and a superscript unit
    page = doc.new_page(width=W, height=H)
    x = 50.0
    for text, size, rise in SUP_LINE:
        page.insert_text((x, 400 + rise), text, fontname="helv", fontsize=size)
        x += pymupdf.get_text_length(text, "helv", size)
    page.insert_text((50, 414), "and the second line of the paragraph has no superscript.", fontname="helv", fontsize=10)
    return doc.tobytes()


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c


@pytest.fixture(scope="module")
def doc_id(client):
    res = client.post("/document/register", files={"file": ("fm.pdf", _pdf_bytes(), "application/pdf")})
    assert res.status_code == 200
    return res.json()["documentId"]


def _ep(page, x, y, text, direction):
    return {"pageNumber": page, "xNorm": x / W, "yNorm": y / H, "boundaryText": text, "direction": direction}


def test_front_matter_page_is_two_column(doc_id):
    assert main._is_two_column_page(main._extract_page_blocks(doc_id, 1))


def test_full_width_lines_among_side_by_side_pieces_stay_single_column(doc_id):
    assert not main._is_two_column_page(main._extract_page_blocks(doc_id, 2))


def test_front_matter_page_reads_left_column_before_right(doc_id):
    texts = [line.text for line, _ in main._reading_order_lines(main._extract_page_blocks(doc_id, 1))]
    assert texts[:12] == [t for t in texts if t.startswith("Full width")]
    body = texts[12:]
    assert body == LEFT + RIGHT


def test_selection_from_left_column_end_to_right_column_start(client, doc_id):
    res = client.post("/layout/selection", json={
        "documentId": doc_id,
        "start": _ep(1, 52, 257 + 14 * 4, LEFT[4], "forward"),
        "end": _ep(1, 520, 257 + 14, RIGHT[0] + " " + RIGHT[1], "backward"),
    })
    assert res.status_code == 200
    text = " ".join(res.json()["reconstructedText"].split())  # lines joined by the client
    assert text == " ".join([LEFT[4], LEFT[5], RIGHT[0], RIGHT[1]]), text


def test_reverse_selection_from_right_column_start_to_left_column_end(client, doc_id):
    res = client.post("/layout/selection", json={
        "documentId": doc_id,
        "start": _ep(1, 520, 257 + 14, RIGHT[0] + " " + RIGHT[1], "backward"),
        "end": _ep(1, 52, 257 + 14 * 4, LEFT[4], "forward"),
    })
    assert res.status_code == 200
    assert " ".join(res.json()["reconstructedText"].split()) == " ".join([LEFT[4], LEFT[5], RIGHT[0], RIGHT[1]])


def _sup_line(doc_id):
    return main._extract_page_blocks(doc_id, 3).blocks[0].lines[0]


def test_pymupdf_keeps_the_superscripts_of_the_line(doc_id):
    assert _sup_line(doc_id).text == "Clouds mask many acquisitions³-⁵, and the area is 5 m² in all."


def _select_on_line(client, doc_id, start_boundary, end_boundary):
    return client.post("/layout/selection", json={
        "documentId": doc_id,
        "start": _ep(3, 120, 397, start_boundary, "forward"),
        "end": _ep(3, 300, 397, end_boundary, "backward"),
    }).json()


def test_one_line_selection_with_superscripts_is_read_from_pymupdf(client, doc_id):
    plain = "Clouds mask many acquisitions3-5, and the area is 5 m2 in all."  # the browser's text layer
    body = _select_on_line(client, doc_id, plain[plain.index("many"):], plain[: plain.index("m2") + 2])
    assert body["sameBlock"] is True
    assert body["reconstructedText"] == "many acquisitions³-⁵, and the area is 5 m²"


def test_one_line_selection_whose_ends_do_not_match_keeps_native_text(client, doc_id):
    plain = "Clouds mask many acquisitions3-5, and the area is 5 m2 in all."
    body = _select_on_line(client, doc_id, plain[plain.index("many"):].replace(" and", "  and"), plain[: plain.index("m2") + 2])
    assert body["reconstructedText"] is None and body["fragments"] == []


def test_one_line_selection_without_superscripts_keeps_native_text(client, doc_id):
    line = "and the second line of the paragraph has no superscript."
    res = client.post("/layout/selection", json={
        "documentId": doc_id,
        "start": _ep(3, 60, 411, line[line.index("second"):], "forward"),
        "end": _ep(3, 250, 411, line[: line.index("paragraph") + 9], "backward"),
    })
    assert res.json()["reconstructedText"] is None


def test_superscript_line_selection_text_abstains():
    line = main.Line(text="a value³ here", bbox=(0, 0, 1, 0.01), spans=[])
    assert main._superscript_line_selection_text(line, "value3 here", "a value3") == "value³"
    assert main._superscript_line_selection_text(line, "", "a value3") is None
    assert main._superscript_line_selection_text(line, "value3 here", "a valu") == "valu"  # an end inside a word is still exact
    assert main._superscript_line_selection_text(line, "here", "a value3") is None  # start after end
    assert main._superscript_line_selection_text(line, "other here", "a value3") is None
    plain = main.Line(text="a value here", bbox=(0, 0, 1, 0.01), spans=[])
    assert main._superscript_line_selection_text(plain, "value here", "a value") is None
