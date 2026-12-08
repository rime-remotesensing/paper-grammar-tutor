import type { StructureDisplayRole, StructureTreeNode } from './structureTree.ts'

export interface StructureNodePresentation {
  text: string
  start: number
  end: number
}

/**
 * What a Tree node shows on its own row: its presentation span when the builder set one (the head
 * part of a constituent whose clauses are its children; an empty presentation for a pure container),
 * otherwise its own grounded span. Phase 5: the Tree builder decides this from the parse; the former
 * text-offset repairs for the removed LLM-driven Tree (single-child complement prefixes, lossless
 * complement presentation) are gone with that Tree.
 */
export function deriveStructureNodePresentation(node: StructureTreeNode): StructureNodePresentation {
  return node.presentationSpan ?? { text: node.text, start: node.start, end: node.end }
}

/** True when a clause-level node shows a header row (its marker and clause label) while its
 * children show its content. Collapsed, the same node shows its whole text instead. */
export function showsClauseHeader(node: StructureTreeNode): boolean {
  return node.clauseType !== undefined && node.children.length > 0
}

export const STRUCTURE_NODE_ROLE_LABEL: Record<StructureDisplayRole, string> = {
  subject: '主語',
  predicate: '述語',
  coordinatedPredicate: '並列述語',
  openingModifier: '前置き',
  supplement: '補足・同格',
  relativeClause: '関係節',
  postmodifier: '後置修飾',
  indirectObject: '間接目的語',
  object: '目的語',
  complement: '補語',
  modifier: '修飾',
  clause: '節',
  other: '他',
  enumeration: '列挙',
  expletive: '形式主語',
  coordinationMember: '並列要素',
  enumerationMember: '列挙項目',
  phraseHead: '中心の名詞句',
  phrasePreposition: '前置詞',
  label: '番号・ラベル',
}

/** Label of a node: a clause-level node is named by its clause kind (「副詞節（従属節）」「関係節」
 * 「名詞節（目的語）」...), every other node by its role. */
export function structureNodeLabel(node: StructureTreeNode): string {
  if (node.roleLabel) return node.roleLabel
  if (node.clauseLabel) {
    // a clause filling an argument slot keeps the slot in its label ("名詞節（目的語）")
    return node.clauseLabel
  }
  return STRUCTURE_NODE_ROLE_LABEL[node.role]
}
