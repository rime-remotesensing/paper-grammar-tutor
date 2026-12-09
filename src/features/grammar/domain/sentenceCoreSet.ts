import type {
  SentenceCore,
  SentenceCoreSet,
  Span,
} from '../schemas/grammarAnalysis.schema.ts'
import { attachDerivedPattern } from './derivePattern.ts'

function overlaps(a: Span, b: Span): boolean {
  return Math.max(a.start, b.start) < Math.min(a.end, b.end)
}










/** Deterministic legacy projection: always the first/main predicate in source order. */
export function projectPrimaryCore(coreSet: SentenceCoreSet): SentenceCore {
  const primary = coreSet.predicateCores[0]
  return attachDerivedPattern({
    subject: coreSet.subject,
    subjectHead: coreSet.subjectHead,
    verb: primary?.verb ?? null,
    indirectObject: primary?.indirectObject ?? null,
    object: primary?.object ?? null,
    complement: primary?.complement ?? null,
  })
}


/** Post-grounding structural validation. Offsets supplied by the model are deliberately not
 * trusted; this runs only after resolveAnalysisSpans has mapped text to source coordinates. */
export function validateGroundedSentenceCoreSet(coreSet: SentenceCoreSet): string[] {
  const issues: string[] = []
  if (coreSet.predicateCores.length === 0) return ['predicateCores must contain at least one core']
  for (const [index, core] of coreSet.predicateCores.entries()) {
    if (index === 0 && core.relation !== 'main') issues.push('predicateCores.0.relation must be main')
    if (index > 0 && core.relation !== 'coordinated') issues.push(`predicateCores.${index}.relation must be coordinated`)
    if (index === 0 && core.connector !== null) issues.push('predicateCores.0.connector must be null')
    if (!core.verb || core.verb.start < 0) continue // existing recovery owns null/ungrounded S/V
    const previous = coreSet.predicateCores[index - 1]
    if (index > 0 && previous?.verb && previous.verb.start >= core.verb.start) {
      issues.push(`predicateCores.${index}.verb is not in source order`)
    }
    for (const earlier of coreSet.predicateCores.slice(0, index)) {
      if (earlier.verb && overlaps(earlier.verb, core.verb)) {
        issues.push(`predicateCores.${index}.verb overlaps another predicate core`)
        break
      }
    }
    if (core.connector && index > 0 && previous?.verb &&
      !(previous.verb.end <= core.connector.start && core.connector.end <= core.verb.start)) {
      issues.push(`predicateCores.${index}.connector is outside the predicate gap`)
    }
  }
  return issues
}
