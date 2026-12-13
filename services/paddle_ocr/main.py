"""Prototype 1.4A -- PaddleOCR local OCR service (technical spike).

Not wired into the production "OCRで読み直す" flow. Runs entirely on localhost, loads
PP-OCRv6 medium once at startup on the configured device, and reuses the same engine instance for
every request. The device is fixed when the service starts (PGT_PADDLE_DEVICE): "gpu" (compose.yaml,
the CUDA image) or "cpu" (compose.cpu.yaml, the CPU image). A GPU service deliberately refuses to
fall back to the CPU if its GPU is unavailable (see `_init_engine`): the slower CPU inference would
be a silent regression for anyone expecting "the GPU service". CPU mode is chosen explicitly instead.

Local-only by design: published on 127.0.0.1 only (compose.yaml), never writes the uploaded page
image to disk, and discards decoded buffers as soon as each request is done.
"""

import io
import os
import threading
import time
from contextlib import asynccontextmanager
from typing import Optional

import numpy as np
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel

MODEL_DET = "PP-OCRv6_medium_det"
MODEL_REC = "PP-OCRv6_medium_rec"
DEVICE = os.environ.get("PGT_PADDLE_DEVICE", "gpu")
if DEVICE not in ("gpu", "cpu"):
    raise RuntimeError(f"PGT_PADDLE_DEVICE must be 'gpu' or 'cpu', not {DEVICE!r}")
# CPU mode: the threads of the OCR and formula inference (PaddlePaddle's cpu_threads); unset = Paddle's
# default. Not used on the GPU.
CPU_THREADS = int(os.environ.get("PGT_PADDLE_CPU_THREADS") or 0) or None
APPLE_BACKEND = os.environ.get("PGT_PADDLE_BACKEND") == "coreml"
# Phase 6.2: formula recognition (image -> LaTeX). PP-FormulaNet_plus-M was selected by measurement
# (benchmark/phase6-eval on the evaluation branch): every display formula of the test set rendered,
# median ~0.5 s per formula on the RTX 5070, ~0.5 GB GPU memory (L: same accuracy, ~0.8 GB; S:
# fast but 8 of 37 display formulas unrenderable). Loaded on first use, not at start-up, so the OCR
# service starts as before and a session that never selects a formula never loads it.
FORMULA_MODEL = os.environ.get("PGT_FORMULA_MODEL", "PP-FormulaNet_plus-M")

# Only the dev Vite server may call this service -- see README "CORS" section.
ALLOWED_ORIGINS = ["http://localhost:5173", "http://127.0.0.1:5173"]


class _EngineState:
    engine: Optional[object] = None
    gpu_available: bool = False
    init_error: Optional[str] = None
    formula_model: Optional[object] = None
    formula_error: Optional[str] = None
    gpu_placement: Optional[dict] = None
    formula_gpu_placement: Optional[dict] = None
    formula_lock = threading.Lock()
    formula_predict_lock = threading.Lock()


state = _EngineState()


def _detect_gpu() -> bool:
    import paddle

    return bool(paddle.device.is_compiled_with_cuda()) and paddle.device.cuda.device_count() > 0


def _paddle_cpu_options() -> dict:
    return {"cpu_threads": CPU_THREADS} if DEVICE == "cpu" and CPU_THREADS else {}


def _init_engine() -> None:
    if APPLE_BACKEND:
        try:
            from apple_backend import create_apple_ocr

            state.engine, state.gpu_placement = create_apple_ocr()
            state.gpu_available = True
        except Exception as exc:
            state.init_error = f"Apple GPU OCR unavailable: {exc}"
        return
    try:
        state.gpu_available = _detect_gpu()
    except Exception as exc:  # defensive: paddle import/detection itself failing
        state.init_error = f"GPU detection failed: {exc}"
        state.gpu_available = False
        return

    # CPU mode never needs a GPU: gpuAvailable keeps reporting what paddle sees (False with the CPU build).
    if DEVICE == "gpu" and not state.gpu_available:
        state.init_error = "GPU not available (paddle.device.cuda.device_count() == 0)"
        return

    from paddleocr import PaddleOCR

    state.engine = PaddleOCR(
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        text_detection_model_name=MODEL_DET,
        text_recognition_model_name=MODEL_REC,
        device=DEVICE,
        return_word_box=True,
        **_paddle_cpu_options(),
    )
    # Prototype 1.5I: this single page-pipeline instance also serves the selected-line
    # high-resolution second-pass (/ocr/lines) -- Prototype 1.5D/1.5H's separate
    # recognition-only model (paddlex.create_model(MODEL_REC)) was removed after
    # Prototype 1.5H's benchmark found the full det+rec pipeline more accurate on line
    # crops than recognition-only, at acceptable latency (~35ms/line vs ~13ms/line). A
    # single PaddleOCR instance's public .predict() handles both full-page and small
    # line-crop images without any special handling (confirmed in Prototype 1.5H) --
    # no second model instance, and no private API access, was needed to make this work.


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _init_engine()
    yield


