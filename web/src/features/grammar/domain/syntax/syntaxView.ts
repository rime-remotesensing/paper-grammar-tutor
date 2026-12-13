/**
 * Phase 2B — what the Basic Skeleton area shows, derived from the CSR (plus the legacy core that
 * is itself a projection of the CSR, see legacyProjection.ts). Pure: AnalysisResultPanel renders
 * it and the evaluation harness records it, so both see exactly the same display.
 *
 * Analysis outcome (`state`), grammatical kind (`kind`) and reliability (`notices`) stay separate:
 * a noun phrase is a successful analysis of a non-clausal input, not a failure; a successfully
 * parsed clause can still carry "the selection may be truncated" notices.
 *
 * All displayed text is rendered BY POSITION from analysis spans through the Phase 2A Projection
 * (restoreTextForRange / basicSkeletonPresentation), never from surrogate spellings. An implied
 * subject is shown as an explicit note, never with a source position.
 */
import type { SentenceCore, SentenceCoreSet } from '../../schemas/grammarAnalysis.schema.ts'
import type { SyntaxAuthorityMeta } from '../syntaxTrack.ts'
import { getBasicSkeletonDisplayText, getSubjectHeadDisplayText, getVerbDisplayText, restoreBasicSkeletonMathRuns } from '../basicSkeletonPresentation.ts'
import { restoreTextForRange } from '../mathRunPresentation.ts'
import type { Projection } from '../textProjection.ts'
import { primaryUnitOf, topClauseOf, topPredicateOf, type Argument, type CanonicalSyntax, type Element, type InputKind, type PhraseDependent, type SharedArgument, type SyntaxUnit } from './canonicalSyntax.ts'
import { correlativeOf } from './correlative.ts'

export type StructureDisplayState = 'structure' | 'syntax-unavailable' | 'validation-failed' | 'undetermined'

export type SubjectDisplay =
  | { mode: 'overt'; text: string; head: string | null }
  | { mode: 'implied'; text: string }
  | { mode: 'uncertain'; text: string }
  | { mode: 'missing'; text: string }
  | { mode: 'notApplicable' }

export interface ClauseView {
  /** e.g. "従属節「Although …」の中の要素（主節はありません）"; null for an ordinary clause. */
  heading: string | null
  subject: SubjectDisplay
  verb: string | null
  indirectObject: string | null
  object: string | null
  complement: string | null
  patternText: string
  /** True only when a genuine five-pattern label (not a reference / not-applicable text) is shown. */
  patternApplicable: boolean
  /** Phase 5: the first part of a correlative pair before the verb ("not only"), or null. */
  correlativeLead: string | null
  /** Phase 5: the further predicates of the clause that share its subject ("... improves X but also
   * reduces Y"), each with its connector and its own arguments, in source order. */
  coordinated: CoordinatedPredicateView[]
}

export interface CoordinatedPredicateView {
  connector: string | null
  verb: string
  indirectObject: string | null
  object: string | null
  complement: string | null
  /** Arguments shared by this predicate and earlier ones, shown once after this (the last sharing)
   * predicate ("O: the data（collected・analyzed に共通）"). */
  shared: SharedArgumentView[]
}

export interface SharedArgumentView {
  /** 'IO' | 'O' | 'C' */
  slot: 'IO' | 'O' | 'C'
  text: string
  /** The sharing verbs, e.g. "collected・analyzed". */
  sharedBy: string
}

export interface PhraseView {
  /** The preposition of a prepositional phrase (shown as 前置詞), or null. */
  preposition: string | null
  /** The central nominal expression (中心の名詞句): head word + its own premodifiers; never the preposition. */
  headPhrase: string
  /** The grammatical head, one word (中心語). */
  headWord: string
  dependents: Array<{ label: string; text: string; connector: string | null }>
}

export interface SyntaxView {
  state: StructureDisplayState
  kind: InputKind | null
  kindLabel: string | null
  notices: string[]
  clause: ClauseView | null
  phrase: PhraseView | null
  /** Number of sentence units detected. */
  unitCount: number
}

export const STATE_NOTICE: Record<Exclude<StructureDisplayState, 'structure'>, string> = {
  'syntax-unavailable': '構文解析サービスを利用できないため、文の骨格と構造は表示できません。語彙・表現は引き続き確認できます。',
  'validation-failed': '構文解析の結果を原文に正しく対応付けられなかったため、文の骨格と構造は未確定として表示しません。',
  undetermined: '構文解析の結果に矛盾があるため、文の種類と骨格を確定できません。語彙・表現は引き続き確認できます。',
}

