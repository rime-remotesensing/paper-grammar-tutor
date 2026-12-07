# Phase 4 — evaluation criteria (fixed before any comparison model was run)

Written before any of the conditions B / C / D (or A on the new sentences) produced an output.
`cases-phase4.ts` (new held-out sentences + known issues, provisional AI gold) and this file are
fixed by the sha256 recorded in `FIXED.txt`. Neither is edited after the first model run; a
correction found later is recorded as an erratum in the report, never applied silently.

## Conditions

| Id | Stanza 1.14.0 processors (explicit; no package-level loading) | Constituency |
|---|---|---|
| A | tokenize=combined_nocharlm, pos=combined_charlm, lemma=combined_nocharlm, depparse=combined_charlm (= production "default") | — |
| B | tokenize=combined_charlm, pos=combined_electra-large, lemma=combined_charlm, depparse=combined_electra-large (= "default_accurate") | — |
| C | A + constituency=ptb3-revised_charlm | yes |
| D | B + constituency=ptb3-revised_electra-large | yes |
| Bt | A's tokenize + lemma, B's pos + depparse (supplementary: separates the tokenizer change from the parser change) | — |

Same Stanza version, same torch, same image, same service code; `tokenize_no_ssplit=True` like
production. A must reproduce the running production service exactly (parity check) before anything
else is compared.

## Data

1. Existing syntax evaluation assets: every case of `safety-eval/learning-run-cases.ts` (corpus96,
   candidates, phase2a, phase2b, phase3 sets). Cases and DISTINCT analysis texts are counted
   separately (duplicates are parsed once and reported once per distinct text).
2. New held-out set `PHASE4_NEW` (57 sentences, 17 categories) and `PHASE4_KNOWN` (5 known issues):
   provisional gold by an AI annotator; ambiguous readings are listed as alternatives and counted
   separately. This is NOT a human gold standard.
3. Human gold for UAS/LAS: UD English GUM test set (academic documents reported separately), parsed
   with gold tokenization (`tokenize_pretokenized`) so that UAS/LAS measure the parser only; the
   tokenizer is evaluated separately (token boundary F1 against the gold words). Only this set is
   reported as UAS/LAS.

## Metrics

- Raw dependency (new set): root accuracy; dependency checks passed (head AND base relation; the
  head-only rate is reported too); per category; tokenization and sentence count (multi-sentence
  inputs: a separate ssplit-enabled tokenizer pass of the SAME tokenizer model).
- Raw constituency (new set): gold span recall (exact token extent ignoring edge punctuation, label
  in the allowed set), label-agnostic span recall; the same spans derived from the DEPENDENCY tree
  (contiguous subtree yield of the span's head) for comparison; leaves mapped to source offsets (must
  be 100%).
- Agreement between dependency and constituency: for each gold span, (dep-subtree match,
  constituent match) pairs; disagreements are listed, neither parse is taken as truth.
- CSR (A vs B, and A vs Bt): the unchanged Phase 3 product code (projection → CSR → skeleton → tree)
  on each condition's raw output: input kind, Basic Skeleton, five pattern, S/V/O/C spans, Structure
  Tree, modifier attachments, source highlights, vocabulary part of speech. Differences are counted
  on all existing cases; on the new set S/O/C spans are scored against the provisional gold.
- Each difference is attributed: MODEL (the raw parse is wrong / changed) or CONVERSION (the raw
  parse is right but the product output is wrong / lost).
- Resources: init time (cold = first start of a container, warm = repeated), single sentence /
  long sentence / consecutive latency (median, p95) after warm-up, CPU %, RAM, VRAM (before / after
  load), disk; CPU and GPU separately; co-existence with Ollama (Qwen inference time) and PaddleOCR.

## Decision rules (adoption for Phase 5)

A higher-accuracy configuration is recommended only if ALL hold:

1. GUM-academic LAS improves by >= 1.0 point over A, and the new-set dependency check pass rate does
   not drop.
2. On the existing cases, product-visible changes (CSR / skeleton / tree) judged as improvements
   outnumber those judged as regressions, and there is no new hard failure (service error, offset
   that does not reproduce the source, unavailable syntax that A produced).
3. CPU (the product default): warm single-sentence latency p95 <= 1.0 s and long-sentence (50-80
   words) p95 <= 3.0 s through the HTTP service; RAM <= 4 GB for the parser container.
4. GPU is optional: it is recommended only if the parser and the existing services (Ollama
   qwen2.5:7b-instruct, PaddleOCR) fit in VRAM together without Ollama CPU offload or a service
   failure.

Constituency parsing is recommended for Phase 5 only if, on the new set, constituent spans match the
gold clearly better than the dependency-subtree spans for NP / PP / clause / non-finite phrases
(>= 5 points span recall), leaves map 100% to source offsets, and the latency stays within rule 3.
Otherwise it is not introduced.

Implementation / maintenance cost (an extra model of ~1.3 GB, the transformers dependency, the
container image size) is reported and weighed against the measured gain; accuracy on generic
benchmarks alone is never a reason to adopt.