app = FastAPI(title="Paper Grammar Tutor - PaddleOCR local service (spike)", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class WordDTO(BaseModel):
    text: str
    confidence: Optional[float] = None
    bbox: list[float]


class LineDTO(BaseModel):
    text: str
    confidence: float
    bbox: list[float]
    words: list[WordDTO]


class PageResultDTO(BaseModel):
    imageWidth: int
    imageHeight: int
    lines: list[LineDTO]
    timingMs: dict[str, float]


class LineRecognitionResultDTO(BaseModel):
    """Full-pipeline (det+rec) result for one line-crop image (Prototype 1.5I). Order in
    the response's `lines` list always matches the order the crop files were uploaded in
    -- callers reconstruct top-to-bottom order themselves before uploading.

    Each crop is expected to contain exactly one physical line (the caller already
    identified line boundaries from the 2x page-wide pass before cropping). `text`/
    `confidence` are only populated when detection found exactly one text region;
    `detectionCount != 1` means the crop's line result could not be trusted (0 = nothing
    detected, >1 = the crop unexpectedly split into multiple regions) and the caller
    must treat that line as a failure rather than silently combining multiple results."""

    text: Optional[str] = None
    confidence: Optional[float] = None
    detectionCount: int


class LinesResultDTO(BaseModel):
    lines: list[LineRecognitionResultDTO]
    timingMs: dict[str, float]


@app.get("/health")
def health():
    return {
        "status": "ok" if state.engine is not None else "degraded",
        "model": f"{MODEL_DET}+{MODEL_REC}",
        "device": DEVICE,
        "gpuAvailable": state.gpu_available,
        **({"cpuThreads": CPU_THREADS} if DEVICE == "cpu" else {}),
        "modelLoaded": state.engine is not None,
        "error": state.init_error,
        "formulaModel": FORMULA_MODEL,
        "formulaModelLoaded": state.formula_model is not None,
        "formulaError": state.formula_error,
        **({
            "backend": "coreml",
            "gpuPlacement": state.gpu_placement,
            "formulaGpuPlacement": state.formula_gpu_placement,
        } if APPLE_BACKEND else {}),
    }


def _unavailable_error() -> str:
    """The 503 error code of the OCR endpoints when the engine did not load ("gpu_unavailable" kept for the GPU)."""
    return "gpu_unavailable" if DEVICE == "gpu" else "engine_unavailable"


def to_bbox(values) -> list[float]:
    """Normalizes a Paddle box array to axis-aligned [x0, y0, x1, y1] floats.

    `rec_boxes` / `text_word_boxes` are already axis-aligned 4-value arrays in the
    Paddle version this service pins (verified empirically -- see docs/design-notes.md,
    Prototype 1.4A). This still defensively collapses a 4-point polygon ([x,y] x4) to its
    bounding box, in case a future Paddle version reintroduces polygon-only output.
    """
    flat = [float(v) for v in np.asarray(values).reshape(-1)]
    if len(flat) == 4:
        return flat
    xs = flat[0::2]
    ys = flat[1::2]
    return [min(xs), min(ys), max(xs), max(ys)]


@app.post("/ocr/page", response_model=PageResultDTO)
async def ocr_page(file: UploadFile = File(...)):
    if state.engine is None:
        raise HTTPException(
            status_code=503,
            detail={"error": _unavailable_error(), "message": state.init_error or "OCR engine not initialized"},
        )

    t_start = time.monotonic()
    raw = await file.read()
    try:
        image = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail={"error": "invalid_image", "message": str(exc)}) from exc
    width, height = image.size
    array = np.array(image)
    del raw, image  # discard the encoded upload and decoded PIL image as soon as possible

    t_decode_done = time.monotonic()
    try:
        results = state.engine.predict(array)
    except Exception as exc:
        raise HTTPException(status_code=500, detail={"error": "ocr_failed", "message": str(exc)}) from exc
    finally:
        del array  # discard the raw pixel buffer once inference has consumed it
    t_inference_done = time.monotonic()

    lines: list[LineDTO] = []
    for res in results:
        texts = res.get("rec_texts", [])
        scores = res.get("rec_scores", [])
        boxes = res.get("rec_boxes", [])
        word_texts = res.get("text_word") or []
        word_boxes = res.get("text_word_boxes") or []
        for i, text in enumerate(texts):
            words: list[WordDTO] = []
            if i < len(word_texts) and i < len(word_boxes):
                for wt, wb in zip(word_texts[i], word_boxes[i]):
                    words.append(WordDTO(text=wt, bbox=to_bbox(wb)))
            lines.append(
                LineDTO(
                    text=text,
                    confidence=float(scores[i]) if i < len(scores) else 0.0,
                    bbox=to_bbox(boxes[i]) if i < len(boxes) else [0.0, 0.0, 0.0, 0.0],
                    words=words,
                )
            )
    t_serialize_done = time.monotonic()

    return PageResultDTO(
        imageWidth=width,
        imageHeight=height,
        lines=lines,
        timingMs={
            "decode": round((t_decode_done - t_start) * 1000, 1),
            "inference": round((t_inference_done - t_decode_done) * 1000, 1),
            "serialize": round((t_serialize_done - t_inference_done) * 1000, 1),
            "total": round((t_serialize_done - t_start) * 1000, 1),
        },
    )


