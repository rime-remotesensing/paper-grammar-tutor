"""PDF formulas -- replays recorded selection requests (capture.ts) against a version of the PyMuPDF layout
service's code, without the browser: the web app is unchanged, so the requests it sends are the same,
and two service versions (before / after a change) are compared on identical input. For each record:
the reconstructed text (placeholders for formulas), every math region (display / inline, box in PDF
points, equation number, LaTeX written from the PDF's text) and, with --recognise, the formula model's
LaTeX for the other regions (/layout/formula, which renders the crop and calls the PaddleOCR service).

Run inside the product's pymupdf-layout image with the code under test mounted at /src (see README.md):
  python replay.py <capture.json> [--recognise] [--json <out.json>]
Records need `file` (the PDF in /papers) and `net` (the recorded /layout/selection request).
"""
import json
import resource
import sys
import time

sys.path.insert(0, "/src")
import main  # noqa: E402
import pymupdf  # noqa: E402


def pt(bbox, page):
    return [round(v * (page.rect.width if i % 2 == 0 else page.rect.height), 1) for i, v in enumerate(bbox)]


def run(capture_file: str, recognise: bool, json_out: str | None) -> None:
    records, docs = [], {}
    for cap in json.load(open(capture_file)):
        request = next((json.loads(n["body"]) for n in cap["net"] if "/layout/selection" in n["url"] and n["body"]), None)
        if request is None:
            continue
        if cap["file"] not in docs:
            doc = pymupdf.open(f"/papers/{cap['file']}")
            docs[cap["file"]] = (f"doc-{len(docs)}", doc)
            main.state.documents[docs[cap["file"]][0]] = main._DocumentState(doc)
        doc_id, doc = docs[cap["file"]]
        request["documentId"] = doc_id
        t0 = time.monotonic()
        res = main.layout_selection(main.SelectionRequest(**request))
        ms = (time.monotonic() - t0) * 1000
        record = {"id": cap["id"], "selectionMs": round(ms, 1), "text": res.reconstructedText, "browserSelection": cap.get("browserSelection"), "regions": []}
        print(f"===== {cap['id']}  selection {ms:.0f} ms")
        print("  text:", repr((res.reconstructedText or "")[:500]))
        errors = {}
        todo = [m for m in res.mathRegions if not m.latex]
        if recognise and todo:
            formula = main.layout_formula(main.FormulaRequest(documentId=doc_id, regions=[main.FormulaRegionRequest(pageNumber=m.pageNumber, bbox=m.bbox, display=m.display) for m in todo]))
            for m, r in zip(todo, formula.results):
                m.latex = r.latex
                errors[m.id] = r.error
            record["formulaTiming"] = formula.timingMs
        for m in res.mathRegions:
            page = doc[m.pageNumber - 1]
            print("  region", m.id, "D" if m.display else "i", pt(m.bbox, page), "tag", m.tag, "latex", repr(m.latex))
            record["regions"].append({"placeholder": m.placeholder, "display": m.display, "page": m.pageNumber, "bbox": pt(m.bbox, page), "tag": m.tag, "latex": m.latex, "error": errors.get(m.id), "source": m.sourceText})
        records.append(record)
    if json_out:
        json.dump(records, open(json_out, "w"), ensure_ascii=False, indent=1)
    print("MAXRSS_MB", round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1))


if __name__ == "__main__":
    args = sys.argv[1:]
    run(args[0], "--recognise" in args, args[args.index("--json") + 1] if "--json" in args else None)
