"""Superscript citations: write the synthetic PDF of the browser check (superscript-citation-e2e.ts).

It is the PDF of the service test services/pymupdf_layout/tests/test_superscript_citation_links.py:
two columns with linked and unlinked superscripts (repeated words, a word with the same ending, a
footnote link, a figure link, a link to a reference of another number), a second page and a
reference list. Run in the PyMuPDF service image, with the service sources mounted at /svc:

  docker run --rm -v <repo>/services/pymupdf_layout:/svc:ro -v <repo>/benchmark:/bench:ro -v <out dir>:/out \
    --entrypoint python paper-grammar-tutor-pymupdf-layout /bench/phase6-eval/py/superscript_links_pdf.py /out/links-e2e.pdf
"""
import sys

sys.path[:0] = ["/svc", "/svc/tests"]
import test_superscript_citation_links as fixture  # noqa: E402

with open(sys.argv[1], "wb") as f:
    f.write(fixture._pdf_bytes())
