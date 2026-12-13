from fastapi.testclient import TestClient
import pytest

import apple_backend
import main


def test_provider_loaded_is_not_gpu_placement():
    with pytest.raises(RuntimeError, match="did not report GPU placement"):
        apple_backend.assess_placement("", [])


def test_major_operator_on_ort_cpu_is_reported():
    report = "Operation: conv, Device Usage: <MLGPUComputeDevice>, Estimated Cost: 0.5"
    with pytest.raises(RuntimeError, match="MatMul"):
        apple_backend.assess_placement(report, ["Reshape", "MatMul"])


def test_cpu_control_flow_is_allowed_with_gpu_model_math():
    output = "Operation: matmul, Device Usage: <MLGPUComputeDevice>, Estimated Cost: 0.5"
    assert apple_backend.assess_placement(output, ["Loop", "Cast"]) == ["matmul"]


def test_gpu_failure_is_reported_with_no_cpu_service(monkeypatch):
    monkeypatch.setattr(main, "APPLE_BACKEND", True)
    monkeypatch.setattr(main, "state", main._EngineState())

    def unavailable():
        raise RuntimeError("Core ML provider is unavailable")

    monkeypatch.setattr(apple_backend, "create_apple_ocr", unavailable)
    with TestClient(main.app) as client:
        health = client.get("/health").json()
        assert health["status"] == "degraded"
        assert not health["gpuAvailable"]
        assert not health["modelLoaded"]
        assert health["gpuPlacement"] is None
        assert "Core ML provider is unavailable" in health["error"]


def test_formula_reuses_the_http_contract_and_loads_once(monkeypatch):
    import io
    from PIL import Image

    monkeypatch.setattr(main, "APPLE_BACKEND", True)
    monkeypatch.setattr(main, "state", main._EngineState())
    monkeypatch.setattr(apple_backend, "create_apple_ocr", lambda: (object(), {"det": ["conv"]}))
    calls = []

    class Formula:
        def predict(self, image, batch_size=1):
            assert image.shape == (2, 3, 3)
            assert batch_size == 1
            yield {"rec_formula": "x+y"}

    def create_formula():
        calls.append(True)
        return Formula(), {"encoder": ["conv"], "decoder": ["matmul"]}

    monkeypatch.setattr(apple_backend, "create_apple_formula", create_formula)
    image = io.BytesIO()
    Image.new("RGB", (3, 2), "white").save(image, format="PNG")
    with TestClient(main.app) as client:
        assert client.get("/health").json()["formulaModelLoaded"] is False
        assert not calls
        for _ in range(2):
            result = client.post("/formula", files={"files": ("formula.png", image.getvalue(), "image/png")})
            assert result.status_code == 200
            assert result.json()["model"] == "PP-FormulaNet_plus-M"
            assert result.json()["formulas"][0]["latex"] == "x+y"
        assert client.get("/health").json()["formulaGpuPlacement"]["decoder"] == ["matmul"]
    assert len(calls) == 1


def test_existing_cuda_path_retains_its_contract(monkeypatch):
    import sys
    from types import SimpleNamespace

    received = {}

    def build(**kwargs):
        received.update(kwargs)
        return object()

    monkeypatch.setattr(main, "APPLE_BACKEND", False)
    monkeypatch.setattr(main, "DEVICE", "gpu")
    monkeypatch.setattr(main, "state", main._EngineState())
    monkeypatch.setattr(main, "_detect_gpu", lambda: True)
    monkeypatch.setitem(sys.modules, "paddleocr", SimpleNamespace(PaddleOCR=build))
    with TestClient(main.app) as client:
        health = client.get("/health").json()
    assert health["status"] == "ok"
    assert health["device"] == received["device"] == "gpu"
    assert health["gpuAvailable"] and health["modelLoaded"]
    assert "backend" not in health
    assert "engine" not in received
    assert received["return_word_box"] is True
