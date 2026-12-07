import type { SyntaxAuthorityMeta } from './analyzeSentenceWithSyntaxAuthority.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import { buildStanzaHierarchicalTree } from './stanzaStructureTree.ts'
import type { StructureTreeNode } from './structureTree.ts'
import { validateTreeGrounding, type RejectedSyntaxElement } from './syntaxGrounding.ts'
import type { Projection } from './textProjection.ts'
import type { SentenceCoreSet } from '../schemas/grammarAnalysis.schema.ts'
import type { CanonicalSyntax } from './syntax/canonicalSyntax.ts'
import { buildPhraseTreeForSyntax } from './syntax/phraseStructureTree.ts'
import { checkSkeletonTreeConsistency, relabelUncertainSubjects, type SkeletonTreeMismatch } from './syntax/skeletonTreeConsistency.ts'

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
 *
 * Phase 2B: AnalysisResultPanel no longer uses this state (or SYNTAX_DISPLAY_NOTICE /
 * canShowIndependentReadingSupport); the Basic Skeleton area is derived from the CSR by
 * syntax/syntaxView.ts. These remain for the pre-Phase-2B evaluation adapters and their tests,
 * and can be removed with the other legacy code in Phase 3.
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
  /** Phase 2B: Basic Skeleton elements with no same-span, same-role Tree node (reported). */
  skeletonMismatches: SkeletonTreeMismatch[]
}

/**
 * The Structure Tree shown to the user. A Tree containing any element that fails the grounding
 * invariants is withheld as a whole (an undetermined structure is never shown partially).
 *
 * Phase 2B (when the CSR is passed):
 *  - a phrase input (title, heading, noun / prepositional phrase) gets the phrase Tree projected
 *    from the CSR (head + direct dependents, syntax/phraseStructureTree.ts);
 *  - a clause-like input (complete sentence, imperative, subordinate-only, non-finite phrase,
 *    fragment) keeps the existing Stanza hierarchical Tree, checked against the Basic Skeleton
 *    (skeletonTreeConsistency.ts);
 *  - an input whose CSR kind is 'undetermined' (self-contradictory parse) shows no Tree.
 * Without the CSR the pre-Phase-2B behaviour is unchanged (Tree only for status 'ok').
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
  if (!stanzaTokens) return none
  if (syntaxAuthority.status === 'service-unavailable' || syntaxAuthority.status === 'validation-failed') return none
  if (syntax && syntax.units[0]?.kind === 'undetermined') return none
  const phraseNodes = buildPhraseTreeForSyntax(syntax ?? null)
  const uncertainSubjects = (syntax?.units ?? []).flatMap((u) => u.clauses.flatMap((c) => c.predicates.map((p) => p.subject)))
    .flatMap((a) => (a?.realization === 'uncertain' ? [{ start: a.element.start, end: a.element.end }] : []))
  const nodes = phraseNodes.length > 0
    ? phraseNodes
    : syntaxAuthority.status === 'ok' ? relabelUncertainSubjects(buildStanzaHierarchicalTree(analysisText, stanzaTokens), uncertainSubjects) : []
  const rejected = validateTreeGrounding({ text: analysisText, tokens: stanzaTokens, projection }, nodes)
  if (rejected.length > 0) return { nodes: [], rejected, skeletonMismatches: [] }
  return { nodes, rejected, skeletonMismatches: phraseNodes.length > 0 ? [] : checkSkeletonTreeConsistency(coreSet, nodes) }
}
