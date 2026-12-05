import type { SentenceCore, SentenceCoreSet, Span } from '../schemas/grammarAnalysis.schema.ts'
import { restoreTextForRange } from './mathRunPresentation.ts'
import type { Projection } from './textProjection.ts'

/**
 * Prototype 2.6G2-F1 -- Basic Skeleton canonical presentation-text selection, isolated from
 * Structure Tree construction.
 *
 * Basic Skeleton always prefers the citation-free canonical PRESENTATION text produced by the
 * Stanza syntax authority's fine-grained citation pruning (2.6G2.5C4/C4.2) when one is
 * available, falling back to the constituent's own grounded `.text` otherwise -- exactly the
 * fallback the Qwen/LLM pipeline already gets for free, since it never populates these fields
 * (`effectiveCoreSet` may still be the legacy Qwen-derived `SentenceCoreSet` on the
 * legacy-qwen-fallback path; its presentation-text fields are simply always absent there).
 * `??` (never `||`) is deliberate: a genuinely empty string is a valid rendered value and must
 * not be treated the same as "no override".
 *
 * Zero Tree dependency -- this module imports only plain schema types (plus the shared
 * MATH_EXPR text-restoration helper below).
 */
export interface BasicSkeletonDisplayText {
  subject: string | undefined
  indirectObject: string | undefined
  object: string | undefined
  complement: string | undefined
}

export function getBasicSkeletonDisplayText(
  effectiveCoreSet: SentenceCoreSet | null | undefined,
  legacyCore: SentenceCore,
): BasicSkeletonDisplayText {
  const primary = effectiveCoreSet?.predicateCores[0]
  return {
    subject: effectiveCoreSet?.subjectPresentationText ?? legacyCore.subject?.text,
    indirectObject: primary?.indirectObjectPresentationText ?? legacyCore.indirectObject?.text,
    object: primary?.objectPresentationText ?? legacyCore.object?.text,
    complement: primary?.complementPresentationText ?? legacyCore.complement?.text,
  }
}

/**
 * Phase 1 -- restores the internal "MATH_EXPR" Stanza-shielding token in Basic Skeleton text to
 * the source mathematics it stands for, exactly as restoreMathRunsInStructureTree already does
 * for the Structure Tree. Without this, "We set λ = 0.1 ..." displayed O = "MATH_EXPR", a word
 * that does not exist in the source. Only synthetic runs with a recorded source range are
 * restored; nothing else is touched.
 */
export function restoreBasicSkeletonMathRuns(
  display: BasicSkeletonDisplayText,
  core: Pick<SentenceCore, 'subject' | 'indirectObject' | 'object' | 'complement'>,
  projection: Projection,
  sourceText: string,
): BasicSkeletonDisplayText {
  const restore = (text: string | undefined, span: Span | null) =>
    text === undefined || span === null ? text : restoreTextForRange(text, span.start, span.end, projection, sourceText)
  return {
    subject: restore(display.subject, core.subject),
    indirectObject: restore(display.indirectObject, core.indirectObject),
    object: restore(display.object, core.object),
    complement: restore(display.complement, core.complement),
  }
}
