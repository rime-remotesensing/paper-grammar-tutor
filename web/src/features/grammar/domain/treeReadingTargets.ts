import type { StructureTreeNode } from './structureTree.ts'
import { restoreTextForRange } from './mathRunPresentation.ts'
import { deriveStructureNodePresentation } from './structureNodePresentation.ts'
import type { Projection } from './textProjection.ts'
import { structureTreeNodeKey, structureTreeNodeSpan } from './treeReadingMatching.ts'

export interface TreeReadingTarget {
  targetId: string
  nodeKey: string
  authoritativeStart: number
  authoritativeEnd: number
  interactionStart: number
  interactionEnd: number
  displayText: string
  authorityText: string
  interactionText: string
  role: StructureTreeNode['role']
  /** Phase 5: the clause kind of a clause-level node (「副詞節（従属節）」「関係節」...). */
  clauseLabel?: string
  parentTargetId: string | null
  parentDisplayText: string | null
  /** Phase 3C: other Tree nodes this target explains (their node keys). A prepositional-phrase
   * target is shown for its 前置詞 node and its 中心の名詞句 node alike. */
  componentNodeKeys?: string[]
  /** Phase 3C: the explanation unit when it differs from the node's own role. */
  unitKind?: 'prepositionalPhrase'
  /** Phase 3C: parse facts for the LLM (readingTargetSyntax.ts); absent until enriched. */
  syntax?: ReadingTargetSyntaxFacts
  /** An element shown beside coordinated predicates (StructureTreeNode.sharedBy): the verbs it belongs
   * to ('all') or may modify ('possible': all of them, or only the last). */
  sharedWith?: { verbs: string[]; scope: 'all' | 'possible' }
}

/** Phase 3C — what the parse says about one Reading Guide target (readingTargetSyntax.ts). */
export interface ReadingTargetSyntaxFacts {
  /** Kind of the unit in Japanese grammar terms, e.g. 「前置詞句」「過去分詞の句（受動態）」「定形の動詞」. */
  unit: string
  /** Grammatical role in the sentence, e.g. "subject", "modifier of a noun". */
  role: string
  head: string | null
  headPos: string | null
  /** "finite" | "non-finite: present participle" | ... ; null for a non-verbal unit. */
  verbForm: string | null
  /** What the unit attaches to (its parent target's text), when it is a modifier. */
  attachesTo: string | null
  coordinated: boolean
  /** Stanza token ids covered by the target. */
  tokenIds: number[]
  uncertain: boolean
  uncertainty: string | null
}

/**
 * Derives compact, stable reading targets from final visible Tree paths. Paths include
 * skipped nodes, so adding/removing a note-eligible sibling never renumbers unrelated
 * descendants. Source labels and every span remain application-owned.
 *
 * Prototype 2.6G2.8M2.2c: `projection`/`sourceText` (optional, for backward compatibility)
 * restore any internal "MATH_EXPR" token inside `interactionText` -- the ONE field here whose
 * text is a raw offset-based slice of `sentence` rather than a tree node's own (separately
 * restorable, see mathRunPresentation.ts) `.text`/`presentationSpan.text`. `displayText`/
 * `authorityText` are already clean as long as the CALLER passed an already-restored `nodes`
 * tree (see AnalysisResultPanel.tsx's own restoration-before-use discipline).
 */
