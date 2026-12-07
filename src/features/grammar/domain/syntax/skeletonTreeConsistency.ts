/**
 * Phase 2B — invariant between the Basic Skeleton and the Structure Tree during the migration
 * period, while the clause Tree is still built by the existing stanzaStructureTree.ts rather than
 * projected from the CSR: every element the Basic Skeleton shows (S, V, IO, O, C of the primary
 * predicate) must appear in the Tree as a node with the SAME analysis span and a compatible role.
 * (Measured on the 176 recorded evaluation parses before this check existed: 418/418 agree.)
 * A mismatch is reported, never silently repaired.
 */
import type { SentenceCoreSet, Span } from '../../schemas/grammarAnalysis.schema.ts'
import type { StructureDisplayRole, StructureTreeNode } from '../structureTree.ts'

export interface SkeletonTreeMismatch {
  slot: 'subject' | 'verb' | 'indirectObject' | 'object' | 'complement'
  text: string
  start: number
  end: number
}

const COMPATIBLE: Record<SkeletonTreeMismatch['slot'], readonly StructureDisplayRole[]> = {
  subject: ['subject'],
  verb: ['predicate', 'coordinatedPredicate'],
  indirectObject: ['indirectObject'],
  object: ['object'],
  complement: ['complement'],
}

function flatten(nodes: readonly StructureTreeNode[]): StructureTreeNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)])
}

export function checkSkeletonTreeConsistency(coreSet: SentenceCoreSet | null | undefined, nodes: readonly StructureTreeNode[]): SkeletonTreeMismatch[] {
  if (!coreSet || nodes.length === 0) return []
  const all = flatten(nodes)
  const primary = coreSet.predicateCores[0]
  const slots: Array<[SkeletonTreeMismatch['slot'], Span | null | undefined]> = [
    ['subject', coreSet.subject],
    ['verb', primary?.verb],
    ['indirectObject', primary?.indirectObject],
    ['object', primary?.object],
    ['complement', primary?.complement],
  ]
  const out: SkeletonTreeMismatch[] = []
  for (const [slot, span] of slots) {
    if (!span) continue
    const found = all.some((n) => n.start === span.start && n.end === span.end && COMPATIBLE[slot].includes(n.role))
    if (!found) out.push({ slot, text: span.text, start: span.start, end: span.end })
  }
  return out
}

/**
 * The clause Tree is built by the existing builder from the raw parse, which knows nothing about
 * the CSR's uncertainty decisions. A subject the CSR marked UNCERTAIN (e.g. a selection starting
 * "of the proposed approach was evaluated ...") must not be labelled "subject" in the Tree while
 * the Basic Skeleton withholds it: the node is kept (it is source text) but relabelled 'other'.
 */
export function relabelUncertainSubjects(nodes: readonly StructureTreeNode[], uncertainSpans: ReadonlyArray<{ start: number; end: number }>): StructureTreeNode[] {
  if (uncertainSpans.length === 0) return [...nodes]
  const visit = (n: StructureTreeNode): StructureTreeNode => ({
    ...n,
    role: n.role === 'subject' && uncertainSpans.some((u) => u.start === n.start && u.end === n.end) ? 'other' : n.role,
    children: n.children.map(visit),
  })
  return nodes.map(visit)
}
