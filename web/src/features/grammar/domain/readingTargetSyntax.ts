import type { SentenceCore } from '../schemas/grammarAnalysis.schema.ts'
import { expressionCandidates } from './expressionCandidates.ts'
import type { AnalysisSession } from './analysisSession.ts'
import { normalizeEquationPlaceholdersForAnalysis } from './equationPlaceholder.ts'
import { projectPrimaryCore } from './sentenceCoreSet.ts'
import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from './structureTree.ts'
import type { SyntaxTrackResult } from './syntaxTrack.ts'
import type { Projection } from './textProjection.ts'
import { deriveTreeReadingTargets, type ReadingTargetSyntaxFacts, type TreeReadingTarget } from './treeReadingTargets.ts'
import { grammarTokensOf, verbForm } from './vocabularyGrammar.ts'

/**
 * Phase 3C — the Reading Guide is told what the parse already knows about each target, so the
 * LLM explains meaning and reading order instead of re-deriving the syntax from scratch (and
 * contradicting the Tree, e.g. calling a noun a verb). For every target: the unit kind (noun
 * phrase, prepositional phrase, participle phrase ...), its role in the sentence, its head word
 * and part of speech, the verb form (finite / participle / gerund / to-infinitive), what it
 * attaches to, whether it contains coordination, the Stanza token ids -- and whether any of this
 * is uncertain (the target is not one connected unit in the parse, or an -ing form is ambiguous),
 * in which case the prompt forbids stating the relation as certain.
 *
 * Facts are derived from tags and relations only; nothing depends on a particular word.
 */

const base = (deprel: string) => deprel.split(':')[0] ?? deprel

/** Phase 3C: the facts are given in the Japanese grammar terms the explanation should use (in
 * English the model copied labels such as "noun phrase" into the guidance or rendered "phrase" as
 * the Chinese 短語). */
const ROLE: Partial<Record<StructureTreeNode['role'] | string, string>> = {
  subject: '主語',
  predicate: '述語（文の中心）',
  coordinatedPredicate: '並列された述語（主語を共有）',
  object: '目的語',
  indirectObject: '間接目的語',
  complement: '補語',
  openingModifier: '文頭の修飾語句',
  supplement: '句読点で区切られた補足',
  relativeClause: '名詞を修飾する関係詞節',
  postmodifier: '名詞を後ろから修飾',
  phraseHead: '句の中心',
  enumeration: '列挙',
  coordinationMember: '並列された要素の一つ',
  enumerationMember: '列挙の項目',
  clause: '節',
  label: '図表番号などのラベル',
  modifier: '修飾語句',
}

function roleOf(target: TreeReadingTarget, head: StanzaToken | null): string {
  const role = baseRoleOf(target, head)
  // an element written after coordinated predicates and read with them (the Tree shows it beside them)
  const shared = target.sharedWith
  if (!shared) return role
  const verbs = shared.verbs.map((v) => `「${v}」`).join('')
  return shared.scope === 'all'
    ? `${role}（並列する述語${verbs}に共通）`
    : `${role}（並列する述語${verbs}の全体、または「${shared.verbs.at(-1)}」だけに係る。どちらかは文脈で判断）`
}

function baseRoleOf(target: TreeReadingTarget, head: StanzaToken | null): string {
  if (target.unitKind === 'prepositionalPhrase' && target.parentTargetId === null) return '入力全体（前置詞句）'
  // Phase 5: a clause-level target is named by its clause kind (the Tree shows the same label)
  if (target.clauseLabel) return target.clauseLabel
  if (target.role === 'modifier' && head) {
    const d = base(head.deprel)
    if (d === 'nmod' || d === 'amod' || d === 'acl') return '名詞を修飾'
    if (d === 'obl' || d === 'advmod' || d === 'advcl') return '動詞・節を修飾'
  }
  return ROLE[target.role] ?? '修飾語句'
}

const VERB_FORM: Record<string, string> = {
  verb: '定形', baseVerb: '原形', infinitive: 'to不定詞', presentParticiple: '現在分詞',
  pastParticiple: '過去分詞', gerund: '動名詞', ingForm: '-ing形（分詞か動名詞か未確定）',
}
const VOICE: Record<string, string> = { 受動態: '受動態', 完了形: '完了形', 進行形: '進行形' }

