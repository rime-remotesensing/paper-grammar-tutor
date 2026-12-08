# Phase 5 evaluation criteria (fixed before any Phase 5 code change)

## Conditions

| | parser | conversion (CSR / Structure Tree / vocabulary role) |
|---|---|---|
| A0 | A = Stanza 1.14.0 `default` (current product) | current (main `df3a938`) |
| B0 | Bt = A's tokenizer + lemma, `default_accurate` electra-large pos + depparse | current |
| A1 | A | after Phase 5 |
| B1 | Bt | after Phase 5 |

Raw parser outputs are the Phase 4 records (`baselines/phase4-2026-12-08/raw/{A,Bt}-cpu.jsonl`) for the
294 Phase 4 inputs (293 distinct texts); the held-out set below is parsed once per parser after the
implementation is frozen. Each condition gets its own parse lookup (keyed by condition and text); the
product caches are reset between conditions and keyed by the parser identity.

Model effect = B0 vs A0 (and B1 vs A1). Conversion effect = A1 vs A0 (and B1 vs B0).

## Data

- Development (rules may be checked against these): the 294 Phase 4 inputs. The 57 Phase 4 "new"
  cases (n01–n57) and the five known issues (k1–k5) have been looked at in Phase 4 and are
  **development data from now on**, not held-out.
- Held-out (never used to adjust rules): `cases-phase5-heldout.ts`, 40 sentences, provisional gold
  written by an AI annotator before any Phase 5 change. Fixed by sha256 in `FIXED.txt`.

## Measures (all computed mechanically from what the product would display)

1. Display state and input kind (CSR unit kind of the primary unit).
2. Five pattern, S / V / O / C texts (Basic Skeleton) against the provisional gold slots
   (alternatives with `||`, outer punctuation ignored).
3. Structure Tree:
   - **missing content**: content tokens (not punctuation, not removed citations) of the analysed
     sentence that are not visible in any Tree node (presentation text of a node, or the text of a
     leaf). Counted per case and in total.
   - **duplicates**: content tokens shown by two nodes that are not ancestor / descendant of each
     other (sibling overlap), plus identical sibling rows.
   - **grounding**: every node passes the existing grounding invariants (token-aligned, source-backed,
     no partial synthetic run); any rejection = Tree withheld (counted as a display failure).
   - **structure checks** of the held-out gold: clause-level nodes for `clauses`, coordinations for
     `coord`, words of `visible`.
   - **cycles / ordering**: children nested within the Tree are a tree by construction; siblings in
     source order.
   - **skeleton–Tree consistency**: every Basic Skeleton element has a Tree node with the same span
     and role (existing check, number of mismatches).
4. Highlight: node interaction spans map back to source ranges (no synthetic-only span).
5. Vocabulary: part of speech / verb form / role of each candidate unit; held-out `roles` checks
   (e.g. a subordinate predicate must be shown as the predicate of a subordinate clause, never as a
   modifier word of the main verb).
6. Reading Guide targets derived from the Tree (count, kinds, targets whose text changed) — the LLM is
   not called; the impact is measured on the targets that would be sent.
7. Display failures: `validation-failed`, Tree withheld, `undetermined`.

## Judgement of changed cases

Every case whose displayed structure changes between two conditions is listed with both displays and
judged by the AI as better / worse / neutral with a one-line reason (provisional, AI-only; a human
review is required before treating it as final). The 22 better, 13 worse cases and `d34` of Phase 4
(B vs A) are re-checked individually under A1 / B1.

## Adoption rules for Bt (B1)

1. No new display failure of B1 relative to A1 (validation-failed / Tree withheld / undetermined).
2. Source grounding unchanged: no grounding rejection, no relaxed check.
3. No serious regression of an existing correct display: B1 vs A1 judged worse ≤ better / 2 and no
   loss of a main-clause S / V / O / C that A1 shows correctly.
4. Overall improvement: B1 ≥ A1 on S / O / C gold agreement (Phase 4 new set + held-out) and on the
   held-out structure checks.
5. Missing content and duplicates of B1 ≤ A1 and ≤ A0.
6. Fewer role confusions (held-out `roles`, k3-type cases).
7. Phase 4 CPU rules hold: normal p95 ≤ 1.0 s, long p95 ≤ 3.0 s, RAM ≤ 4 GB.
8. Local operation: offline start, fall-back to A by configuration.
9. Licences of model, training data and transformer weights checked from primary sources;
   reproducible (pinned versions, checksums).
10. Unit tests, service tests, typecheck, lint and build pass.

If a rule fails, Bt is not adopted and the cause is reported.
