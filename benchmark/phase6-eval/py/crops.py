"""Phase 6.2 model selection: cut the formula regions of a few pages out of each paper (as the
service will) and write PNG crops + an index, for the formula-recognition comparison."""
import json, sys, os, pymupdf
sys.path.insert(0, "/svc")
import main as m
import math_regions as mr

papers = {"1502.03167": [2, 3, 4], "1412.6980": [2, 3, 4], "1312.6114": [2, 3, 4], "1609.02907": [2, 3], "1512.03385": [3, 4]}
out_dir = "/out"
os.makedirs(out_dir, exist_ok=True)
index = []
for paper, pages in papers.items():
    doc = pymupdf.open(f"/data/papers/{paper}.pdf")
    m.state.documents[paper] = m._DocumentState(doc=doc)
    for p in pages:
        pb = m._extract_page_blocks(paper, p)
        blocks = m._reading_order_blocks(pb)
        lines = [l for b in blocks for l in b.lines]
        two = m._is_two_column_page(pb)
        columns = [(m._column_of(b) if two else "full") for b in blocks for _ in b.lines]
        cm = mr.body_uses_cm_text(lines)
        regions = [(('display' if r.display else 'inline'), r.bbox, r.tag, r.source_text) for r in mr.find_regions(lines, columns, cm)]
        page = doc[p - 1]
        W, H = page.rect.width, page.rect.height
        for k, (kind, bbox, tag, text) in enumerate(regions):
            x0, y0, x1, y1 = bbox
            pad = 2 / W
            clip = pymupdf.Rect((x0 - pad) * W, (y0 - pad / 2) * H, (x1 + pad) * W, (y1 + pad / 2) * H)
            pix = page.get_pixmap(dpi=300, clip=clip)
            name = f"{paper}-p{p}-{k:02d}-{kind}.png"
            pix.save(f"{out_dir}/{name}")
            index.append({"file": name, "paper": paper, "page": p, "kind": kind, "tag": tag, "pdfText": text, "bbox": bbox})
json.dump(index, open(f"{out_dir}/index.json", "w"), ensure_ascii=False, indent=1)
print(len(index), sum(1 for r in index if r["kind"] == "display"))
