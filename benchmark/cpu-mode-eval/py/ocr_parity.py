"""CPU mode -- OCR and formula recognition on the GPU and on the CPU, with the same images.

Sends each image to two PaddleOCR services (the GPU product and a CPU-mode stack) and compares:
  - /ocr/page:  line count, line texts, word texts, line / word boxes (max difference in px) and
                confidences (max difference);
  - /ocr/lines: text and detection count of each line image;
  - /formula:   the LaTeX of each formula image (the first request of a service also loads the model).
It also records the time of every request (client wall time and the service's own timing).

python ocr_parity.py --gpu http://127.0.0.1:8008 --cpu http://127.0.0.1:18008 \
  --pages <png...> --lines <png...> --formulas <png...> --out summary.json --raw raw.json

summary.json holds counts, differences and times only; raw.json (with the recognised text of the
images, which may come from published papers) belongs outside Git. Standard library only.
"""
import argparse
import json
import time
import urllib.request
import uuid
from pathlib import Path


def post_files(url: str, field: str, paths: list[Path], timeout: float) -> tuple[dict, float]:
    boundary = uuid.uuid4().hex
    body = b""
    for p in paths:
        body += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"{p.name}\"\r\n"
                 "Content-Type: image/png\r\n\r\n").encode() + p.read_bytes() + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(url, body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})
    t0 = time.monotonic()
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = json.load(resp)
    return data, round((time.monotonic() - t0) * 1000, 1)


def box_diff(a: list[float], b: list[float]) -> float:
    return max(abs(x - y) for x, y in zip(a, b))


def compare_page(g: dict, c: dict) -> dict:
    gl, cl = g["lines"], c["lines"]
    out = {"lines": [len(gl), len(cl)], "sameLineCount": len(gl) == len(cl)}
    if len(gl) == len(cl):
        out["sameLineTexts"] = sum(a["text"] == b["text"] for a, b in zip(gl, cl))
        out["maxLineBoxDiffPx"] = round(max((box_diff(a["bbox"], b["bbox"]) for a, b in zip(gl, cl)), default=0), 2)
        out["maxLineConfidenceDiff"] = round(max((abs(a["confidence"] - b["confidence"]) for a, b in zip(gl, cl)), default=0), 6)
        words = [(wa, wb) for a, b in zip(gl, cl) if len(a["words"]) == len(b["words"]) for wa, wb in zip(a["words"], b["words"])]
        out["wordPairs"] = len(words)
        out["sameWordTexts"] = sum(wa["text"] == wb["text"] for wa, wb in words)
        out["maxWordBoxDiffPx"] = round(max((box_diff(wa["bbox"], wb["bbox"]) for wa, wb in words), default=0), 2)
        out["linesWithDifferentWordCount"] = sum(len(a["words"]) != len(b["words"]) for a, b in zip(gl, cl))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--gpu", required=True)
    ap.add_argument("--cpu", required=True)
    ap.add_argument("--pages", nargs="*", default=[])
    ap.add_argument("--lines", nargs="*", default=[])
    ap.add_argument("--formulas", nargs="*", default=[])
    ap.add_argument("--out", required=True)
    ap.add_argument("--raw", required=True)
    a = ap.parse_args()
    services = {"gpu": a.gpu.rstrip("/"), "cpu": a.cpu.rstrip("/")}
    summary: dict = {"health": {}, "pages": [], "lines": [], "formulas": [], "formulaLoad": {}}
    raw: dict = {"pages": [], "lines": [], "formulas": []}
    for mode, base in services.items():
        with urllib.request.urlopen(base + "/health", timeout=10) as resp:
            summary["health"][mode] = json.load(resp)

    for p in map(Path, a.pages):
        res = {m: post_files(b + "/ocr/page", "file", [p], 600) for m, b in services.items()}
        # a second request: the first page of a fresh service can include one-time initialisation
        again = {m: post_files(b + "/ocr/page", "file", [p], 600) for m, b in services.items()}
        row = {"image": p.name, **compare_page(res["gpu"][0], res["cpu"][0]),
               "repeatSameAsFirst": {m: again[m][0]["lines"] == res[m][0]["lines"] for m in services}}
        for m in services:
            row[f"{m}Ms"] = [res[m][1], again[m][1]]
            row[f"{m}InferenceMs"] = [res[m][0]["timingMs"]["inference"], again[m][0]["timingMs"]["inference"]]
        summary["pages"].append(row)
        raw["pages"].append({"image": p.name, **{m: res[m][0] for m in services}})
        print(json.dumps(row))

    for p in map(Path, a.lines):
        res = {m: post_files(b + "/ocr/lines", "files", [p], 600) for m, b in services.items()}
        g, c = res["gpu"][0]["lines"][0], res["cpu"][0]["lines"][0]
        row = {"image": p.name, "sameText": g["text"] == c["text"], "detectionCount": [g["detectionCount"], c["detectionCount"]],
               "confidenceDiff": None if g["confidence"] is None or c["confidence"] is None else round(abs(g["confidence"] - c["confidence"]), 6),
               **{f"{m}Ms": res[m][1] for m in services}}
        summary["lines"].append(row)
        raw["lines"].append({"image": p.name, **{m: res[m][0] for m in services}})
        print(json.dumps(row))

    if a.formulas:
        formulas = [Path(p) for p in a.formulas]
        for m, b in services.items():
            first, ms = post_files(b + "/formula", "files", formulas[:1], 900)
            summary["formulaLoad"][m] = {"ms": ms, "serviceTimingMs": first["timingMs"]}
        res = {m: post_files(b + "/formula", "files", formulas, 1800) for m, b in services.items()}
        for i, p in enumerate(formulas):
            g, c = res["gpu"][0]["formulas"][i], res["cpu"][0]["formulas"][i]
            row = {"image": p.name, "sameLatex": g["latex"] == c["latex"], "bothRecognised": bool(g["latex"]) and bool(c["latex"]),
                   "gpuMs": g["ms"], "cpuMs": c["ms"]}
            summary["formulas"].append(row)
            raw["formulas"].append({"image": p.name, "gpu": g, "cpu": c})
        summary["formulaBatchMs"] = {m: res[m][1] for m in services}
        print(json.dumps({"formulas": len(formulas), "sameLatex": sum(r["sameLatex"] for r in summary["formulas"])}))

    pages, lines, forms = summary["pages"], summary["lines"], summary["formulas"]
    summary["totals"] = {
        "pages": len(pages),
        "pagesWithSameLineTexts": sum(1 for r in pages if r.get("sameLineCount") and r.get("sameLineTexts") == r["lines"][0]),
        "lineImages": len(lines), "lineImagesSameText": sum(r["sameText"] for r in lines),
        "formulas": len(forms), "formulasSameLatex": sum(r["sameLatex"] for r in forms),
        "formulasRecognisedBoth": sum(r["bothRecognised"] for r in forms),
    }
    Path(a.out).write_text(json.dumps(summary, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    Path(a.raw).write_text(json.dumps(raw, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps(summary["totals"]))


if __name__ == "__main__":
    main()
