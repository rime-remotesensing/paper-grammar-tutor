"""CPU mode (PGT_PADDLE_DEVICE=cpu, the image of compose.cpu.yaml): the same OCR and formula models run
on the CPU, chosen at start-up, never as a fallback of the GPU service. These tests mock PaddleOCR /
PaddleX, so they run in either image (and with no GPU)."""
import io
import sys
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image

import main


@pytest.fixture
def cpu_service(monkeypatch):
    received = {}

    def build(**kwargs):
        received.update(kwargs)
        return SimpleNamespace(predict=lambda image: [{"rec_texts": ["x"], "rec_scores": [0.99], "rec_boxes": [[0, 0, 1, 1]]}])

    monkeypatch.setattr(main, "APPLE_BACKEND", False)
    monkeypatch.setattr(main, "DEVICE", "cpu")
    monkeypatch.setattr(main, "state", main._EngineState())
    monkeypatch.setattr(main, "_detect_gpu", lambda: False)
    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=build))
    return received


def _png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (3, 2), "white").save(buf, format="PNG")
    return buf.getvalue()


def test_cpu_service_is_healthy_without_a_gpu_and_says_so(cpu_service):
    with TestClient(main.app) as client:
        health = client.get("/health").json()
    assert health["status"] == "ok"
    assert health["modelLoaded"] is True
    assert health["device"] == "cpu" == cpu_service["device"]
    # gpuAvailable keeps reporting what the runtime sees: no GPU
    assert health["gpuAvailable"] is False
    assert health["error"] is None
    assert health["model"] == "PP-OCRv6_medium_det+PP-OCRv6_medium_rec"
    assert cpu_service["text_detection_model_name"] == main.MODEL_DET
    assert cpu_service["text_recognition_model_name"] == main.MODEL_REC
    assert cpu_service["return_word_box"] is True


def test_cpu_threads_are_passed_only_when_configured(cpu_service, monkeypatch):
    with TestClient(main.app):
        pass
    assert "cpu_threads" not in cpu_service
    monkeypatch.setattr(main, "state", main._EngineState())
    monkeypatch.setattr(main, "CPU_THREADS", 6)
    with TestClient(main.app) as client:
        assert client.get("/health").json()["cpuThreads"] == 6
    assert cpu_service["cpu_threads"] == 6


def test_cpu_service_reads_pages_and_lines(cpu_service):
    with TestClient(main.app) as client:
        page = client.post("/ocr/page", files={"file": ("p.png", _png(), "image/png")})
        lines = client.post("/ocr/lines", files={"files": ("l.png", _png(), "image/png")})
    assert page.status_code == 200 and page.json()["lines"][0]["text"] == "x"
    assert lines.status_code == 200 and lines.json()["lines"][0]["detectionCount"] == 1


def test_cpu_formula_model_loads_on_the_cpu(cpu_service, monkeypatch):
    created = {}

    class Formula:
        def predict(self, image, batch_size=1):
            yield {"rec_formula": "x^2"}

    def create_model(**kwargs):
        created.update(kwargs)
        return Formula()

    monkeypatch.setitem(sys.modules, "paddlex", SimpleNamespace(create_model=create_model))
    with TestClient(main.app) as client:
        result = client.post("/formula", files={"files": ("f.png", _png(), "image/png")})
    assert result.status_code == 200
    assert result.json()["formulas"][0]["latex"] == "x^2"
    assert created == {"model_name": "PP-FormulaNet_plus-M", "device": "cpu"}


def test_engine_failure_on_the_cpu_is_reported_not_hidden(cpu_service, monkeypatch):
    def broken(**kwargs):
        raise RuntimeError("model files missing")

    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=broken))
    with pytest.raises(RuntimeError, match="model files missing"):
        with TestClient(main.app):
            pass


def test_the_gpu_service_still_refuses_to_run_without_its_gpu(monkeypatch):
    monkeypatch.setattr(main, "APPLE_BACKEND", False)
    monkeypatch.setattr(main, "DEVICE", "gpu")
    monkeypatch.setattr(main, "state", main._EngineState())
    monkeypatch.setattr(main, "_detect_gpu", lambda: False)
    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=lambda **kw: pytest.fail("no CPU fallback")))
    with TestClient(main.app) as client:
        health = client.get("/health").json()
        page = client.post("/ocr/page", files={"file": ("p.png", _png(), "image/png")})
    assert health["status"] == "degraded" and health["device"] == "gpu" and health["modelLoaded"] is False
    assert "cpuThreads" not in health
    assert page.status_code == 503 and page.json()["detail"]["error"] == "gpu_unavailable"