const PHRASE_LABEL: Record<PhraseDependent['relation'], string> = {
  modifier: '修飾',
  postmodifier: '後置修飾',
  relativeClause: '関係節',
  appositive: '同格・補足',
  coordinate: '並列',
  label: '番号・ラベル',
  other: 'その他',
}

const SHARED_SLOTS = ['indirectObject', 'object', 'complement'] as const
const SHARED_SLOT_LABEL: Record<SharedArgument['slot'], SharedArgumentView['slot']> = { indirectObject: 'IO', object: 'O', complement: 'C' }

function kindLabelOf(unit: SyntaxUnit, csr: CanonicalSyntax): string {
  switch (unit.kind) {
    case 'clause': return unit.traits.includes('imperative') ? '命令文（主語 you の省略）' : '完全な文（主節あり）'
    case 'subordinateClauseOnly': return unit.traits.includes('relativeClauseOnly') ? '関係節のみ（主節なし）' : '従属節のみ（主節なし）'
    case 'nonFinitePhrase': {
      const root = csr.tokens.find((t) => t.id === unit.rootTokenId)
      const vf = /VerbForm=(Inf|Part|Ger)/.exec(root?.feats ?? '')?.[1]
      const name = vf === 'Inf' ? '不定詞句' : vf === 'Part' ? '分詞句' : vf === 'Ger' ? '動名詞句' : '非定形の句'
      return `${name}（定形動詞なし・主節なし）`
    }
    case 'nounPhrase': return '名詞句（主節の述語なし）'
    case 'prepPhrase': return '前置詞句（主節の述語なし）'
    case 'otherPhrase': return '句（主節の述語なし）'
    case 'fragment': return '文の一部（選択範囲の外に続きがある可能性）'
    case 'undetermined': return '種類を判定できません'
  }
}

function patternTextOf(unit: SyntaxUnit, coreUncertain: boolean): { text: string; applicable: boolean } {
  const fp = topPredicateOf(unit)?.fivePattern
  if (!fp) return { text: '該当なし', applicable: false }
  if (fp.applicable) return coreUncertain ? { text: '未確定', applicable: false } : { text: fp.pattern, applicable: true }
  switch (fp.reason) {
    case 'impliedSubject': return { text: fp.reference ? `${fp.reference}（主語 you の省略・参考）` : '該当なし（主語 you の省略）', applicable: false }
    case 'noMainClause': return { text: '該当なし（主節がないため）', applicable: false }
    case 'nonFinite': return { text: '該当なし（定形動詞がないため）', applicable: false }
    case 'noSubject':
    case 'uncertainSubject': return { text: '該当なし（主語を確定できないため）', applicable: false }
    case 'noPredicate': return { text: '該当なし（述語がないため）', applicable: false }
    case 'unclassifiable': return { text: '該当なし（五文型に当てはめられない構造）', applicable: false }
  }
}

function render(e: Element, projection: Projection, sourceText: string): string {
  return restoreTextForRange(e.presentationText ?? e.text, e.start, e.end, projection, sourceText)
}

export interface BuildSyntaxViewInput {
  syntaxAuthority: SyntaxAuthorityMeta
  syntax: CanonicalSyntax | null
  /** effectiveCore / effectiveCoreSet (the CSR's legacy projection). */
  core: SentenceCore
  coreSet: SentenceCoreSet | null | undefined
  /** Qwen complement verification said 'uncertain' (unchanged pre-Phase-2B behaviour). */
  coreUncertain: boolean
  projection: Projection
  sourceText: string
  /** Extra notices from the Tree (e.g. a Basic Skeleton / Structure Tree mismatch). */
  treeNotices?: string[]
}

