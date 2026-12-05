# Metric audit (Phase 0 / Phase 1 safety evaluation)

Every number produced by `score.ts` belongs to exactly ONE of the families below. Do not
combine them, and never present a family as something it is not.

| Family | What it compares against | Is it linguistic accuracy? |
|---|---|---|
| **G — gold agreement** | hand-written gold (`cases.ts`, provisional AI-only; 96-sentence repo gold, not re-audited) | provisional only |
| **I — implementation agreement** | another implementation (96-sentence parity, corpus "hard gates", existing Tree flags that are structural) | **no** |
| **N — grounding invariants** | the source text / parser tokens only (no gold) | **no** (well-formedness, not correctness) |
| **P — parser accuracy** | gold dependency/constituency trees | **not measured** (no gold trees exist) |
| **C — converter accuracy** | gold trees fed to the converter | **not measured** (no gold trees exist) |
| **R — runtime** | wall clock, call counts, resource samples | n/a |

## Metric definitions

| Metric | Family | Unit / numerator | Denominator | Exclusions / caveats |
|---|---|---|---|---|
| fabricated / ungrounded displayed elements | N | displayed skeleton slots + Structure Tree nodes (non-empty text) failing: offsets out of range (`ungrounded-offsets`), text≠slice (skeleton only), end not on a token boundary (`subword-or-misaligned`), or internal token shown (`placeholder-leak`: `MATH_EXPR`, `[EQUATION`, `the formula` when absent from the source) | count of elements (no denominator) | Tree text-mismatch is not counted (Tree text may be a presentation form). Only what is DISPLAYED is checked. |
| wrong-role elements | G | displayed, grounded slot ≠ gold slot (citation-insensitive text comparison); for non-clausal gold, every displayed slot | count | depends on provisional gold |
| correct display | G | clause gold: skeleton shown and S, V, IO, O, C, pattern all match; non-clausal gold: state `no-main-predicate` | all cases with gold (= all scored cases) | `core-failure` / `validation-failed` on a clause gold count as NOT correct |
| undetermined | R/G-free | skeleton not shown (any notice state), excluding `analysis-error` | all cases | — |
| false rejection | G | clause gold, skeleton withheld (`validation-failed` or `no-main-predicate`) although the parser-derived core matches the gold | clause-gold cases | **depends on the gold judgement**: if the gold is wrong, a "false rejection" may be a correct rejection and vice versa |
| non-clausal shown as complete | G | candidate gold has no main finite predicate (or non-clausal kind) and a skeleton with a verb is shown | candidates with such gold (20) | provisional gold |
| complete-sentence skeleton (slot rates) | G | slot match | clause-gold cases where a skeleton was shown (slot rates) / all clause-gold cases (item rate) | slot denominators shrink when skeletons are withheld — read together with undetermined |
| existing Tree flags (`evaluateTree`) | mixed G/I | flags per case | corpus96 cases whose analysis text equals the raw text and whose Tree is shown | cases altered by normalization (citations, equations) are excluded because gold offsets are on the raw text |
| reading support (vocabulary / expressions / translation / Tree shown) | R | cases where shown / succeeded | all cases | expression *quality* is not judged |
| parity (96 sentences) | I | converter output == frozen adapter output on regenerated parses | 96 | change detection only |
| LLM calls, timings, resources | R | — | — | runs are sequential; GPU numbers are whole-GPU |

## Triage labels

`score.ts` attaches a heuristic `triage` label to gold mismatches (pipeline fallback / parser
suspect / converter: marked or non-finite root / unresolved). It is a pointer for inspection,
not a measurement of parser vs converter error — that needs gold trees (families P and C).
