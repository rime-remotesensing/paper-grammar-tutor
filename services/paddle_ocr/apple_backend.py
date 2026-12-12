"""PaddleX preprocessing/postprocessing with a native ONNX Runtime backend."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory

from apple_models import DET, FORMULA, REC, verify_formula
from formula_split import SplitRunner

COREML = "CoreMLExecutionProvider"
COREML_OPTIONS = {
    "MLComputeUnits": "CPUAndGPU",
    "ModelFormat": "MLProgram",
    "AllowLowPrecisionAccumulationOnGPU": "0",
    "EnableOnSubgraphs": "1",
}
HEAVY = re.compile(r"(conv|matmul|gemm|attention|linear)", re.IGNORECASE)
PLAN = re.compile(r"Operation: (.*?), Device Usage: (.*?), Estimated Cost:")
SHAPES = {DET: (1, 3, 640, 640), REC: (1, 3, 48, 320), FORMULA: (1, 1, 384, 384)}


def model_root():
    return Path(os.environ["PGT_APPLE_MODEL_DIR"])


def engine_config(options=None):
    if options is None:
        return {"providers": ["CPUExecutionProvider"], "intra_op_num_threads": 4, "log_severity_level": 3}
    return {"providers": [COREML], "provider_options": options, "intra_op_num_threads": 4, "log_severity_level": 3}


def coreml_options():
    import onnxruntime as ort

    if sys.platform != "darwin" or COREML not in ort.get_available_providers():
        raise RuntimeError("Native macOS ONNX Runtime Core ML provider is unavailable")
    return COREML_OPTIONS.copy()


def assess_placement(log, cpu_ops):
    operations = PLAN.findall(log)
    gpu = sorted({op for op, device in operations if HEAVY.search(op) and "gpu" in device.lower()})
    coreml_cpu = {op for op, device in operations if HEAVY.search(op) and "gpu" not in device.lower()}
    cpu = sorted(coreml_cpu | {op for op in cpu_ops if HEAVY.search(op)})
    if not gpu:
        raise RuntimeError("Core ML did not report GPU placement for any major operator")
    if cpu:
        raise RuntimeError(f"Major operators outside Apple GPU: {', '.join(cpu)}")
    return gpu


def probe(model, directory):
    task = subprocess.run(
        [sys.executable, __file__, model, str(directory)],
        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=180,
    )
    if task.returncode:
        raise RuntimeError(f"{model}: placement probe failed: {task.stderr[-1800:]}")
    stages = dict(re.findall(r"PGT_STAGE (\w+)\n(.*?)(?=PGT_STAGE |\Z)", task.stderr, re.DOTALL))
    cpu_ops = json.loads(task.stdout)
    expected = {"encoder", "decoder"} if (directory / "interface.json").is_file() else {"model"}
    if set(cpu_ops) != expected:
        raise RuntimeError(f"{model}: missing runtime profile stages")
    try:
        return {stage: assess_placement(stages.get(stage, ""), ops) for stage, ops in cpu_ops.items()}
    except RuntimeError as exc:
        raise RuntimeError(f"{model}: {exc}") from exc


def create_ocr(root, options=None):
    from paddleocr import PaddleOCR

    return PaddleOCR(
        text_detection_model_name=DET,
        text_detection_model_dir=str(root / DET),
        text_recognition_model_name=REC,
        text_recognition_model_dir=str(root / REC),
        use_doc_orientation_classify=False,
        use_doc_unwarping=False,
        use_textline_orientation=False,
        return_word_box=True,
        device="cpu",
        engine="onnxruntime",
        engine_config=engine_config(options),
    )


class SplitFormulaPredictor:
    def __init__(self, directory, runner):
        from paddlex.inference.models.formula_recognition.predictor import FormulaRecRunnerPredictor

        self._predictor = FormulaRecRunnerPredictor(
            runner=runner, model_dir=str(directory), model_name=FORMULA,
        )

    def predict(self, image, batch_size=1):
        yield from self._predictor(image, batch_size=batch_size)


def ort_session(path, options=None, config=None):
    import onnxruntime as ort

    config = config or ort.SessionOptions()
    config.intra_op_num_threads = 4
    config.log_severity_level = 3
    providers = [(COREML, options)] if options is not None else ["CPUExecutionProvider"]
    session = ort.InferenceSession(str(path), config, providers=providers)
    if options is not None and COREML not in session.get_providers():
        raise RuntimeError("Core ML session initialization failed")
    return session


def create_formula(directory, options=None):
    if (directory / "interface.json").is_file():
        runner = SplitRunner(directory, lambda _, path: ort_session(path, options))
        return SplitFormulaPredictor(directory, runner)
    from paddlex import create_model

    return create_model(
        model_name=FORMULA, model_dir=str(directory), device="cpu",
        engine="onnxruntime", engine_config=engine_config(options),
    )


def create_apple_ocr():
    root = model_root()
    options = coreml_options()
    diagnostics = {
        model: probe(model, root / model) for model in (DET, REC)
    }
    return create_ocr(root, options), diagnostics


def create_apple_formula():
    directory = verify_formula(model_root() / FORMULA)
    options = coreml_options()
    diagnostics = probe(FORMULA, directory)
    return create_formula(directory, options), diagnostics


def profile(model, path):
    import numpy as np
    import onnxruntime as ort

    directory = Path(path)
    options = coreml_options()
    options["ProfileComputePlan"] = "1"
    sessions = {}
    with TemporaryDirectory() as scratch:
        def make_session(stage, model_path):
            print(f"PGT_STAGE {stage}", file=sys.stderr, flush=True)
            config = ort.SessionOptions()
            config.enable_profiling = True
            config.profile_file_prefix = str(Path(scratch) / stage)
            session = ort_session(model_path, options, config)
            sessions[stage] = session
            return session

        if model == FORMULA and (directory / "interface.json").is_file():
            runner = SplitRunner(directory, make_session)
            runner(np.zeros(SHAPES[model], dtype=np.float32))
        else:
            session = make_session("model", directory / "inference.onnx")
            (image,) = session.get_inputs()
            shape = tuple(
                size if isinstance(size, int) and size > 0 else sample
                for size, sample in zip(image.shape, SHAPES[model], strict=True)
            )
            session.run(None, {image.name: np.zeros(shape, dtype=np.float32)})

        cpu_ops = {}
        for stage, session in sessions.items():
            entries = json.loads(Path(session.end_profiling()).read_text(encoding="utf-8"))
            operations = [entry.get("args", {}) for entry in entries if entry.get("cat") == "Node"]
            if not any(args.get("provider") == COREML for args in operations):
                raise RuntimeError(f"{stage}: no Core ML node execution in the runtime profile")
            cpu_ops[stage] = [
                args["op_name"] for args in operations
                if args.get("provider") == "CPUExecutionProvider" and args.get("op_name")
            ]
        print(json.dumps(cpu_ops))


if __name__ == "__main__":
    profile(*sys.argv[1:])