export function buildSyntaxView(input: BuildSyntaxViewInput): SyntaxView {
  const { syntaxAuthority, syntax: csr, core, coreSet, coreUncertain, projection, sourceText } = input
  const empty = (state: StructureDisplayState): SyntaxView => ({ state, kind: null, kindLabel: null, notices: [], clause: null, phrase: null, unitCount: csr?.units.length ?? 0 })
  if (syntaxAuthority.status === 'service-unavailable') return empty('syntax-unavailable')
  if (syntaxAuthority.status === 'validation-failed') return empty('validation-failed')
  const unit = primaryUnitOf(csr)
  if (!csr || !unit || unit.kind === 'undetermined') return { ...empty('undetermined'), kind: unit?.kind ?? null }

  const notices: string[] = []
  if (unit.phrase) notices.push('主節の述語（定形動詞）はありません。論文タイトル・見出し・図表の説明などの可能性があるため、文型は表示しません。')
  if (csr.units.length === 1 && unit.traits.includes('multipleSentences')) notices.push('この選択範囲には複数の文が含まれています。数式の後に続く文は解析の対象外のため、基本の骨格は1文目について表示します。')
  // Phase 5: a leading figure / table label unit ("Table 3.") is not a sentence of its own
  const labels = csr.units.slice(0, csr.primaryUnitIndex)
  if (labels.length > 0) notices.push(`先頭の「${labels.map((u) => restoreTextForRange(csr.text.slice(u.start, u.end), u.start, u.end, projection, sourceText)).join(' ')}」は図表番号などのラベルとして扱い、続く文について基本の骨格を表示します。`)
  const sentenceCount = csr.units.length - labels.length
  if (sentenceCount > 1) notices.push(`この選択範囲には${sentenceCount}つの文が含まれています。基本の骨格は${labels.length > 0 ? 'ラベルの後の' : ''}1文目について表示します（構文解析は全体を1つの文として行っているため、2文目以降の構造は参考です）。`)
  if (unit.traits.includes('startsMidConstituent')) notices.push('選択範囲が文の途中から始まっている可能性があります。')
  if (unit.traits.includes('endsMidConstituent')) notices.push('選択範囲が文の途中で終わっている可能性があります。')
  if (unit.uncertainties.some((u) => u.kind === 'subjectStartsWithPreposition')) notices.push('主語の範囲を確定できません（本来の主語が選択範囲の外にある可能性があります）。')
  notices.push(...(input.treeNotices ?? []))

  let clause: ClauseView | null = null
  const top = topClauseOf(unit)
  const predicate = topPredicateOf(unit)
  if (top && predicate) {
    const basic = restoreBasicSkeletonMathRuns(getBasicSkeletonDisplayText(coreSet, core), core, projection, sourceText)
    let subject: SubjectDisplay
    const arg = predicate.subject
    if (arg?.realization === 'overt') {
      const text = basic.subject ?? render(arg.element, projection, sourceText)
      subject = { mode: 'overt', text, head: getSubjectHeadDisplayText(core, basic.subject, projection, sourceText) }
    } else if (arg?.realization === 'implied') subject = { mode: 'implied', text: '（主語 you の省略）' }
    else if (arg?.realization === 'uncertain') subject = { mode: 'uncertain', text: '（未確定）' }
    else if (unit.kind === 'nonFinitePhrase') subject = { mode: 'notApplicable' }
    else subject = { mode: 'missing', text: '（なし：選択範囲の外にある可能性）' }

    let heading: string | null = null
    if (unit.kind === 'subordinateClauseOnly') {
      heading = unit.traits.includes('relativeClauseOnly')
        ? '関係節の中の要素（主節はありません）'
        : `従属節${top.marker ? `「${top.marker.text} …」` : ''}の中の要素（主節はありません）`
    } else if (unit.kind === 'nonFinitePhrase') heading = '句の中の要素（定形動詞・主語はありません）'

    const pattern = patternTextOf(unit, coreUncertain)
    // Phase 5: the predicates coordinated with the first one under the same subject are part of the
    // skeleton too (a coordinated clause with its own subject is not: the Tree shows it)
    const sameSubject = (a: Argument | null, b: Argument | null) =>
      a?.realization === b?.realization && (a?.realization !== 'overt' || (b?.realization === 'overt' && a.element.start === b.element.start && a.element.end === b.element.end))
    const unitTokens = csr.tokens.filter((t) => t.unitIndex === unit.index)
    // the predicate's lexical head in the parse (a copula / auxiliary hangs on it)
    const lexicalHead = (p: typeof predicate) => {
      const t = unitTokens.find((x) => x.id === p.verb.headTokenId)
      return t && ['cop', 'aux'].includes(t.deprel.split(':')[0]!) ? unitTokens.find((x) => x.id === t.head) ?? t : t
    }
    // the CSR lends a later predicate the first subject; one with a subject of its own in the parse
    // ("... and the second model underestimates X") is a coordinated clause, not a shared-subject predicate
    const ownSubject = (p: typeof predicate) => {
      const head = lexicalHead(p)
      return head !== undefined && unitTokens.some((t) => t.head === head.id && /^(?:nsubj|csubj|expl)/.test(t.deprel))
    }
    const later = top.predicates.slice(1).filter((p) => sameSubject(p.subject, predicate.subject) && !ownSubject(p))
    const heads = [predicate, ...later].map(lexicalHead).filter((t) => t !== undefined)
    const corr = heads.length === later.length + 1 ? correlativeOf(heads, unitTokens) : null
    const spanOf = (tokens: ReadonlyArray<{ start: number; end: number }>) => {
      const start = Math.min(...tokens.map((t) => t.start))
      const end = Math.max(...tokens.map((t) => t.end))
      return restoreTextForRange(csr.text.slice(start, end), start, end, projection, sourceText)
    }
    // arguments shared by the predicates ("collected and analyzed THE DATA") are shown once
    const group = [predicate, ...later]
    const groupIds = new Set(group.map((p) => p.id))
    const shared = top.sharedArguments.filter((a) => a.predicateIds.length > 1 && a.predicateIds.every((id) => groupIds.has(id)))
    const isShared = (p: typeof predicate, slot: SharedArgument['slot']) => {
      const own = p[slot]
      return own !== null && shared.some((a) => a.slot === slot && a.predicateIds.includes(p.id) && a.element.start === own.start && a.element.end === own.end)
    }
    const slotText = (p: typeof predicate, slot: SharedArgument['slot']) => {
      const e = p[slot]
      if (!e || isShared(p, slot) || (slot === 'complement' && coreUncertain)) return null
      return render(e, projection, sourceText)
    }
    const sharedView = (a: SharedArgument): SharedArgumentView | null => (a.slot === 'complement' && coreUncertain ? null : {
      slot: SHARED_SLOT_LABEL[a.slot],
      text: render(a.element, projection, sourceText),
      sharedBy: a.predicateIds.map((id) => group.find((p) => p.id === id)!).map((p) => render(p.verb, projection, sourceText)).join('・'),
    })
    // every predicate shares every shared argument and has no other, and only conjunctions / commas
    // stand between the verbs: one V row ("Deriving and Combining") with the shared arguments
    const verbsOnly = group.every((p, i) => i === 0 || unitTokens.filter((t) => t.start >= group[i - 1]!.verb.end && t.end <= p.verb.start).every((t) => t.upos === 'PUNCT' || t.upos === 'CCONJ'))
    const merged = shared.length > 0 && corr === null && verbsOnly
      && shared.every((a) => a.predicateIds.length === group.length)
      && group.every((p) => SHARED_SLOTS.every((slot) => p[slot] === null || isShared(p, slot)))
    const sharedText = (slot: SharedArgument['slot']) => {
      const a = shared.find((x) => x.slot === slot)
      return a ? sharedView(a)?.text ?? null : null
    }
    const coordinated: CoordinatedPredicateView[] = merged ? [] : later.map((p) => {
      const corrConnector = corr?.connectors.get(p.verb.headTokenId)
      return {
        connector: corrConnector ? spanOf(corrConnector) : p.connector ? render(p.connector, projection, sourceText) : null,
        verb: render(p.verb, projection, sourceText),
        indirectObject: slotText(p, 'indirectObject'),
        object: slotText(p, 'object'),
        complement: slotText(p, 'complement'),
        shared: shared.filter((a) => a.predicateIds.at(-1) === p.id).map(sharedView).filter((v) => v !== null),
      }
    })
    // the pattern of every predicate, in order, when they differ ("SVC / SV")
    const patterns = group.map((p) => (p.fivePattern.applicable ? p.fivePattern.pattern : null))
    const patternText = pattern.applicable && new Set(patterns).size > 1 && patterns.every((x) => x !== null) ? patterns.join(' / ') : pattern.text
    const firstShares = (slot: SharedArgument['slot']) => isShared(predicate, slot)
    clause = {
      heading,
      subject,
      verb: merged ? spanOf([group[0]!.verb, group.at(-1)!.verb]) : getVerbDisplayText(core, projection, sourceText) ?? null,
      indirectObject: merged ? sharedText('indirectObject') : core.indirectObject && !firstShares('indirectObject') ? basic.indirectObject ?? null : null,
      object: merged ? sharedText('object') : core.object && !firstShares('object') ? basic.object ?? null : null,
      complement: merged ? sharedText('complement') : core.complement && !coreUncertain && !firstShares('complement') ? basic.complement ?? null : null,
      patternText,
      patternApplicable: pattern.applicable,
      correlativeLead: corr ? spanOf(corr.lead) : null,
      coordinated,
    }
  }

  let phrase: PhraseView | null = null
  if (unit.phrase) {
    phrase = {
      preposition: unit.phrase.preposition ? render(unit.phrase.preposition, projection, sourceText) : null,
      headPhrase: render(unit.phrase.headPhrase, projection, sourceText),
      headWord: render(unit.phrase.headWord, projection, sourceText),
      dependents: unit.phrase.dependents.map((d) => ({
        label: PHRASE_LABEL[d.relation],
        text: render(d.element, projection, sourceText),
        connector: d.connector ? d.connector.text : null,
      })),
    }
  }

  return { state: 'structure', kind: unit.kind, kindLabel: kindLabelOf(unit, csr), notices, clause, phrase, unitCount: csr.units.length }
}

