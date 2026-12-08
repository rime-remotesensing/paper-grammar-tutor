import type { SyntaxAuthorityMeta } from './syntaxTrack.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from './structureTree.ts'
import { validateTreeGrounding, type RejectedSyntaxElement } from './syntaxGrounding.ts'
import type { Projection } from './textProjection.ts'
import type { SentenceCoreSet } from '../schemas/grammarAnalysis.schema.ts'
import type { CanonicalSyntax, SyntaxToken } from './syntax/canonicalSyntax.ts'
import { buildClauseTree } from './syntax/clauseTree.ts'
import { buildPhraseTree } from './syntax/phraseStructureTree.ts'
import { checkSkeletonTreeConsistency, relabelUncertainSubjects, type SkeletonTreeMismatch } from './syntax/skeletonTreeConsistency.ts'

export interface DisplayedStructureTree {
  nodes: StructureTreeNode[]
  /** Non-empty when the built Tree failed the grounding invariants and was withheld. */
  rejected: RejectedSyntaxElement[]
  /** Basic Skeleton elements with no same-span, same-role Tree node (reported). */
  skeletonMismatches: SkeletonTreeMismatch[]
}

/** CSR tokens of one unit, in the parser-token shape the Tree builders read (unit-local heads). */
function unitTokensOf(csr: CanonicalSyntax, unitIndex: number): StanzaToken[] {
  return csr.tokens
    .filter((t: SyntaxToken) => t.unitIndex === unitIndex)
    .map((t) => ({ id: t.id, text: t.text, lemma: null, upos: t.upos, head: t.head, deprel: t.deprel, start: t.start, end: t.end, feats: t.feats }))
}

/**
 * The Structure Tree shown to the user, built from the CSR (Phase 5: the same analysis, the same
 * constituent rules and the same normalised parse as the Basic Skeleton):
 *  - a phrase unit (title, heading, noun / prepositional phrase) -> its head and direct dependents
 *    (syntax/phraseStructureTree.ts);
 *  - a label-only unit before a sentence ("Table 3.") -> one label node;
 *  - a clause-like unit -> the clause Tree (syntax/clauseTree.ts);
 * one Tree per unit, in order. A Tree containing any element that fails the grounding invariants is
 * withheld as a whole (an undetermined structure is never shown partially); an input whose primary
 * unit is 'undetermined' (self-contradictory parse) shows no Tree.
 */
export function buildDisplayedStructureTree(
  analysisText: string,
  syntaxAuthority: SyntaxAuthorityMeta,
  stanzaTokens: StanzaToken[] | null,
  projection: Projection | null,
  syntax?: CanonicalSyntax | null,
  coreSet?: SentenceCoreSet | null,
): DisplayedStructureTree {
  const none: DisplayedStructureTree = { nodes: [], rejected: [], skeletonMismatches: [] }
  if (!stanzaTokens || !syntax || syntax.status !== 'parsed') return none
  if (syntaxAuthority.status === 'service-unavailable' || syntaxAuthority.status === 'validation-failed') return none
  const primary = syntax.units[syntax.primaryUnitIndex] ?? syntax.units[0]
  if (!primary || primary.kind === 'undetermined') return none

  const nodes: StructureTreeNode[] = []
  for (const unit of syntax.units) {
    if (unit.index < syntax.primaryUnitIndex) {
      nodes.push({ text: analysisText.slice(unit.start, unit.end), role: 'label', start: unit.start, end: unit.end, children: [] })
    } else if (unit.phrase) {
      nodes.push(...buildPhraseTree(unit.phrase))
    } else if (unit.kind !== 'undetermined') {
      nodes.push(...buildClauseTree(analysisText, unitTokensOf(syntax, unit.index)))
    }
  }
  const uncertainSubjects = syntax.units.flatMap((u) => u.clauses.flatMap((c) => c.predicates.map((p) => p.subject)))
    .flatMap((a) => (a?.realization === 'uncertain' ? [{ start: a.element.start, end: a.element.end }] : []))
  const shown = relabelUncertainSubjects(nodes, uncertainSubjects)
  const rejected = validateTreeGrounding({ text: analysisText, tokens: stanzaTokens, projection }, shown)
  if (rejected.length > 0) return { nodes: [], rejected, skeletonMismatches: [] }
  return { nodes: shown, rejected, skeletonMismatches: primary.phrase ? [] : checkSkeletonTreeConsistency(coreSet, shown) }
}
