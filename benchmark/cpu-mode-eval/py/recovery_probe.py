"""CPU mode -- missing-character recovery through the PDF layout service's own code path: lays out
page 1 of a PDF with the service code (services/pymupdf_layout/main.py, layout_page) while its OCR calls
go over HTTP to the OCR service in PGT_PADDLE_OCR_URL, and prints each line's text, the recovery
outcomes (from the service's trace) and the time taken. Run once against a CPU OCR and once against
the GPU OCR to compare. Run with the service code on the path (in the pymupdf-layout image):

  python recovery_probe.py <pdf>
"""
import contextlib
import io
import json
import sys
import time

import pymupdf

import main

main.LAYOUT_TRACE_ENABLED = True
doc = pymupdf.open(sys.argv[1])
main.state.documents["probe"] = main._DocumentState(doc)
trace = io.StringIO()
t0 = time.monotonic()
with contextlib.redirect_stdout(trace):
    page = main.layout_page(main.PageRequest(documentId="probe", pageNumber=1))
ms = round((time.monotonic() - t0) * 1000, 1)
outcomes = [line.split("outcome=")[1].strip().strip("'") for line in trace.getvalue().splitlines() if "SUSPECT_NATIVE_RECOVERY" in line]
print(json.dumps({"ocr": main.PADDLE_OCR_URL, "ms": ms, "outcomes": outcomes,
                  "lines": [line.text for block in page.blocks for line in block.lines]}, ensure_ascii=False))
