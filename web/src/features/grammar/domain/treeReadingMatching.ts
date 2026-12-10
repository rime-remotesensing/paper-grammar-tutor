import type { StructureTreeNode } from './structureTree.ts'

export interface SourceSpan {
  start: number
  end: number
}

export function structureTreeNodeSpan(node: StructureTreeNode): SourceSpan {
  return node.presentationSpan
    ? { start: node.presentationSpan.start, end: node.presentationSpan.end }
    : { start: node.start, end: node.end }
}

export function structureTreeNodeKey(node: StructureTreeNode): string {
  return `${node.start}:${node.end}:${node.role}`
}



