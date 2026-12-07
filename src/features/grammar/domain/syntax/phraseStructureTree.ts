/**
 * Phase 2B — Structure Tree for a non-clausal unit (noun / prepositional / other phrase),
 * projected from the CSR's PhraseNode: the preposition (if any), the central nominal expression
 * (headPhrase: head word + its own premodifiers), and the head's DIRECT dependents as children. Deeper attachment inside a dependent ("of land cover maps" under
 * "correction" or under "unmixing"?) is deliberately NOT decided: dependency parses do not
 * reliably fix it, and full phrase structure is later work (constituency parsing, Phase 4/5).
 *
 * Every node is a CSR Element: token-grounded, source text only, never synthesized.
 */
import type { StructureDisplayRole, StructureTreeNode } from '../structureTree.ts'
import type { CanonicalSyntax, Element, PhraseDependent, PhraseNode } from './canonicalSyntax.ts'

const ROLE_OF: Record<PhraseDependent['relation'], StructureDisplayRole> = {
  modifier: 'modifier',
  postmodifier: 'postmodifier',
  relativeClause: 'relativeClause',
  appositive: 'supplement',
  coordinate: 'coordinationMember',
  label: 'supplement',
  other: 'other',
}

const node = (e: Element, role: StructureDisplayRole, children: StructureTreeNode[] = []): StructureTreeNode => ({
  text: e.text,
  role,
  start: e.start,
  end: e.end,
  children,
})

export function buildPhraseTree(phrase: PhraseNode): StructureTreeNode[] {
  const before = phrase.dependents.filter((d) => d.relation === 'label' && d.element.end <= phrase.headPhrase.start)
  const under = phrase.dependents.filter((d) => !before.includes(d))
  const children = under.map((d) => {
    const n = node(d.element, ROLE_OF[d.relation])
    return d.connector ? { ...n, connector: { text: d.connector.text, start: d.connector.start, end: d.connector.end } } : n
  })
  // Prepositional phrase: the preposition is its own node (前置詞), the central nominal expression
  // (中心の名詞句) carries the dependents.
  return [
    ...before.map((d) => node(d.element, ROLE_OF[d.relation])),
    ...(phrase.preposition ? [node(phrase.preposition, 'phrasePreposition')] : []),
    node(phrase.headPhrase, 'phraseHead', children),
  ]
}

/** Phrase Trees of every unit, in order. Empty unless EVERY unit is a phrase unit (a mixed input
 * keeps the existing clause Tree builder, which covers the whole parse). */
export function buildPhraseTreeForSyntax(csr: CanonicalSyntax | null): StructureTreeNode[] {
  if (!csr || csr.units.length === 0 || csr.units.some((u) => u.phrase === null)) return []
  return csr.units.flatMap((u) => buildPhraseTree(u.phrase!))
}
