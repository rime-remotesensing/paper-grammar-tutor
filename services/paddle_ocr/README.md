# PaddleOCR service

**Status: the production OCR engine.** The `paddle-ocr` compose service (GPU) serves the app's
"読み直す" button (`web/src/features/ocr/domain/paddleOcrClient.ts` / `paddleAdapter.ts` /
`paddleOcrService.ts`) and the PDF formula recognition (`PP-FormulaNet_plus-M`, requested by the
PyMuPDF layout service). If it is not running or not GPU-ready, the app shows a fixed
"高精度な読み取りを利用できません" message with a "再確認" button; there is no other OCR engine.

## Why a separate Python service

PaddleOCR has no practical in-browser WASM/GPU path with comparable accuracy, so it runs as a
local Python process in its own container (see `docs/design-notes.md` for the accuracy/latency
comparison that led to choosing it).

## Version policy

Pinned to the exact environment already validated in Prototype 1.3 / 1.3B. Do not bump
to "latest" without re-running that validation — GPU wheels, model tiers, and the word/
line bbox response shape (`rec_boxes` / `text_word_boxes` being pre-computed axis-aligned
`[x0,y0,x1,y1]`, not polygons) were all verified against these specific versions.

- Image: `paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9` (Python 3.10)
- `paddleocr==3.7.0`, `paddlex==3.7.2`
- Models: `PP-OCRv6_medium_det` + `PP-OCRv6_medium_rec`, formula recognition `PP-FormulaNet_plus-M`
- GPU: validated on NVIDIA RTX 4070 Ti SUPER (16 GB) and RTX 5070 (12 GB); peak usage measured at
  ~1.5 GB above baseline for OCR (Prototype 1.3B).

### CPU mode

`compose.cpu.yaml` builds the same Dockerfile with `PGT_COMPUTE=cpu`: `python:3.12.3-slim-bookworm`
with the CPU wheel `paddlepaddle==3.2.2` (linux/amd64 and linux/arm64; see `requirements-cpu.txt`
for why not 3.3), the same `paddleocr`/`paddlex` and the same models. `PGT_PADDLE_DEVICE=cpu` makes
the service run OCR and formulas on the CPU on purpose; `PGT_PADDLE_CPU_THREADS` optionally sets the
thread count. The output matched the GPU service (same line, word and LaTeX texts; boxes within
4 px), at roughly 4-10x the time (`benchmark/cpu-mode-eval/` on the `develop` branch). This is an explicit mode chosen by
the user, not a fallback: the GPU service below still refuses to start on the CPU.

## Running

The service is started by `.\scripts\start.ps1` or `./scripts/start.sh` (`docker compose up`). Model weights are not in
the repository or the image: the first request downloads them into the `paddle-models` volume
(`/root/.paddlex`); every request after that runs entirely offline — no document, page image, or
extracted text is ever sent anywhere outside this machine (see "Local-only / security" below).

```powershell
curl http://127.0.0.1:8008/health
```

Check the response before relying on it for OCR — `status`, `gpuAvailable`,
`modelLoaded` must all be truthy/`"ok"` and `device` must be `"gpu"` (see `GET /health`
below). In CPU mode `gpuAvailable` is `false` (the real value) and the check is instead `status`
`"ok"`, `modelLoaded` true and `device` `"cpu"`; the app and the start scripts apply this same "actually usable" check, not just a bare HTTP 200.

Tests run inside the product image, against the working copy mounted read-only (no host Python
or venv), from the repository root:

```powershell
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/paddle_ocr:/app:ro" -w /app paddle-ocr python -m pytest -q -p no:cacheprovider tests
```

After a change, rebuild and restart the service with `.\scripts\start.ps1 -Rebuild -Service paddle-ocr` (Linux: `./scripts/start.sh --rebuild --service paddle-ocr`).

## API

### `GET /health`

```json
{
  "status": "ok",
  "model": "PP-OCRv6_medium_det+PP-OCRv6_medium_rec",
  "device": "gpu",
  "gpuAvailable": true,
  "modelLoaded": true,
  "error": null
}
```

In CPU mode the response also carries `"cpuThreads"` (the configured count, or `null` for
PaddlePaddle's default).

If the configured GPU is not available at startup, the GPU service **does not silently fall
back to CPU** (PP-OCRv6 medium on CPU takes 27-60s/page — see Prototype 1.3 — an
unacceptable, silent regression for something billed as "the GPU service"). Instead,
`gpuAvailable`/`modelLoaded` are `false`, `error` explains why, `/ocr/page` returns
`503`, and the caller is expected to surface this to the user rather than proceed.

### `POST /ocr/page`

Multipart upload, field name `file`, a PNG (or any Pillow-decodable) page image — render
it with PDF.js first (e.g. `page.render()` at scale=2x into a canvas, then
`canvas.toBlob()`). The service never receives the original PDF, and never writes the
uploaded image to disk — it's decoded in memory and discarded once the request finishes.

Response (stable DTO — a shim over PaddleOCR's own version-specific object shape, so the
browser never depends on Paddle-internal structures directly):

```json
{
  "imageWidth": 1229,
  "imageHeight": 1590,
  "lines": [
    {
      "text": "The spectrum is sampled at 1 nm steps in the 0·4 to 0·8 µm range and at 4 nm steps",
      "confidence": 0.983,
      "bbox": [305, 624, 972, 641],
      "words": [
        { "text": "The", "bbox": [305, 624, 330, 640] },
        { "text": " ", "bbox": [330, 624, 336, 640] }
      ]
    }
  ],
  "timingMs": { "decode": 3.2, "inference": 470.1, "serialize": 0.4, "total": 473.7 }
}
```

`bbox` is always `[x0, y0, x1, y1]` in the *uploaded image's own pixel space* — the
caller is responsible for converting to/from its own coordinate system. See
`web/src/features/ocr/domain/paddleAdapter.ts` for how the browser side does this (selection
rects converted with the existing `NormalizedRect`/`toPixelRect` geometry, then matched
against these line/word boxes) and `web/src/features/ocr/schemas/paddleOcr.schema.ts` for the
Zod validation applied to this response before anything downstream trusts it.

`words` intentionally includes whitespace/punctuation as their own tokens (this is
Paddle's own tokenization, not something this service adds) — concatenating
`words.map(w => w.text)` with **no separator** reproduces `line.text` byte-for-byte, but
joining with spaces does not. Do not `.join(' ')` word text to reconstruct a sentence —
`paddleAdapter.ts` always slices `line.text` itself instead; see the "Selected text
reconstruction" note in `docs/design-notes.md` (Prototype 1.4A) for why.

## Local-only / security

- Published by compose on `127.0.0.1` only (the container listens on the compose network).
- CORS restricted to `http://localhost:5173` / `http://127.0.0.1:5173` (the app) — not `*`.
- No page image is ever written to disk; decoded buffers are discarded after each
  request.
- No external OCR API of any kind is called. Model weights are downloaded once, from
  PaddlePaddle's own official model hub, on first use — not per-request.
- No document text is logged.
- Single request at a time; no queue/concurrency control. Not a problem for this app's
  actual usage pattern (one user, one selection OCR'd at a time), but a known limitation
  worth revisiting if this service is ever asked to serve more than one client at once.
