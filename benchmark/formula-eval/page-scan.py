"""PDF formulas -- over-detection / regression scan: every page of every PDF in /papers taken as one
selection of all its lines (the widest selection there is), and the formula regions the service's code
(mounted at /src) finds there, one JSON line each. Two scans (before / after a change) are compared
with compare-scan.ts: a region that appears, disappears or changes its box is listed for inspection.

  python page-scan.py <out.jsonl>
"""
import glob
import json
import sys

sys.path.insert(0, "/src")
import main  # noqa: E402
import pymupdf  # noqa: E402

with open(sys.argv[1], "w") as out:
    for path in sorted(glob.glob("/papers/*.pdf")):
        name = path.split("/")[-1]
        doc = pymupdf.open(path)
        main.state.documents[name] = main._DocumentState(doc)
        for page_no in range(1, doc.page_count + 1):
            page_blocks = main._extract_page_blocks(name, page_no)
            lines = [line for line, _ in main._reading_order_lines(page_blocks)]
            collector = main._MathCollector()
            token = main._math_collector.set(collector)
            try:
                main._with_math(page_no, page_blocks, lines, [line.text for line in lines])
            finally:
                main._math_collector.reset(token)
            page = doc[page_no - 1]
            for r in collector.regions:
                bbox = [round(v * (page.rect.width if i % 2 == 0 else page.rect.height), 1) for i, v in enumerate(r.bbox)]
                out.write(json.dumps({"file": name, "page": page_no, "display": r.display, "bbox": bbox, "tag": r.tag, "latex": r.latex, "src": r.sourceText[:80]}, ensure_ascii=False) + "\n")