export function deriveTreeReadingTargets(
  nodes: readonly StructureTreeNode[],
  sentence: string,
  projection?: Projection,
  sourceText?: string,
): TreeReadingTarget[] {
  const targets: TreeReadingTarget[] = []

  const visit = (
    node: StructureTreeNode,
    path: readonly number[],
    parentTarget: TreeReadingTarget | null,
    preposition: StructureTreeNode | null = null,
  ) => {
    const targetId = `tree-${path.join('-')}`
    const presentation = deriveStructureNodePresentation(node)
    const interaction = structureTreeNodeSpan(node)
    let currentTarget: TreeReadingTarget | null = null

    if (preposition && node.role === 'phraseHead') {
      // Phase 3C: a prepositional phrase is ONE explanation unit (preposition + 中心の名詞句 + its
      // modifiers), while the Tree keeps the two nodes apart. The target takes the head node's
      // path (stable ids) and is found from either node.
      const start = Math.min(preposition.start, interaction.start)
      const end = Math.max(node.end, interaction.end, subtreeEnd(node))
      const raw = sentence.slice(start, end)
      const text = projection && sourceText ? restoreTextForRange(raw, start, end, projection, sourceText) : raw
      const target: TreeReadingTarget = {
        targetId,
        nodeKey: structureTreeNodeKey(node),
        authoritativeStart: start,
        authoritativeEnd: end,
        interactionStart: start,
        interactionEnd: end,
        displayText: text,
        authorityText: raw,
        interactionText: text,
        role: node.role,
        parentTargetId: parentTarget?.targetId ?? null,
        parentDisplayText: parentTarget?.displayText ?? null,
        componentNodeKeys: [structureTreeNodeKey(preposition), structureTreeNodeKey(node)],
        unitKind: 'prepositionalPhrase',
      }
      targets.push(target)
      currentTarget = target
    } else if (isPedagogicalReadingTarget(node, presentation.text)) {
      const rawInteractionText = sentence.slice(interaction.start, interaction.end)
      const target: TreeReadingTarget = {
        targetId,
        nodeKey: structureTreeNodeKey(node),
        authoritativeStart: node.start,
        authoritativeEnd: node.end,
        interactionStart: interaction.start,
        interactionEnd: interaction.end,
        displayText: presentation.text,
        authorityText: node.text,
        interactionText:
          projection && sourceText
            ? restoreTextForRange(rawInteractionText, interaction.start, interaction.end, projection, sourceText)
            : rawInteractionText,
        role: node.role,
        ...(node.clauseLabel ? { clauseLabel: node.clauseLabel } : {}),
        parentTargetId: parentTarget?.targetId ?? null,
        parentDisplayText: parentTarget?.displayText ?? null,
        ...(node.sharedBy && node.sharedBy.length > 0 ? { sharedWith: { verbs: node.sharedBy.map((v) => v.text), scope: node.sharedScope ?? 'possible' } } : {}),
      }
      targets.push(target)
      currentTarget = target
    }

    node.children.forEach((child, index) => visit(child, [...path, index], currentTarget, precedingPreposition(node.children, index)))
  }

  nodes.forEach((node, index) => visit(node, [index], null, precedingPreposition(nodes, index)))
  return targets
}

/** End of a node together with all its descendants (a phrase target covers its modifiers). */
function subtreeEnd(node: StructureTreeNode): number {
  return node.children.reduce((end, child) => Math.max(end, subtreeEnd(child)), node.end)
}

/** The 前置詞 node immediately before sibling `index`, when that sibling is the 中心の名詞句. */
function precedingPreposition(siblings: readonly StructureTreeNode[], index: number): StructureTreeNode | null {
  const previous = index > 0 ? siblings[index - 1] : undefined
  return previous && previous.role === 'phrasePreposition' && siblings[index]?.role === 'phraseHead' ? previous : null
}

export function treeReadingTargetSignature(targets: readonly TreeReadingTarget[]): string {
  return targets
    .map((target) => [
      target.targetId,
      target.nodeKey,
      target.authoritativeStart,
      target.authoritativeEnd,
      target.interactionStart,
      target.interactionEnd,
      target.displayText,
      target.authorityText,
      target.interactionText,
      target.role,
      target.clauseLabel ?? '',
      target.parentTargetId ?? '',
      target.parentDisplayText ?? '',
      (target.componentNodeKeys ?? []).join(','),
      target.unitKind ?? '',
      target.sharedWith ? `${target.sharedWith.scope}=${target.sharedWith.verbs.join(',')}` : '',
      target.syntax ? JSON.stringify(target.syntax) : '',
    ].join(':'))
    .join('|')
}

export function findTreeReadingTargetForNode(
  node: StructureTreeNode | null,
  targets: readonly TreeReadingTarget[],
): TreeReadingTarget | null {
  if (!node) return null
  const nodeKey = structureTreeNodeKey(node)
  return targets.find((target) => target.nodeKey === nodeKey || (target.componentNodeKeys ?? []).includes(nodeKey)) ?? null
}

function isPedagogicalReadingTarget(node: StructureTreeNode, displayText: string): boolean {
  const authority = node.text.trim()
  const display = displayText.trim()
  if (!authority || !display || isCitationLike(authority) || isCitationLike(display)) return false

  const wordCount = (authority.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length
  if (node.role === 'predicate' || node.role === 'coordinatedPredicate') {
    if (/^(?:am|is|are|was|were|be|been|being)$/i.test(authority)) return false
    return wordCount > 1 || node.children.length > 0
  }

  if (node.role === 'subject') {
    return wordCount > 1 || /\b(?:and|or|nor)\b/i.test(authority) || node.children.length > 1
  }

  if (node.role === 'openingModifier' || node.role === 'supplement' || node.role === 'relativeClause' || node.role === 'clause') {
    return true
  }

  return wordCount > 1 || node.children.length > 0
}

function isCitationLike(text: string): boolean {
  const trimmed = text.trim()
  if (/^\[(?:\d+[a-z]?)(?:\s*[-–—,]\s*\d+[a-z]?)*\][.,;:]?$/i.test(trimmed)) return true
  return /^\([^)]*(?:\bet\s+al\.|\b(?:19|20)\d{2}[a-z]?)\)[.,;:]?$/i.test(trimmed)
}
