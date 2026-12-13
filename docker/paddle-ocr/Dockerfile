# PGT_COMPUTE selects what the OCR and formula models run on: gpu (compose.yaml) or cpu (compose.cpu.yaml).
# Only the base stage differs; the OCR packages, the service code and the models are the same.
ARG PGT_COMPUTE=gpu

# GPU: PaddlePaddle's CUDA image (linux/amd64, NVIDIA GPU; its paddle does not import without the driver).
FROM paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9 AS base-gpu

# CPU: PaddlePaddle's CPU wheel on Debian (linux/amd64 and linux/arm64), without CUDA or any other GPU
# runtime. OpenCV (paddlex) needs libGL and GLib; PaddlePaddle needs OpenMP.
FROM python:3.12.3-slim-bookworm AS base-cpu
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 \
 && rm -rf /var/lib/apt/lists/*
COPY services/paddle_ocr/requirements-cpu.txt /tmp/requirements-cpu.txt
RUN python -m pip install --no-cache-dir -r /tmp/requirements-cpu.txt \
 && python -c "import paddle; assert not paddle.device.is_compiled_with_cuda(), 'a CUDA build of paddle was installed'; print('paddle', paddle.__version__)"
# The image runs its models on the CPU only (services/paddle_ocr/main.py PGT_PADDLE_DEVICE).
ENV PGT_PADDLE_DEVICE=cpu

FROM base-${PGT_COMPUTE}

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /app
COPY services/paddle_ocr/requirements.txt ./requirements.txt
RUN python -m pip install --no-cache-dir -r requirements.txt
# Phase 6.2: formula recognition (PP-FormulaNet_plus) decoder dependencies -- a layer of its own, so
# the large OCR layers above stay cached. The formula model itself is downloaded on first use into
# the paddle-models volume (/root/.paddlex), like the OCR models.
COPY services/paddle_ocr/requirements-formula.txt ./requirements-formula.txt
RUN python -m pip install --no-cache-dir -r requirements-formula.txt
COPY services/paddle_ocr/main.py ./main.py

EXPOSE 8008
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8008"]
