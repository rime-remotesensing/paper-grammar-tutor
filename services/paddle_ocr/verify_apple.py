"""Compare production Paddle and Apple backend outputs on identical image crops."""
import argparse
import asyncio
import json
from pathlib import Path

import numpy as np
from PIL import Image

from apple_backend import coreml_options, create_formula, create_ocr
from apple_models import DET, FORMULA, REC, FORMULA_CONFIG, FORMULA_GRAPH, FORMULA_WEIGHTS, formula_artifact_files, sha256


def paddle_ocr(root):
    from paddleocr import PaddleOCR

    return PaddleOCR(
        text_detection_model_name=DET, text_detection_model_dir=str(root / DET),
        text_recognition_model_name=REC, text_recognition_model_dir=str(root / REC),
        use_doc_orientation_classify=False, use_doc_unwarping=False,
        use_textline_orientation=False, return_word_box=True, device="cpu",
        engine="paddle_static", engine_config={"run_mode": "paddle", "cpu_threads": 4},
    )


async def ocr_results(baseline, candidate, images):
    import httpx
    import main

    client = httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://test")
    old_engine = main.state.engine
    results = []
    try:
        for path in images:
            data = path.read_bytes()
            responses = []
            for engine in (baseline, candidate):
                main.state.engine = engine
                page = await client.post("/ocr/page", files={"file": (path.name, data, "image/png")})
                lines = await client.post("/ocr/lines", files={"files": (path.name, data, "image/png")})
                page.raise_for_status()
                lines.raise_for_status()
                responses.append((page.json()["lines"], lines.json()["lines"]))
            (left, left_lines), (right, right_lines) = responses
            def words(items):
                return [[(word["text"], word["bbox"]) for word in line["words"]] for line in items]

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
                "wordBoxesMatch": words(left) == words(right),
                "lineCropsMatch": [
                    (line["text"], line["detectionCount"]) for line in left_lines
                ] == [(line["text"], line["detectionCount"]) for line in right_lines],
                "maxLineConfidenceDelta": max(confidence, default=0),
                "maxWordConfidenceDelta": max(word_confidence, default=None),
            }
            results.append(score)
            print(json.dumps(score, ensure_ascii=True), flush=True)
    finally:
        main.state.engine = old_engine
        await client.aclose()
    return all(
        result["textMatches"] and result["wordBoxesMatch"] and result["lineCropsMatch"]
        for result in results
    )


def formula_results(source, converted, images, options):
    from paddlex import create_model

    if (sha256(source / "inference.pdiparams") != FORMULA_WEIGHTS or
        sha256(source / "inference.json") != FORMULA_GRAPH):
        raise ValueError("Unexpected baseline formula weight SHA-256")
    if any(sha256(directory / "inference.yml") != FORMULA_CONFIG for directory in (source, converted)):
        raise ValueError("Unexpected formula preprocessing/tokenizer configuration")
    baseline = create_model(
        model_name=FORMULA, model_dir=str(source), device="cpu",
        engine="paddle_static", engine_config={"run_mode": "paddle", "cpu_threads": 4},
    )
    candidate = create_formula(converted, options)

    def run(model, array):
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

    matched = True
    for path in images:
        with Image.open(path) as image:
            array = np.asarray(image.convert("RGB"))
        latex, tokens = run(baseline, array)
        try:
            new_latex, new_tokens = run(candidate, array)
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
    parser.add_argument("--write-manifest", action="store_true")
    args = parser.parse_args()
    options = coreml_options() if args.coreml else None
    if args.task == "ocr":
        passed = asyncio.run(ocr_results(paddle_ocr(args.paddle_models), create_ocr(args.onnx_models, options), args.images))
    else:
        passed = formula_results(args.paddle_models, args.onnx_models, args.images, options)
    if args.write_manifest and args.task != "formula":
        parser.error("--write-manifest is available for formula parity only")
    if passed and args.write_manifest:
        manifest = {
            "files": {name: sha256(args.onnx_models / name) for name in formula_artifact_files(args.onnx_models)},
            "sourceWeightsSha256": FORMULA_WEIGHTS,
            "sourceGraphSha256": FORMULA_GRAPH,
            "parityImages": len(args.images),
        }
        (args.onnx_models / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    raise SystemExit(0 if passed else 1)


if __name__ == "__main__":
    main()
