import type { StructureTreeNode } from './structureTree.ts'

/**
 * Presentation-only coordination grouping of Tree siblings: which sibling rows are drawn together in
 * one box with the connector ("and" / "or" / ...) shown once, before the member it introduces.
 *
 * Phase 5: grouping uses only the coordination the Tree builder recorded (syntax/clauseTree.ts):
 * the predicates of one clause, the members of one coordinated slot, the items of one list, and
 * coordinated clauses / subject branches that carry their connector. The former regex detection on
 * the text between siblings (needed for the removed LLM-driven Tree) is gone.
 */
export interface CoordinationGroup {
  members: StructureTreeNode[]
  /** The connector before each member; null where the source has none (a comma-only boundary).
   * Index 0 is the first part of a correlative pair ("not only" of "not only A but also B"), else null. */
  boundaryConnectors: (string | null)[]
}

export type SiblingRenderItem = { kind: 'group'; group: CoordinationGroup } | { kind: 'node'; node: StructureTreeNode }

/** Siblings coordinated by construction share a family key; a clause family groups only when every
 * later member carries its connector. */
function familyOf(node: StructureTreeNode): { key: string; structural: boolean } | null {
  switch (node.role) {
    case 'predicate':
    case 'coordinatedPredicate': return { key: 'predicate', structural: true }
    case 'coordinationMember': return { key: 'member', structural: true }
    case 'enumerationMember': return { key: 'item', structural: true }
    case 'subject': return { key: 'clause', structural: false }
    case 'clause': return node.clauseType === 'coordinate' || node.clauseType === 'main' ? { key: 'clause', structural: false } : null
    default: return null
  }
}

export function layoutSiblingsWithCoordinationGroups(siblings: readonly StructureTreeNode[]): SiblingRenderItem[] {
  const sorted = [...siblings].sort((a, b) => a.start - b.start)
  const items: SiblingRenderItem[] = []
  let i = 0
  while (i < sorted.length) {
    const family = familyOf(sorted[i]!)
    let j = i + 1
    while (family && j < sorted.length) {
      if (familyOf(sorted[j]!)?.key === family.key) { j++; continue }
      // an element shared by the predicates before it ("augmented and resampled THE DATA and tuned ...")
      // stays inside the box when a further predicate follows, so the coordination is not split
      let k = j
      while (k < sorted.length && sorted[k]!.sharedBy) k++
      if (family.key === 'predicate' && k > j && k < sorted.length && familyOf(sorted[k]!)?.key === family.key) { j = k; continue }
      break
    }
    const run = sorted.slice(i, j)
    const grouped = family !== null && run.length >= 2 && (family.structural || run.slice(1).every((m) => m.connector))
    if (grouped) items.push({ kind: 'group', group: { members: run, boundaryConnectors: run.map((m, k) => (k === 0 ? m.correlativeLead?.text ?? null : m.connector?.text ?? null)) } })
    else for (const node of run) items.push({ kind: 'node', node })
    i = j
  }
  return items
}