@app.post("/ocr/lines", response_model=LinesResultDTO)
async def ocr_lines(files: list[UploadFile] = File(...)):
    """Prototype 1.5I: uses the same full det+rec page pipeline as /ocr/page (not a
    separate recognition-only model -- see docs/design-notes.md, Prototype 1.5H, for the
    benchmark that found the full pipeline more accurate on line crops at acceptable
    latency, and Prototype 1.5I for why a second model instance turned out to be
    unnecessary rather than merely slower). The caller has already identified which
    physical line(s) a selection touches (from the existing /ocr/page result) and
    uploads one pre-cropped image per line, in top-to-bottom order. The uploaded crops
    are never written to disk, matching /ocr/page.
    """
    if state.engine is None:
        raise HTTPException(
            status_code=503,
            detail={"error": _unavailable_error(), "message": state.init_error or "OCR engine not initialized"},
        )
    if not files:
        raise HTTPException(status_code=400, detail={"error": "empty_request", "message": "No line images were uploaded."})

    t_start = time.monotonic()
    results: list[LineRecognitionResultDTO] = []
    for f in files:
        raw = await f.read()
        try:
            image = Image.open(io.BytesIO(raw)).convert("RGB")
        except Exception as exc:
            raise HTTPException(status_code=400, detail={"error": "invalid_image", "message": str(exc)}) from exc
        array = np.array(image)
        del raw, image
        try:
            preds = list(state.engine.predict(array))
        except Exception as exc:
            raise HTTPException(status_code=500, detail={"error": "ocr_failed", "message": str(exc)}) from exc
        finally:
            del array

        # Each crop is one physical line; flatten every detected text region across all
        # returned pages/results for this single image into one count. Exactly 1 is the
        # only trustworthy outcome -- 0 (nothing detected) or >1 (the crop unexpectedly
        # split) are both reported as a failure for this line rather than guessed at by
        # concatenating multiple regions (see docstring above).
        detected_texts: list[str] = []
        detected_scores: list[float] = []
        for res in preds:
            detected_texts.extend(res.get("rec_texts", []))
            detected_scores.extend(res.get("rec_scores", []))

        if len(detected_texts) == 1:
            results.append(LineRecognitionResultDTO(
                text=detected_texts[0],
                confidence=float(detected_scores[0]) if detected_scores else None,
                detectionCount=1,
            ))
        else:
            results.append(LineRecognitionResultDTO(
                text=None,
                confidence=None,
                detectionCount=len(detected_texts),
            ))
    t_done = time.monotonic()

    return LinesResultDTO(
        lines=results,
        timingMs={"total": round((t_done - t_start) * 1000, 1)},
    )


