"""Superscript citations proven by the PDF's internal links (`citationSuperscripts`).

A superscript run counts as a citation only when a link over it leads to its reference: a
hyperref citation destination ("cite.<key>"), or a line of the reference list that starts with the
linked number ("4." / "[4]"). A superscript with no link, a link to a footnote, a link to a
reference numbered differently and a link to anywhere else prove nothing and are not reported.

Synthetic PDFs only.
"""

import pymupdf
import pytest
from fastapi.testclient import TestClient

import main

W, H = 612.0, 792.0
# (text, size, rise, link) -- link: ("goto", entry number on page 2) or ("named", destination name)
LINE_1 = [
    ("Clouds mask many acquisitions", 10, 0, None), ("4", 7, -4, ("goto", 4)),
    (", the area is 5 m", 10, 0, None), ("2", 7, -4, None),
    (" in all, models", 10, 0, None), ("7", 7, -4, ("named", "cite.smith2020")),
    (" and notes", 10, 0, None), ("1", 7, -4, ("named", "Hfootnote.1")),
    (" end.", 10, 0, None),
]
LINE_2 = [
    ("Yet NDVI", 10, 0, None), ("2", 7, -4, ("goto", 6)),
    (" and earlier work", 10, 0, None), ("8", 7, -4, ("goto", 8)),
    (" and a figure", 10, 0, None), ("3", 7, -4, ("goto", "figure")),
    (" were seen.", 10, 0, None),
]
REF_Y = {n: 100 + 20 * n for n in range(1, 10)}
FOOTNOTE_Y = 740
FIGURE_Y = 600


def _write_line(page, y, parts, links):
    x = 50.0
    for text, size, rise, link in parts:
        page.insert_text((x, y + rise), text, fontname="helv", fontsize=size)
        width = pymupdf.get_text_length(text, "helv", size)
        if link is not None:
            links.append((pymupdf.Rect(x, y + rise - size, x + width, y + rise + 2), link))
        x += width


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    page = doc.new_page(width=W, height=H)
    links = []
    _write_line(page, 400, LINE_1, links)
    _write_line(page, 414, LINE_2, links)
    refs = doc.new_page(width=W, height=H)
    for n, y in REF_Y.items():
        refs.insert_text((50, y), f"{n}. Author, A. A study of things number {n}. Journal {n}, 1-10 (2020).", fontname="helv", fontsize=9)
    refs.insert_text((50, FIGURE_Y), "Figure 3. A figure caption that is not a reference.", fontname="helv", fontsize=9)
    refs.insert_text((50, FOOTNOTE_Y), "1 A footnote that is not a reference.", fontname="helv", fontsize=8)
    page = doc[0]
    for rect, (kind, target) in links:
        if kind == "goto":
            y = FIGURE_Y if target == "figure" else REF_Y[target]
            page.insert_link({"kind": pymupdf.LINK_GOTO, "from": rect, "page": 1, "to": pymupdf.Point(48, y - 9)})
        else:
            y = FOOTNOTE_Y if target.startswith("Hfootnote") else REF_Y[7]
            page.insert_link({"kind": pymupdf.LINK_NAMED, "from": rect, "nameddest": target, "page": 1, "to": pymupdf.Point(48, y - 9)})
    return doc.tobytes()


@pytest.fixture(scope="module")
def client():
    with TestClient(main.app) as c:
        yield c


@pytest.fixture(scope="module")
def doc_id(client):
    res = client.post("/document/register", files={"file": ("links.pdf", _pdf_bytes(), "application/pdf")})
    assert res.status_code == 200
    return res.json()["documentId"]


def test_only_superscripts_linked_to_their_reference_are_citations(doc_id):
    assert main._linked_superscript_citations(doc_id, 1) == ["acquisitions⁴", "models⁷", "work⁸"]


def test_a_page_without_links_reports_nothing(doc_id):
    assert main._linked_superscript_citations(doc_id, 2) == []


def test_selection_response_carries_the_linked_citations(client, doc_id):
    req = {
        "documentId": doc_id,
        "start": {"pageNumber": 1, "xNorm": 52 / W, "yNorm": 396 / H, "boundaryText": "Clouds mask", "direction": "forward"},
        "end": {"pageNumber": 1, "xNorm": 120 / W, "yNorm": 410 / H, "boundaryText": "were seen.", "direction": "backward"},
    }
    res = client.post("/layout/selection", json=req)
    assert res.status_code == 200
    assert res.json()["citationSuperscripts"] == ["acquisitions⁴", "models⁷", "work⁸"]
