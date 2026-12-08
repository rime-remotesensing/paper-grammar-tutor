"""Phase 5 -- build-time model provisioning for the syntax service image (docker/stanza-syntax).

python provision_models.py default[,accurate-dep]

Downloads every model of the selected configurations from the official sources -- Stanza's own
download (resources_1.14.0.json of stanfordnlp/stanza-resources, model files from the
stanfordnlp/stanza-en Hugging Face repository at tag v1.14.0) and google/electra-large-discriminator
from Hugging Face at the pinned commit ELECTRA_REVISION -- and verifies each file against
model-checksums.sha256. Any mismatch fails the build. At run time the service never downloads
(download_method=None, HF_HUB_OFFLINE=1).

ELECTRA_REVISION is the commit of the repository's main branch that was evaluated in Phase 4 / 5
(offline loading reads pytorch_model.bin of that snapshot). Only that snapshot is fetched, and the
cache's refs/main is pointed at it, so Stanza's AutoModel.from_pretrained("google/electra-large-
discriminator") resolves to exactly these files offline -- never to a later commit, never to the
automatic safetensors conversion branch (refs/pr/2).
"""

from __future__ import annotations

import hashlib
import os
import sys
from pathlib import Path

ELECTRA_REPO = "google/electra-large-discriminator"
ELECTRA_REVISION = "c13c3df7efadc2162f42588bd28eb4e187d602a5"
ELECTRA_FILES = ["config.json", "tokenizer.json", "tokenizer_config.json", "vocab.txt", "pytorch_model.bin"]
HERE = Path(__file__).resolve().parent


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _checksums(models: set[str]) -> list[tuple[str, str]]:
    out = []
    for line in (HERE / "model-checksums.sha256").read_text().splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        digest, model, path = line.split()
        if model in models:
            out.append((digest, path))
    return out


def _electra_snapshot() -> Path:
    hf_home = Path(os.environ.get("HF_HOME", Path.home() / ".cache" / "huggingface"))
    return hf_home / "hub" / ("models--" + ELECTRA_REPO.replace("/", "--")) / "snapshots" / ELECTRA_REVISION


def provision(models: set[str]) -> None:
    import stanza

    stanza.download("en", package="default", processors="tokenize,pos,lemma,depparse", verbose=False)
    if "accurate-dep" in models:
        stanza.download("en", package=None, processors={"pos": "combined_electra-large", "depparse": "combined_electra-large"},
                        download_json=False, verbose=False)
        from huggingface_hub import hf_hub_download

        for name in ELECTRA_FILES:
            hf_hub_download(ELECTRA_REPO, name, revision=ELECTRA_REVISION)
        refs = _electra_snapshot().parent.parent / "refs"
        refs.mkdir(parents=True, exist_ok=True)
        (refs / "main").write_text(ELECTRA_REVISION)

    resources = Path(os.environ.get("STANZA_RESOURCES_DIR", Path.home() / "stanza_resources"))
    failures = []
    for digest, path in _checksums(models):
        kind, rel = path.split(":", 1)
        file = resources / rel if kind == "stanza" else _electra_snapshot() / rel
        actual = _sha256(file) if file.exists() else "missing"
        status = "ok" if actual == digest else "MISMATCH"
        print(f"{status} {path} {actual}")
        if actual != digest:
            failures.append(path)
    if failures:
        sys.exit(f"model files differ from model-checksums.sha256: {failures}")


if __name__ == "__main__":
    selected = {m.strip() for m in (sys.argv[1] if len(sys.argv) > 1 else "default").split(",") if m.strip()}
    unknown = selected - {"default", "accurate-dep"}
    if unknown:
        sys.exit(f"unknown model configuration(s): {sorted(unknown)}")
    provision(selected | {"default"})
