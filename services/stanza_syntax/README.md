# Stanza syntax authority service (Prototype 2.6G1)

Local-only HTTP wrapper around Stanford Stanza's English dependency parser. Produces
source-grounded dependency tokens only -- no Paper Grammar Tutor five-pattern (S/V/O/C)
semantics. That conversion (`ClauseFrame` -> `PredicateFrame` -> `SentenceCoreSet`) lives in
`web/src/features/grammar/domain/stanzaSyntaxAuthority.ts`, ported from the frozen benchmark
hierarchical adapter (Prototype 2.6F, commit `da6cb57`).

## Why a separate service (not folded into pymupdf-layout/paddle-ocr)

Stanza previously produced a protobuf/environment compatibility warning when its
dependencies were considered alongside the existing PDF-extraction services' own pinned
dependency sets. Rather than risk a dependency conflict for convenience, Stanza gets its own
container with its own pinned `requirements.txt`.

## Pinned versions

- Python 3.12.3 (matches the other local services)
- `stanza==1.14.0`
- English package: `lang="en", package="default"` (resolves to the "combined" UD-English
  models + 1-billion-word character LM) -- this is the exact package identity used to
  generate every frozen benchmark artifact (development 48 / former holdout 24 /
  BLIND_HOLDOUT_V2 24), so production parity depends on not changing it without re-running
  the 96-case parity test.
- `fastapi==0.141.1`, `uvicorn==0.52.3`

## API

`GET /health` -> `{status, engine, serviceVersion, stanzaVersion, lang, package, modelReady}`

`POST /analyze` body `{"text": "..."}` -> `{"tokens": [{id, text, lemma, upos, head, deprel,
start, end}, ...]}`. Source offsets are re-derived from the original request text via
forward scanning (never trusted blindly from Stanza's own `start_char`/`end_char`), matching
the frozen benchmark's own `alignTokensToSource`. `422` on empty/missing text, `503` if the
pipeline failed to load.

## Models (Phase 5)

`PGT_STANZA_MODEL` selects the parser model the service runs; the web app expects the same name
(`VITE_PGT_STANZA_MODEL`, set from the same variable by compose) and rejects a response of another model.

| value | processors |
|---|---|
| `accurate-dep` (default, "Bt") | tokenize / lemma `combined_nocharlm`, pos / depparse `combined_electra-large` (+ google/electra-large-discriminator) |
| `default` (fall-back) | the Stanza `default` package (tokenize / mwt / pos / lemma / depparse) |

Every model is downloaded at Docker **build** time by `provision_models.py` from its official source
(Stanza's download for 1.14.0; electra-large from Hugging Face at the pinned commit
`c13c3df7efadc2162f42588bd28eb4e187d602a5`) and verified against `model-checksums.sha256`; the build
arg `STANZA_MODELS` (compose: `PGT_STANZA_MODELS`, default `default,accurate-dep`) chooses what is
baked in. A running container never downloads (`download_method=None`, `HF_HUB_OFFLINE=1`). Model
weights are never committed. An image containing the models is for local use; distribution to third
parties is on hold (training-data licence question). `/health` and every `/analyze` response report
the model.

## CPU only

The service runs on the CPU and never uses a GPU (PaddleOCR and Ollama do). The image installs
PyTorch from the official CPU index first (`requirements-torch-cpu.txt`, `torch==2.15.0+cpu`), so no
CUDA runtime (nvidia-* packages, triton) is in the image; the build fails if one is. Verified: the CPU
build parses the 293 recorded development inputs identically to the CUDA build (tokens, lemmas, tags,
features, heads, relations; both models), service tests 14/14 per model.

Docker layers go from the least to the most frequently changed (PyTorch, packages, models, code): a
rebuild after a code change reuses the installed packages and the downloaded models.

## Tests

Tests run inside the product image, against the working copy mounted read-only (no host Python
or venv), from the repository root:

```powershell
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/stanza_syntax:/app:ro" -w /app stanza-syntax python -m pytest -q -p no:cacheprovider tests
```

After a change, rebuild and restart the service with `.\scripts\start.ps1 -Rebuild -Service stanza-syntax` (Linux: `./scripts/start.sh --rebuild --service stanza-syntax`).

## Local-only / security

Listens on the compose network inside its container and is published by compose on `127.0.0.1`
only, like every other service of this project. CORS restricted to the app's origins. Sentence text is never sent anywhere
except this local process.
