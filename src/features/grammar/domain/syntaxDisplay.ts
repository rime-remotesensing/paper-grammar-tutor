import type { SyntaxAuthorityMeta } from './analyzeSentenceWithSyntaxAuthority.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import { buildStanzaHierarchicalTree } from './stanzaStructureTree.ts'
import type { StructureTreeNode } from './structureTree.ts'
import { validateTreeGrounding, type RejectedSyntaxElement } from './syntaxGrounding.ts'
import type { Projection } from './textProjection.ts'

/**
 * Phase 1 -- what the Basic Skeleton / Structure Tree area may show, decided from the syntax
 * authority status alone. Qwen's S/V/O/C is never an input here: there is no syntax fallback.
 *
 * - 'skeleton': Stanza core passed every check -> S/V/(O/C)/pattern and the Stanza Tree.
 * - 'core-incomplete': Stanza parsed a main predicate but the projected core lacks S or V
 *   (e.g. an imperative). Behaviour unchanged from before Phase 1; explicit handling of
 *   imperatives/implied subjects is Phase 2 work.
 * - 'no-main-predicate': a normal parse with no main-clause predicate (title, heading, noun or
 *   prepositional phrase...). No five-pattern label is shown.
 * - 'syntax-unavailable': the syntax service could not be used.
 * - 'validation-failed': the parse-derived syntax failed structural/grounding checks and is
 *   shown as undetermined rather than partially.
 */
export type SyntaxDisplayState = 'skeleton' | 'core-incomplete' | 'no-main-predicate' | 'syntax-unavailable' | 'validation-failed'

export function deriveSyntaxDisplayState(syntaxAuthority: SyntaxAuthorityMeta, coreIncomplete: boolean): SyntaxDisplayState {
  switch (syntaxAuthority.status) {
    case 'service-unavailable': return 'syntax-unavailable'
    case 'no-main-predicate': return 'no-main-predicate'
    case 'validation-failed': return 'validation-failed'
    case 'ok': return coreIncomplete ? 'core-incomplete' : 'skeleton'
  }
}

/** Japanese notice shown in place of the Basic Skeleton for every non-'skeleton' state. */
export const SYNTAX_DISPLAY_NOTICE: Record<Exclude<SyntaxDisplayState, 'skeleton'>, string> = {
  'core-incomplete': '文の骨格を確定できませんでした。文全体を選び直して、もう一度お試しください。',
  'no-main-predicate': '主節の述語（定形動詞）は見つかりませんでした。論文タイトル・見出し・名詞句などの可能性があるため、文型は表示しません。',
  'syntax-unavailable': '構文解析サービスを利用できないため、文の骨格と構造は表示できません。語彙・表現は引き続き確認できます。',
  'validation-failed': '構文解析の結果を原文に正しく対応付けられなかったため、文の骨格と構造は未確定として表示しません。',
}

/** Independent reading support (vocabulary, expressions) is offered for every state except
 * 'core-incomplete', whose pre-Phase-1 behaviour is intentionally left unchanged. */
export function canShowIndependentReadingSupport(state: SyntaxDisplayState): boolean {
  return state !== 'core-incomplete'
}

export interface DisplayedStructureTree {
  nodes: StructureTreeNode[]
  /** Non-empty when the built Tree failed the grounding invariants and was withheld. */
  rejected: RejectedSyntaxElement[]
}

/**
 * The Structure Tree shown to the user: the Stanza hierarchical Tree when the syntax status is
 * 'ok', otherwise nothing. A Tree containing any element that fails the grounding invariants
 * is withheld as a whole (an undetermined structure is never shown partially).
 */
export function buildDisplayedStructureTree(
  analysisText: string,
  syntaxAuthority: SyntaxAuthorityMeta,
  stanzaTokens: StanzaToken[] | null,
  projection: Projection | null,
): DisplayedStructureTree {
  if (syntaxAuthority.status !== 'ok' || !stanzaTokens) return { nodes: [], rejected: [] }
  const nodes = buildStanzaHierarchicalTree(analysisText, stanzaTokens)
  const rejected = validateTreeGrounding({ text: analysisText, tokens: stanzaTokens, projection }, nodes)
  return rejected.length > 0 ? { nodes: [], rejected } : { nodes, rejected }
}
