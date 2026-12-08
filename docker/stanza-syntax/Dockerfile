FROM python:3.12.3-slim-bookworm

# Phase 5 -- which parser models are baked into the image (comma-separated):
#   default        Stanza "default" package (tokenize / mwt / pos / lemma / depparse); always included,
#                  the fall-back model (PGT_STANZA_MODEL=default)
#   accurate-dep   "Bt": + default_accurate electra-large pos / depparse, transformers and
#                  google/electra-large-discriminator at the pinned commit (~1.6 GB more)
# The model the service RUNS is chosen at start-up by PGT_STANZA_MODEL (compose.yaml; default Bt).
# An image built with accurate-dep contains the trained Stanza / ELECTRA models: for local use only,
# distribution of such an image to third parties is on hold (training-data licence, see
# benchmark/phase5-eval/KNOWN-LIMITATIONS.md of the evaluation branch).
ARG STANZA_MODELS=default,accurate-dep

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    STANZA_RESOURCES_DIR=/root/stanza_resources \
    HF_HOME=/root/hf-cache

WORKDIR /app
# Layers from the least to the most frequently changed, so a rebuild after a code change reuses the
# installed packages and the downloaded models (only the last COPY is rebuilt):
#   1. PyTorch, CPU-only build (no CUDA runtime: this service never uses a GPU)
#   2. Stanza / service packages (+ transformers for accurate-dep)
#   3. models (official sources, checksums)
#   4. service code
COPY services/stanza_syntax/requirements-torch-cpu.txt ./
RUN python -m pip install --no-cache-dir -r requirements-torch-cpu.txt
COPY services/stanza_syntax/requirements.txt services/stanza_syntax/requirements-accurate.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt \
 && case ",$STANZA_MODELS," in *,accurate-dep,*) python -m pip install --no-cache-dir -r requirements-accurate.txt ;; esac \
 && python -c "import torch; assert torch.version.cuda is None, 'a CUDA build of torch was installed: ' + torch.__version__; print('torch', torch.__version__)" \
 && if python -m pip list 2>/dev/null | grep -iE '^(nvidia-|triton |cuda-)'; then echo 'CUDA packages must not be installed in the Stanza image' >&2; exit 1; fi

# Deterministic model provisioning at build time: every model is downloaded from its official source
# (Stanza's download, Hugging Face at a pinned commit) and checked against model-checksums.sha256;
# a running container never needs network access (download_method=None, HF_HUB_OFFLINE=1).
COPY services/stanza_syntax/provision_models.py services/stanza_syntax/model-checksums.sha256 ./
RUN python provision_models.py "$STANZA_MODELS"

ENV HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1

COPY services/stanza_syntax/main.py ./main.py

EXPOSE 8010
CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8010"]
