"""Superscript citations proven by the PDF's internal links (`Fragment.citationRuns`).

A superscript run counts as a citation only when a link over THAT run leads to its reference: a
hyperref citation destination ("cite.<key>"), or a line of the reference list starting with the
linked number ("4." / "[4]"). The evidence is given per returned fragment, as the order of the run
among the fragment's superscript runs, and only for runs traced back to the very PDF line they
were read from -- so the same word and number elsewhere, unlinked, never borrow it, and a link
outside the selection never counts.

Synthetic PDFs only.
"""

import pymupdf
import pytest
from fastapi.testclient import TestClient

import main

W, H = 612.0, 792.0
REFS_PAGE = 2  # 0-based index of the reference list page
# (text, superscript, link) -- link: reference number (goto), "cite.*"/"Hfootnote.*" (named) or "figure"
LEFT = [
    [("Clouds mask many acquisitions", "4", 4), (" and the area is 5 m", "2", None), (" in all.", None, None)],
    [("Later the acquisitions", "4", None), (" were dropped and", None, None)],
    [("the reacquisitions", "4", None), (" were kept, as models", "7", "cite.smith2020")],
    [("say. Yet NDVI", "2", 6), (" and earlier work", "8", 8), (" end", None, None)],
    [("and notes", "1", "Hfootnote.1"), (" and a figure", "3", "figure"), (" too.", None, None)],
]
RIGHT = [
    [("The right column goes on with work", "9", 9), (" here", None, None)],
    [("and the right column carries on to", None, None)],
    [("the end of the right column at last.", None, None)],
]
PAGE_2 = [
    [("The next page continues with acquisitions", "4", 4), (" now.", None, None)],
    [("and the next page ends here with acquisitions", "4", None), (".", None, None)],
]
REF_Y = {n: 100 + 20 * n for n in range(1, 10)}
FOOTNOTE_Y, FIGURE_Y = 740, 600
Y0, DY, RIGHT_X = 100, 16, 330


def _write_line(page, x, y, parts, links):
    for text, sup, link in parts:
        page.insert_text((x, y), text, fontname="helv", fontsize=10)
        x += pymupdf.get_text_length(text, "helv", 10)
        if sup:
            page.insert_text((x, y - 4), sup, fontname="helv", fontsize=7)
            w = pymupdf.get_text_length(sup, "helv", 7)
            if link is not None:
                links.append((pymupdf.Rect(x, y - 11, x + w, y - 2), link))
            x += w


def _pdf_bytes() -> bytes:
    doc = pymupdf.open()
    links = {0: [], 1: []}
    page = doc.new_page(width=W, height=H)
    for k, parts in enumerate(LEFT):
        _write_line(page, 50, Y0 + DY * k, parts, links[0])
    for k, parts in enumerate(RIGHT):
        _write_line(page, RIGHT_X, Y0 + DY * k, parts, links[0])
    page = doc.new_page(width=W, height=H)
    for k, parts in enumerate(PAGE_2):
        _write_line(page, 50, Y0 + DY * k, parts, links[1])
    refs = doc.new_page(width=W, height=H)
    for n, y in REF_Y.items():
        refs.insert_text((50, y), f"{n}. Author, A. A study of things number {n}. Journal {n}, 1-10 (2020).", fontname="helv", fontsize=9)
    refs.insert_text((50, FIGURE_Y), "Figure 3. A figure caption that is not a reference.", fontname="helv", fontsize=9)
    refs.insert_text((50, FOOTNOTE_Y), "1 A footnote that is not a reference.", fontname="helv", fontsize=8)
    for index, page_links in links.items():
        page = doc[index]
        for rect, link in page_links:
            if isinstance(link, int) or link == "figure":
                y = FIGURE_Y if link == "figure" else REF_Y[link]
                page.insert_link({"kind": pymupdf.LINK_GOTO, "from": rect, "page": REFS_PAGE, "to": pymupdf.Point(48, y - 9)})
            else:
                page.insert_link({"kind": pymupdf.LINK_NAMED, "from": rect, "nameddest": link, "page": REFS_PAGE, "to": pymupdf.Point(48, 0)})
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


def _plain(parts) -> str:
    return "".join(t + (s or "") for t, s, _ in parts)


def _ep(page, column_x, row, text, direction):
    return {"pageNumber": page, "xNorm": (column_x + 2) / W, "yNorm": (Y0 + DY * row - 4) / H, "boundaryText": text, "direction": direction}


def _select(client, doc_id, start, end):
    res = client.post("/layout/selection", json={"documentId": doc_id, "start": start, "end": end})
    assert res.status_code == 200, res.text
    return res.json()


def _cited(fragment) -> list[str]:
    runs = [m.group() for m in main._SUPERSCRIPT_CITATION_RUN.finditer(fragment["text"])]
    words = [fragment["text"][: m.start()].split()[-1] + m.group() for m in main._SUPERSCRIPT_CITATION_RUN.finditer(fragment["text"])]
    assert len(runs) == len(words)
    return [words[n] for n in fragment["citationRuns"]]