class FormulaResultDTO(BaseModel):
    """One formula image's recognition: `latex` on success; `error` when the model produced nothing
    usable (the caller then shows the formula as unrecognised -- it is never silently dropped)."""

    latex: Optional[str] = None
    error: Optional[str] = None
    ms: float


class FormulaResultsDTO(BaseModel):
    model: str
    formulas: list[FormulaResultDTO]
    timingMs: dict[str, float]


def _formula_model():
    """The formula model, loaded once on first use (the same device policy as the OCR engine)."""
    with state.formula_lock:
        if state.formula_model is None and state.formula_error is None:
            if DEVICE == "gpu" and not state.gpu_available:
                state.formula_error = state.init_error or "GPU not available"
            elif state.init_error is not None:
                state.formula_error = state.init_error
            else:
                try:
                    if APPLE_BACKEND:
                        from apple_backend import create_apple_formula

                        if FORMULA_MODEL != "PP-FormulaNet_plus-M":
                            raise ValueError("Apple GPU formula inference requires PP-FormulaNet_plus-M")
                        state.formula_model, state.formula_gpu_placement = create_apple_formula()
                    else:
                        from paddlex import create_model

                        state.formula_model = create_model(model_name=FORMULA_MODEL, device=DEVICE, **_formula_cpu_options())
                except Exception as exc:  # missing dependency / model download failure
                    state.formula_error = f"formula model unavailable: {exc}"
        return state.formula_model


def _formula_cpu_options() -> dict:
    if not _paddle_cpu_options():
        return {}
    from paddlex.inference import PaddlePredictorOption

    return {"pp_option": PaddlePredictorOption(cpu_threads=CPU_THREADS)}


@app.post("/formula", response_model=FormulaResultsDTO)
async def formula(files: list[UploadFile] = File(...)):
    """Phase 6.2: recognises each uploaded formula image (a region the PyMuPDF layout service cut out of
    the PDF page) as LaTeX, in upload order. Images are never written to disk."""
    if not files:
        raise HTTPException(status_code=400, detail={"error": "empty_request", "message": "No formula images were uploaded."})
    t_start = time.monotonic()
    images = [await f.read() for f in files]
    # Loading the model (first use: download + GPU init, ~10 s) and recognising run in a worker
    # thread: the event loop must keep answering /health and the OCR endpoints meanwhile.
    model, t_loaded, out = await run_in_threadpool(_recognize_formulas, images)
    if model is None:
        raise HTTPException(status_code=503, detail={"error": "formula_model_unavailable", "message": state.formula_error})
    t_done = time.monotonic()
    return FormulaResultsDTO(
        model=FORMULA_MODEL,
        formulas=out,
        timingMs={"load": round((t_loaded - t_start) * 1000, 1), "total": round((t_done - t_start) * 1000, 1)},
    )


def _recognize_formulas(images: list[bytes]):
    model = _formula_model()
    t_loaded = time.monotonic()
    if model is None:
        return None, t_loaded, []
    out: list[FormulaResultDTO] = []
    with state.formula_predict_lock:  # one recognition at a time on the shared model
        for raw in images:
            t0 = time.monotonic()
            try:
                array = np.array(Image.open(io.BytesIO(raw)).convert("RGB"))
            except Exception as exc:
                out.append(FormulaResultDTO(error=f"invalid_image: {exc}", ms=0.0))
                continue
            try:
                result = list(model.predict(array, batch_size=1))
                latex = str(result[0]["rec_formula"]).strip() if result else ""
                out.append(FormulaResultDTO(latex=latex or None, error=None if latex else "empty_result", ms=round((time.monotonic() - t0) * 1000, 1)))
            except Exception as exc:
                out.append(FormulaResultDTO(error=f"recognition_failed: {exc}", ms=round((time.monotonic() - t0) * 1000, 1)))
            finally:
                del array
    return model, t_loaded, out
