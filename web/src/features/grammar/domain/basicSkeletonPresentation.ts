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

/**
 * Phase 2A (browser verification follow-up) -- the subject head ("（…）" after S) and V are
 * displayed too, and were shown as raw analysis text: for "[式 (3)] gives …" the head token is the
 * surrogate's own noun "formula", so S showed "[式 (3)]（formula）". Both are now rendered from
 * their analysis span BY POSITION (restoreTextForRange): a head inside a recorded surrogate range
 * shows that range's source equation; a head on copied source text (including a source that
 * itself says "The formula") is unchanged. The head is omitted when its rendering equals the
 * displayed subject (the equation itself is the head -- "[式 (3)]（[式 (3)]）" would only repeat
 * it). Nothing searches for the surrogate's spelling.
 */
export function getSubjectHeadDisplayText(
  core: Pick<SentenceCore, 'subject' | 'subjectHead'>,
  displayedSubject: string | undefined,
  projection: Projection,
  sourceText: string,
): string | null {
  const head = core.subjectHead
  if (head === null || core.subject === null) return null
  const text = restoreTextForRange(head.text, head.start, head.end, projection, sourceText)
  const subject = displayedSubject ?? restoreTextForRange(core.subject.text, core.subject.start, core.subject.end, projection, sourceText)
  return text === subject ? null : text
}

/** Phase 2A -- V rendered by position, like every other displayed slot (see above). */
export function getVerbDisplayText(core: Pick<SentenceCore, 'verb'>, projection: Projection, sourceText: string): string | undefined {
  const verb = core.verb
  return verb === null ? undefined : restoreTextForRange(verb.text, verb.start, verb.end, projection, sourceText)
}