function unitOf(target: TreeReadingTarget, head: StanzaToken | null, members: readonly StanzaToken[], all: readonly StanzaToken[]): { unit: string; verbForm: string | null; uncertainty: string | null } {
  if (!head) return { unit: target.unitKind === 'prepositionalPhrase' ? '前置詞句' : '語句', verbForm: null, uncertainty: null }
  const ids = new Set(members.map((t) => t.id))
  const children = all.filter((c) => c.head === head.id && ids.has(c.id))
  if (head.upos === 'VERB' || head.upos === 'AUX' || children.some((c) => c.deprel === 'cop')) {
    const verbal = head.upos === 'VERB' || head.upos === 'AUX' ? head : all.find((c) => c.head === head.id && c.deprel === 'cop') ?? head
    const form = verbForm(verbal, all)
    const marker = children.some((c) => c.deprel === 'mark')
    const clause = marker || target.role === 'clause' || target.role === 'relativeClause'
    // a participle carried by a finite auxiliary ("is limited", "has been chosen") is a finite verb chain
    const finiteAux = all.find((c) => c.head === verbal.id && (c.deprel === 'aux' || c.deprel === 'aux:pass') && /VerbForm=Fin/.test(c.feats ?? ''))
    if (finiteAux && (form.category === 'pastParticiple' || form.category === 'presentParticiple')) {
      const voice = form.usage ? VOICE[form.usage] ?? null : null
      const kind = clause ? '定形の節' : '定形の動詞句'
      return { unit: voice ? `${kind}（${voice}）` : kind, verbForm: voice ? `定形（${voice}）` : '定形', uncertainty: null }
    }
    const vf = VERB_FORM[form.category] ?? null
    let unit: string
    if (form.category === 'verb') unit = clause ? '定形の節' : members.length > 1 ? '定形の動詞句' : '定形の動詞'
    else if (form.category === 'presentParticiple' || form.category === 'pastParticiple') unit = `${vf}の句${form.usage ? `（${form.usage}）` : ''}`
    else if (form.category === 'gerund') unit = '動名詞句'
    else if (form.category === 'infinitive') unit = 'to不定詞句'
    else unit = `${vf ?? '動詞'}の句`
    return { unit, verbForm: vf, uncertainty: form.uncertain }
  }
  if (head.upos === 'NOUN' || head.upos === 'PROPN' || head.upos === 'PRON' || head.upos === 'NUM') {
    if (target.unitKind === 'prepositionalPhrase' || children.some((c) => c.deprel === 'case' && c.id === members[0]?.id)) return { unit: '前置詞句', verbForm: null, uncertainty: null }
    return { unit: '名詞句', verbForm: null, uncertainty: null }
  }
  if (head.upos === 'ADJ') return { unit: '形容詞句', verbForm: null, uncertainty: null }
  if (head.upos === 'ADV') return { unit: '副詞句', verbForm: null, uncertainty: null }
  return { unit: '語句', verbForm: null, uncertainty: null }
}

/** Parse facts for one target; `tokens` are in the coordinates of the Tree (the analysis text). */
export function readingTargetFacts(target: TreeReadingTarget, tokens: readonly StanzaToken[]): ReadingTargetSyntaxFacts {
  const covered = tokens.filter((t) => t.start >= target.authoritativeStart && t.end <= target.authoritativeEnd)
  const members = covered.filter((t) => t.upos !== 'PUNCT')
  const ids = new Set(members.map((t) => t.id))
  const heads = members.filter((t) => !ids.has(t.head))
  const head = heads.length === 1 ? heads[0]! : null
  const { unit, verbForm: vf, uncertainty: formUncertainty } = unitOf(target, head, members, tokens)
  const uncertainty = members.length === 0
    ? '構文解析の単語と対応付けられません'
    : heads.length !== 1 ? '構文解析上、一つのまとまりになっていません' : formUncertainty
  const coordinated = target.role === 'coordinatedPredicate' || target.role === 'enumeration'
    || members.some((t) => t.deprel === 'conj' && ids.has(t.head))
  const modifierLike = ['modifier', 'openingModifier', 'supplement', 'relativeClause', 'postmodifier', 'clause'].includes(target.role)
  return {
    unit,
    role: roleOf(target, head),
    head: head?.text ?? null,
    headPos: head?.upos ?? null,
    verbForm: vf,
    attachesTo: target.sharedWith ? target.sharedWith.verbs.join(' / ') : modifierLike ? target.parentDisplayText : null,
    coordinated,
    tokenIds: covered.map((t) => t.id),
    uncertain: uncertainty !== null,
    uncertainty,
  }
}

