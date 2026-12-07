"""Phase 4 — evaluation-only Stanza service for the parser comparison (NOT product code).

Runs in a throw-away container of the product stanza image with the work-drive data mounted at
/data (models, HF cache, transformers). /analyze returns EXACTLY the product's token format
(`_ground_tokens` is a verbatim copy of services/stanza_syntax/main.py) so the unchanged Phase 3
TypeScript code can consume it; condition C / D add the constituency tree.

Env: P4_CONFIG = A | B | C | D | Bt ; P4_DEVICE = cpu | cuda
Extra endpoints (built lazily, so they never affect the resource measurement of /analyze):
  /ssplit  - the same tokenizer model WITH sentence splitting (sentence count check)
  /pretok  - pos/lemma/depparse on gold words (UAS/LAS against a human treebank)
"""
from __future__ import annotations

import os
import time
from typing import Any

T_IMPORT = time.perf_counter()
import stanza  # noqa: E402
import torch  # noqa: E402
from fastapi import FastAPI  # noqa: E402
from pydantic import BaseModel  # noqa: E402

A ={"tokenize": "combined_nocharlm", "pos": "combined_charlm", "lemma": "combined_nocharlm", "depparse": "combined_charlm"}
B = {"tokenize": "combined_charlm", "pos": "combined_electra-large", "lemma": "combined_charlm", "depparse": "combined_electra-large"}
CONFIGS: dict[str, dict[str, str]] = {
    "A": A,
    "B": B,
    "C": {**A, "constituency": "ptb3-revised_charlm"},
    "D": {**B, "constituency": "ptb3-revised_electra-large"},
    "Bt": {"tokenize": A["tokenize"], "lemma": A["lemma"], "pos": B["pos"], "depparse": B["depparse"]},
}
CONFIG = os.environ.get("P4_CONFIG", "A")
DEVICE = os.environ.get("P4_DEVICE", "cpu")
PROCESSORS = CONFIGS[CONFIG]
USE_GPU = DEVICE == "cuda"
# transformers is imported only where a transformer model is used (A / C stay like production)
TRANSFORMERS_VERSION = None
if any("electra" in m for m in PROCESSORS.values()):
    import transformers  # noqa: E402
    TRANSFORMERS_VERSION = transformers.__version__


def _mem() -> dict[str, Any]:
    out: dict[str, Any] = {}
    try:
        with open("/proc/self/status", encoding="utf-8") as f:
            for line in f:
                if line.startswith(("VmRSS", "VmHWM")):
                    k, v = line.split(":", 1)
                    out[k] = int(v.strip().split()[0]) // 1024  # MiB
    except OSError:
        pass
    if USE_GPU and torch.cuda.is_available():
        out["cudaAllocatedMiB"] = torch.cuda.memory_allocated() // 2**20
        out["cudaReservedMiB"] = torch.cuda.memory_reserved() // 2**20
        out["cudaMaxAllocatedMiB"] = torch.cuda.max_memory_allocated() // 2**20
    return out


MEM_BEFORE = _mem()
T0 = time.perf_counter()
PIPELINE = stanza.Pipeline(lang="en", processors=PROCESSORS, package=None, tokenize_no_ssplit=True,
                           use_gpu=USE_GPU, download_method=None, verbose=False)
INIT_MS = round((time.perf_counter() - T0) * 1000)
IMPORT_MS = round((T0 - T_IMPORT) * 1000)
MEM_AFTER_LOAD = _mem()
_aux: dict[str, Any] = {}

app = FastAPI(title="Phase 4 Stanza comparison service (evaluation only)")


class AnalyzeRequest(BaseModel):
    text: str


class PretokRequest(BaseModel):
    sentences: list[list[str]]


def _ground_tokens(text: str, sentence) -> list[dict[str, Any]]:
    """Verbatim logic of services/stanza_syntax/main.py `_ground_tokens` (dict instead of model)."""
    tokens: list[dict[str, Any]] = []
    cursor = 0
    for word in (w for token in sentence.tokens for w in token.words):
        while cursor < len(text) and text[cursor].isspace():
            cursor += 1
        found = text.find(word.text, cursor)
        if found < 0:
            found = text.find(word.text)
        if found >= 0:
            start = found
            end = found + len(word.text)
        else:
            token = next(t for t in sentence.tokens if word in t.words)
            start = token.start_char if token.start_char is not None else cursor
            end = token.end_char if token.end_char is not None else start + len(word.text)
        tokens.append({
            "id": word.id if isinstance(word.id, int) else word.id[0], "text": word.text, "lemma": word.lemma,
            "upos": word.upos, "head": word.head, "deprel": word.deprel, "start": start, "end": end,
            "feats": word.feats, "xpos": word.xpos,
        })
        cursor = end
    return tokens


def _tree(node, counter: list[int]) -> Any:
    if not node.children:
        counter[0] += 1
        return {"w": counter[0] - 1, "t": node.label}
    return {"l": node.label, "c": [_tree(ch, counter) for ch in node.children]}


@app.get("/health")
def health():
    return {
        "status": "ok", "config": CONFIG, "device": DEVICE, "processors": PROCESSORS,
        "stanzaVersion": stanza.__version__, "torchVersion": torch.__version__, "transformersVersion": TRANSFORMERS_VERSION,
        "cudaAvailable": torch.cuda.is_available(), "torchThreads": torch.get_num_threads(),
        "importMs": IMPORT_MS, "initMs": INIT_MS, "memBefore": MEM_BEFORE, "memAfterLoad": MEM_AFTER_LOAD, "memNow": _mem(),
    }


@app.post("/analyze")
def analyze(request: AnalyzeRequest):
    t = time.perf_counter()
    doc = PIPELINE(request.text)
    parse_ms = (time.perf_counter() - t) * 1000
    if len(doc.sentences) == 0:
        return {"tokens": [], "parseMs": parse_ms, "sentences": 0}
    s = doc.sentences[0]
    out: dict[str, Any] = {"tokens": _ground_tokens(request.text, s), "parseMs": parse_ms, "sentences": len(doc.sentences)}
    if "constituency" in PROCESSORS:
        counter = [0]
        out["constituency"] = _tree(s.constituency, counter)
        out["constituencyLeaves"] = counter[0]
        out["words"] = len(s.words)
    return out


@app.post("/ssplit")
def ssplit(request: AnalyzeRequest):
    if "ssplit" not in _aux:
        _aux["ssplit"] = stanza.Pipeline(lang="en", processors={"tokenize": PROCESSORS["tokenize"]}, package=None,
                                         use_gpu=USE_GPU, download_method=None, verbose=False)
    doc = _aux["ssplit"](request.text)
    return {"sentences": [{"start": s.tokens[0].start_char, "end": s.tokens[-1].end_char, "text": s.text} for s in doc.sentences]}


@app.post("/pretok")
def pretok(request: PretokRequest):
    if "pretok" not in _aux:
        procs = {k: v for k, v in PROCESSORS.items() if k in ("tokenize", "pos", "lemma", "depparse")}
        _aux["pretok"] = stanza.Pipeline(lang="en", processors=procs, package=None, tokenize_pretokenized=True,
                                         use_gpu=USE_GPU, download_method=None, verbose=False)
    doc = _aux["pretok"](request.sentences)
    return {"sentences": [[{"text": w.text, "upos": w.upos, "head": w.head, "deprel": w.deprel} for w in s.words] for s in doc.sentences]}
