"""Compare production Paddle and Apple backend outputs on identical image crops."""
import argparse
import asyncio
import json
from pathlib import Path

import numpy as np
from PIL import Image

from apple_backend import coreml_options, create_formula, create_ocr
from apple_models import DET, FORMULA, REC, FORMULA_CONFIG, FORMULA_GRAPH, FORMULA_WEIGHTS, formula_artifact_files, sha256

CPU_SETTINGS = {"engine": "paddle_static", "engine_config": {"run_mode": "paddle", "cpu_threads": 4}}


def paddle_ocr(root, cuda=False):
    from paddleocr import PaddleOCR

    return PaddleOCR(
        text_detection_model_name=DET, text_detection_model_dir=str(root / DET),
        text_recognition_model_name=REC, text_recognition_model_dir=str(root / REC),
        use_doc_orientation_classify=False, use_doc_unwarping=False,
        use_textline_orientation=False, return_word_box=True, device="gpu" if cuda else "cpu",
        **({} if cuda else CPU_SETTINGS),
    )


async def ocr_results(baseline, candidate, images, baseline_url=None):
    import httpx
    import main

    def words(items):
        return [[(word["text"], word["bbox"]) for word in line["words"]] for line in items]

    results = []
    transport = httpx.ASGITransport(app=main.app)
    old_engine = main.state.engine
    async with (
        httpx.AsyncClient(transport=transport, base_url="http://test") as local,
        httpx.AsyncClient(base_url=baseline_url or "http://test", timeout=420) as remote,
    ):
        async def request(client, path, data):
            page = await client.post("/ocr/page", files={"file": (path.name, data, "image/png")})
            lines = await client.post("/ocr/lines", files={"files": (path.name, data, "image/png")})
            page.raise_for_status()
            lines.raise_for_status()
            return page.json()["lines"], lines.json()["lines"]

        for path in images:
            data = path.read_bytes()
            try:
                main.state.engine = baseline
                left, left_lines = await request(remote if baseline_url else local, path, data)
                main.state.engine = candidate
                right, right_lines = await request(local, path, data)
            finally:
                main.state.engine = old_engine

            left_words, right_words = words(left), words(right)
            aligned_boxes = [
                (left_box, right_box)
                for left_line, right_line in zip(left_words, right_words)
                if [text for text, _ in left_line] == [text for text, _ in right_line]
                for (_, left_box), (_, right_box) in zip(left_line, right_line)
            ]
            word_scores = (
                (a["confidence"], b["confidence"])
                for l1, l2 in zip(left, right)
                for a, b in zip(l1["words"], l2["words"])
            )
            word_confidence = [abs(a - b) for a, b in word_scores if a is not None and b is not None]
            confidence = [
                abs(a["confidence"] - b["confidence"]) for a, b in zip(left, right)
            ]
            score = {
                "file": str(path),
                "lineCount": [len(left), len(right)],
                "textMatches": [line["text"] for line in left] == [line["text"] for line in right],
                "wordBoxesMatch": left_words == right_words,
                "changedAlignedWordBoxes": sum(a != b for a, b in aligned_boxes),
                "maxAlignedWordBoxDeltaPx": max(
                    (abs(a - b) for left_box, right_box in aligned_boxes
                     for a, b in zip(left_box, right_box)), default=None,
                ),
                "lineCropsMatch": [
                    (line["text"], line["detectionCount"]) for line in left_lines
                ] == [(line["text"], line["detectionCount"]) for line in right_lines],
                "maxLineConfidenceDelta": max(confidence, default=0),
                "maxWordConfidenceDelta": max(word_confidence, default=None),
                "maxCropConfidenceDelta": max(
                    (abs(a["confidence"] - b["confidence"]) for a, b in zip(left_lines, right_lines)
                     if a["confidence"] is not None and b["confidence"] is not None), default=None,
                ),
            }
            results.append(score)
            print(json.dumps(score, ensure_ascii=True), flush=True)
    return all(
        result["textMatches"] and result["wordBoxesMatch"] and result["lineCropsMatch"]
        for result in results
    )