/** Tree targets with parse facts attached; unchanged when there is no parse. */
export function enrichReadingTargets(targets: readonly TreeReadingTarget[], tokens: readonly StanzaToken[] | null): TreeReadingTarget[] {
  if (!tokens) return [...targets]
  return targets.map((t) => ({ ...t, syntax: readingTargetFacts(t, tokens) }))
}

/** One compact "word/UPOS" line for the whole analysed sentence (expressions use it to stay
 * consistent with the parse). Internal stand-in tokens are shown as [MATH]. */
export function parsedWordsLine(tokens: readonly StanzaToken[] | null, analysisProjection: Projection | null): string | null {
  if (!tokens || tokens.length === 0) return null
  const synthetic = (t: StanzaToken) => analysisProjection
    ? (analysisProjection.syntheticRunSourceRanges ?? []).some((r) => t.start < r.analysisEnd && t.end > r.analysisStart)
    : false
  return tokens.filter((t) => t.upos !== 'PUNCT').map((t) => (synthetic(t) ? '[MATH]' : `${t.text}/${t.upos ?? '?'}`)).join(' ')
}

/** A LaTeX display formula (`$$...$$`) of a target text. */
const DISPLAY_LATEX = /\$\$[\s\S]*?\$\$/g

export interface ReadingGuideRequest {
  /** Targets as shown / looked up by the panel (with parse facts). */
  targets: TreeReadingTarget[]
  /** The projection the Reading Guide text (and so its expressions) is grounded against. */
  projection: Projection
  params: {
    originalText: string
    sentenceCore: SentenceCore
    targets: TreeReadingTarget[]
    parsedWords: string | null
    /** Phase 7: expression candidates found in the parse ("text" (kind) lines). */
    expressionCandidates: string[]
  }
}

/**
 * The Reading Guide request of one analysis session: the LLM text (llmInputProjection.ts), the
 * Tree targets with parse facts, and the parsed-words line. Target texts are given to the LLM in
 * the same display-equation spelling as its sentence ("[EQUATION_n]").
 */
export function deriveReadingGuideRequest({ session, tree, sourceText }: {
  session: Pick<AnalysisSession, 'projection' | 'llmProjection' | 'syntax'>
  tree: readonly StructureTreeNode[]
  sourceText: string
}): ReadingGuideRequest {
  const analysisProjection = session.projection
  const llmProjection = session.llmProjection ?? analysisProjection!
  const syntaxValue: SyntaxTrackResult | null = session.syntax.status === 'ready' ? session.syntax.value : null
  const analysisText = syntaxValue?.analysisText ?? analysisProjection?.text ?? llmProjection.text
  const tokens = grammarTokensOf(syntaxValue)
  const targets = enrichReadingTargets(
    deriveTreeReadingTargets(tree, analysisText, analysisProjection ?? undefined, sourceText),
    tokens,
  )
  // Phase 7: a LaTeX display formula is "[EQUATION]" in target texts too, as in the LLM sentence
  // (llmInputProjection.ts) -- the raw LaTeX made the model copy and rewrite the formula in notes
  const forLlmText = (text: string) => normalizeEquationPlaceholdersForAnalysis(text.replace(DISPLAY_LATEX, '[EQUATION]'))
  const forLlm = targets.map((t) => ({
    ...t,
    displayText: forLlmText(t.displayText),
    interactionText: forLlmText(t.interactionText),
    parentDisplayText: t.parentDisplayText === null ? null : forLlmText(t.parentDisplayText),
    syntax: t.syntax ? { ...t.syntax, attachesTo: t.syntax.attachesTo === null ? null : forLlmText(t.syntax.attachesTo) } : undefined,
  }))
  return {
    targets,
    projection: llmProjection,
    params: {
      originalText: llmProjection.text,
      sentenceCore: syntaxValue?.core ?? projectPrimaryCore({ subject: null, subjectHead: null, predicateCores: [] }),
      targets: forLlm,
      parsedWords: parsedWordsLine(tokens, analysisProjection),
      expressionCandidates: analysisProjection && syntaxValue
        ? expressionCandidates(syntaxValue, analysisProjection, llmProjection).map((c) => `"${c.text}"   [found as: ${c.kind}]`)
        : [],
    },
  }
}
