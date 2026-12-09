FROM paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9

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