def formula_baseline(source, cuda=False):
    from paddlex import create_model

    if (sha256(source / "inference.pdiparams") != FORMULA_WEIGHTS or
        sha256(source / "inference.json") != FORMULA_GRAPH):
        raise ValueError("Unexpected baseline formula weight SHA-256")
    if sha256(source / "inference.yml") != FORMULA_CONFIG:
        raise ValueError("Unexpected formula preprocessing/tokenizer configuration")
    return create_model(
        model_name=FORMULA, model_dir=str(source), device="gpu" if cuda else "cpu",
        **({} if cuda else CPU_SETTINGS),
    )


def formula_output(model, array):
    predictor = getattr(model, "_predictor", model)
    runner = predictor.runner
    outputs = []

    def capture(*args, **kwargs):
        result = runner(*args, **kwargs)
        outputs.append(np.asarray(result[0]).reshape(-1).tolist())
        return result

    predictor.runner = capture
    try:
        value = list(model.predict(array, batch_size=1))[0]["rec_formula"]
        if len(outputs) != 1 or not outputs[0]:
            raise RuntimeError("Formula runner did not produce a token sequence")
        return value, outputs
    finally:
        predictor.runner = runner


def formula_results(source, converted, images, options, cuda=False):
    if sha256(converted / "inference.yml") != FORMULA_CONFIG:
        raise ValueError("Unexpected formula preprocessing/tokenizer configuration")
    baseline = formula_baseline(source, cuda)
    candidate = create_formula(converted, options)

    matched = True
    for path in images:
        with Image.open(path) as image:
            array = np.asarray(image.convert("RGB"))
        latex, tokens = formula_output(baseline, array)
        try:
            new_latex, new_tokens = formula_output(candidate, array)
        except Exception as exc:
            print(json.dumps({"file": str(path), "paddleLatex": latex, "onnxError": str(exc)}), flush=True)
            matched = False
            continue
        print(json.dumps({
            "file": str(path), "paddleLatex": latex, "onnxLatex": new_latex,
            "tokensMatch": tokens == new_tokens,
        }), flush=True)
        matched &= latex == new_latex and tokens == new_tokens
    return matched


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", choices=["ocr", "formula"])
    parser.add_argument("paddle_models", type=Path)
    parser.add_argument("onnx_models", type=Path)
    parser.add_argument("images", nargs="+", type=Path)
    parser.add_argument("--coreml", action="store_true")
    parser.add_argument("--cuda-baseline", action="store_true", help="Use the product's Paddle CUDA settings")
    parser.add_argument("--ocr-baseline-url", help="Compare with a running product OCR service")
    parser.add_argument("--write-manifest", action="store_true")
    args = parser.parse_args()
    if args.ocr_baseline_url and args.task != "ocr":
        parser.error("--ocr-baseline-url is available for OCR parity only")
    if args.write_manifest and args.task != "formula":
        parser.error("--write-manifest is available for formula parity only")
    options = coreml_options() if args.coreml else None
    if args.task == "ocr":
        baseline = None if args.ocr_baseline_url else paddle_ocr(args.paddle_models, args.cuda_baseline)
        passed = asyncio.run(ocr_results(baseline, create_ocr(args.onnx_models, options), args.images, args.ocr_baseline_url))
    else:
        passed = formula_results(args.paddle_models, args.onnx_models, args.images, options, args.cuda_baseline)
    if passed and args.write_manifest:
        manifest = {
            "files": {name: sha256(args.onnx_models / name) for name in formula_artifact_files(args.onnx_models)},
            "sourceWeightsSha256": FORMULA_WEIGHTS,
            "sourceGraphSha256": FORMULA_GRAPH,
            "parityImages": len(args.images),
        }
        (args.onnx_models / "manifest.json").write_bytes((json.dumps(manifest, indent=2) + "\n").encode("utf-8"))
    raise SystemExit(0 if passed else 1)


if __name__ == "__main__":
    main()