def test_line_links_follow_the_link_over_each_run(doc_id):
    page = main._extract_page_blocks(doc_id, 1)
    by_text = {line.text: main._line_run_links(doc_id, 1, line) for block in page.blocks for line in block.lines}
    assert by_text["Clouds mask many acquisitions⁴ and the area is 5 m² in all."] == [True, False]
    assert by_text["Later the acquisitions⁴ were dropped and"] == [False]
    assert by_text["the reacquisitions⁴ were kept, as models⁷"] == [False, True]
    # a link to reference 6 over "2", a footnote link and a figure link prove nothing
    assert by_text["say. Yet NDVI² and earlier work⁸ end"] == [False, True]
    assert by_text["and notes¹ and a figure³ too."] == [False, False]


def test_linked_and_unlinked_runs_of_one_column(client, doc_id):
    # the linked "acquisitions⁴" / "models⁷" only: the unlinked "m²", the second "acquisitions⁴" and "reacquisitions⁴" are not
    res = _select(client, doc_id, _ep(1, 50, 0, _plain(LEFT[0]), "forward"), _ep(1, 50, 2, _plain(LEFT[2]), "backward"))
    texts = "".join(f["text"] for f in res["fragments"])
    assert "acquisitions⁴ and the area is 5 m²" in texts and "reacquisitions⁴" in texts
    assert [w for f in res["fragments"] for w in _cited(f)] == ["acquisitions⁴", "models⁷"]


def test_a_link_outside_the_selection_does_not_count(client, doc_id):
    res = _select(client, doc_id, _ep(1, 50, 1, _plain(LEFT[1]), "forward"), _ep(1, 50, 2, "the reacquisitions4 were kept", "backward"))
    assert "acquisitions⁴ were dropped" in res["reconstructedText"]
    assert [w for f in res["fragments"] for w in _cited(f)] == []


def test_a_single_line_cut_at_both_ends(client, doc_id):
    res = _select(client, doc_id, _ep(1, 50, 0, "many acquisitions4 and the area is 5 m2 in all.", "forward"), _ep(1, 50, 0, "Clouds mask many acquisitions4 and the area is 5 m2", "backward"))
    assert res["reconstructedText"] == "many acquisitions⁴ and the area is 5 m²"
    assert [w for f in res["fragments"] for w in _cited(f)] == ["acquisitions⁴"]


def test_across_columns_forward_and_reverse(client, doc_id):
    start, end = _ep(1, 50, 3, _plain(LEFT[3]), "forward"), _ep(1, RIGHT_X, 0, _plain(RIGHT[0]), "backward")
    forward = _select(client, doc_id, start, end)
    assert [w for f in forward["fragments"] for w in _cited(f)] == ["work⁸", "work⁹"]
    reverse = _select(client, doc_id, {**end, "direction": "forward", "boundaryText": _plain(RIGHT[0])}, {**start, "direction": "backward", "boundaryText": _plain(LEFT[3])})
    assert reverse["reconstructedText"] == forward["reconstructedText"]
    assert [f["citationRuns"] for f in reverse["fragments"]] == [f["citationRuns"] for f in forward["fragments"]]


def test_across_pages(client, doc_id):
    res = _select(client, doc_id, _ep(1, RIGHT_X, 2, _plain(RIGHT[2]), "forward"), _ep(2, 50, 1, _plain(PAGE_2[1]), "backward"))
    assert [f["pageNumber"] for f in res["fragments"]] == [1, 2]
    assert [_cited(f) for f in res["fragments"]] == [[], ["acquisitions⁴"]]
    assert res["fragments"][1]["citationRuns"] == [0]  # the first "acquisitions⁴" of page 2, not the second


def test_untraceable_runs_give_no_evidence(doc_id):
    page = main._extract_page_blocks(doc_id, 1)
    line = next(l for b in page.blocks for l in b.lines if l.text.startswith("Clouds mask"))
    noted = [([line], [line.text], False, False)]
    fragment = main.Fragment(pageNumber=1, text=line.text)
    assert main._fragment_citation_runs(doc_id, fragment, noted) == [0]
    # the fragment text holds a run its lines do not (or lacks one): nothing is claimed
    assert main._fragment_citation_runs(doc_id, main.Fragment(pageNumber=1, text="x¹ " + line.text), noted) == []
    assert main._fragment_citation_runs(doc_id, main.Fragment(pageNumber=1, text="Clouds mask many acquisitions⁴ and"), noted) == []
    # a run cut text that occurs twice on its line cannot be placed
    repeated = main.Line(text="a⁴ b a⁴ c", bbox=line.bbox, spans=line.spans)
    assert main._fragment_citation_runs(doc_id, main.Fragment(pageNumber=1, text="a⁴"), [([repeated], ["a⁴"], True, True)]) == []
