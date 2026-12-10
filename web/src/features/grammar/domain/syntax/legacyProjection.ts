/**
 * Phase 2B — CSR -> the existing SentenceCoreSet (migration-period compatibility projection).
 *
 * The Basic Skeleton, grounding invariants, Reading Guide cache keys and every other consumer of
 * `effectiveCoreSet` keep working unchanged; they now receive a projection of the CSR's first
 * unit instead of the converter's raw output. For an ordinary complete sentence the projection is
 * identical to what buildSentenceCoreSetFromStanzaTokens produced before (same spans, same
 * presentation texts, same pattern) -- the CSR's top clause IS that converter's output.
 *
 * Differences are deliberate and only where the CSR knows more:
 *  - an implied subject (imperative "you") or an UNCERTAIN subject is projected as `subject: null`
 *    -- the legacy shape cannot carry "implied", and an uncertain subject must not be displayed
 *    as a confirmed one;
 *  - a phrase unit (no predicate) projects to the empty core set.
 */
import type { PredicateCore, SentenceCoreSet, Span } from '../../schemas/grammarAnalysis.schema.ts'
import { derivePattern } from '../derivePattern.ts'
import { primaryUnitOf, topClauseOf, type CanonicalSyntax, type Element } from './canonicalSyntax.ts'

const EMPTY: SentenceCoreSet = { subject: null, subjectHead: null, subjectPresentationText: null, predicateCores: [] }

const span = (e: Element | null): Span | null => (e ? { text: e.text, start: e.start, end: e.end } : null)

export function projectCanonicalSyntaxToCoreSet(csr: CanonicalSyntax | null): SentenceCoreSet {
  const unit = primaryUnitOf(csr)
  if (!csr || !unit) return EMPTY
  const clause = topClauseOf(unit)
  if (!clause || clause.predicates.length === 0) return EMPTY
  const first = clause.predicates[0]!
  const subjectElement = first.subject?.realization === 'overt' ? first.subject.element : null
  const headToken = subjectElement ? csr.tokens.find((t) => t.id === subjectElement.headTokenId) : undefined
  const predicateCores: PredicateCore[] = clause.predicates.map((p, idx) => {
    const core = {
      verb: span(p.verb),
      indirectObject: span(p.indirectObject),
      object: span(p.object),
      complement: span(p.complement),
    }
    return {
      predicateCoreId: `predicate-${idx + 1}`,
      relation: idx === 0 ? 'main' : 'coordinated',
      connector: span(p.connector),
      ...core,
      indirectObjectPresentationText: p.indirectObject?.presentationText ?? null,
      objectPresentationText: p.object?.presentationText ?? null,
      complementPresentationText: p.complement?.presentationText ?? null,
      pattern: derivePattern(core),
    }
  })
  return {
    subject: span(subjectElement),
    subjectHead: headToken ? { text: headToken.text, start: headToken.start, end: headToken.end } : null,
    subjectPresentationText: subjectElement?.presentationText ?? null,
    predicateCores,
  }
}
