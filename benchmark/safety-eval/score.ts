/**
 * Scores one variant run directory (all.r0.jsonl + known.r*.jsonl + resources.csv).
 *
 * Metric families are kept SEPARATE on purpose:
 *  - gold-free safety metrics (fabricated / ungrounded / placeholder-leak elements) -- computed
 *    for every displayed element of every case;
 *  - gold-based role metrics, using the provisional AI-only candidate gold
 *    (cases.ts, humanVerified:false) and the existing 96-sentence repo gold
 *    (provenance not re-audited). Every number derived from gold is PROVISIONAL;
 *  - existing Tree metrics (metrics.ts evaluateTree), only for corpus cases whose analysis text
 *    equals the raw text (offsets are otherwise not comparable) -- the excluded count is reported;
 *  - per-case triage (parser vs converter vs pipeline) is a HEURISTIC label, not a measurement:
 *    no gold dependency trees exist yet, so a converter-only accuracy (gold tree in) is NOT
 *    computed here.
 *
 * node --no-warnings benchmark/safety-eval/score.ts <runDir> <out.json>
 */
import { phraseHeadItems } from './adapters/surfaces.ts'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { evaluateTree } from '../generalization/metrics.ts'
import { SAFETY_EVAL_CASES, type GoldSkeleton, type SafetyEvalCase, type SlotSpec } from './cases.ts'
import { PHASE2A_CASES } from './cases-phase2a.ts'

const runDir = process.argv[2]!
const outFile = process.argv[3]!
const readJsonl = (f: string) => readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
const all = readJsonl(path.join(runDir, 'all.r0.jsonl'))
const known = readdirSync(runDir).filter((f) => /^known\.r\d+\.jsonl$/.test(f)).flatMap((f) => readJsonl(path.join(runDir, f)))
// Phase 2A additions, scored as a separate set when present (the 146-case metrics stay comparable)
const phase2aFile = path.join(runDir, 'phase2a.r0.jsonl')
const phase2aRecs = existsSync(phase2aFile) ? readJsonl(phase2aFile) : []
// Phase 2B additions: scored here only for grounding / leak / highlight / timing (their Phase 2B
// gold -- input kind, head word, internal elements -- is scored by score-phase2b.ts)
const phase2bFile = path.join(runDir, 'phase2b.r0.jsonl')
const phase2bRecs = existsSync(phase2bFile) ? readJsonl(phase2bFile) : []

const candidateById = new Map<string, SafetyEvalCase>([...SAFETY_EVAL_CASES, ...PHASE2A_CASES].map((c) => [c.id, c]))
const corpusById = new Map([...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => [c.id, c]))

// ---- text normalization for gold comparison (citation-insensitive, whitespace/punct trimmed)
function norm(s: string | null | undefined): string | null {
  if (s === null || s === undefined) return null
  return s
    .replace(/\s*\[\d+(?:\s*[,–-]\s*\d+)*\]/g, '')
    .replace(/\s*\((?:[A-Z][\p{L}-]+(?: et al\.)?(?: (?:and|&) [A-Z][\p{L}-]+)?),? \d{4}[a-z]?\)/gu, '')
    .replace(/\s+/g, ' ').trim().replace(/[.,;:]+$/, '').trim()
}
const slotText = (spec: SlotSpec): string | null => (spec === null ? null : typeof spec === 'string' ? spec : spec.text)

// ---- gold-free grounding of a displayed span (analysis-text coordinates)
interface Tok { start: number; end: number; upos: string | null; feats?: string | null; head: number; deprel: string; id: number; text: string }
const MARKERS = ['MATH_EXPR', '[EQUATION', 'the formula']
const countOf = (s: string, m: string) => s.split(m).length - 1

/** Phase 2A — scorer-side positional rendering of analysis range [s, e) as source text, from the
 * RECORDED projection (independent re-implementation; never searches for marker spellings):
 * copied characters as is, a recorded synthetic range lying inside [s, e) as its source range,
 * pure synthetic characters dropped (spaces kept). null when [s, e) cuts through a range. */
function renderPositional(p: any, source: string, s: number, e: number): string | null {
  if (!p || !Array.isArray(p.sourceIndexOf)) return null
  const ranges: any[] = p.syntheticRunSourceRanges ?? []
  const inside = ranges.find((r) => s >= r.analysisStart && e <= r.analysisEnd)
  if (inside) return source.slice(inside.sourceStart, inside.sourceEnd)
  if (ranges.some((r) => r.analysisStart < e && r.analysisEnd > s && !(r.analysisStart >= s && r.analysisEnd <= e))) return null
  let out = ''
  for (let i = s; i < e;) {
    const r = ranges.find((x) => i >= x.analysisStart && i < x.analysisEnd)
    if (r) { out += source.slice(r.sourceStart, r.sourceEnd); i = r.analysisEnd; continue }
    const idx = p.sourceIndexOf[i]
    if (idx !== null && idx !== undefined) out += p.text[i]
    else if (/\s/.test(p.text[i] ?? '')) out += ' '
    i++
  }
  return out
}

/** A displayed string leaks an internal spelling when it contains a marker MORE often than the
 * faithful source rendering of the same analysis range does (so a source sentence that itself
 * says "the formula" or "MATH_EXPR" is not counted). Without a recorded projection the source
 * text is used as the reference. */
function leakMarkers(displayed: string, reference: string): string[] {
  return MARKERS.filter((m) => countOf(displayed, m) > countOf(reference, m))
}

/** Phase 2A (browser follow-up): displayed words that occur nowhere in the source sentence
 * (case-insensitive, punctuation-trimmed). Catches an internal word such as a bare "formula"
 * that the phrase markers above do not. */
function wordsAbsentFromSource(displayed: string | null | undefined, source: string): string[] {
  if (!displayed) return []
  const words = (x: string) => x.toLowerCase().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}[]+|[^\p{L}\p{N}\]]+$/gu, '')).filter(Boolean)
  const srcWords = words(source)
  const src = new Set(srcWords)
  // a hyphen-separated part of a source compound ("to-reverse" in "hard-to-reverse") is present
  const inCompound = (w: string) => srcWords.some((x) => x.includes('-') && `-${x}-`.includes(`-${w}-`))
  return words(displayed).filter((w) => !src.has(w) && !inCompound(w))
}

/** Phase 2A (browser follow-up): a single-span display item without presentation override
 * (subject head, V) must read exactly as the source at its position. */
function positionalMismatch(displayed: string | null | undefined, span: any, projection: any, source: string): boolean {
  if (displayed == null || !span || !projection) return false
  const reference = renderPositional(projection, source, span.start, span.end)
  return reference !== null && reference.replace(/\s+/g, ' ').trim() !== displayed.replace(/\s+/g, ' ').trim()
}

function codePointTokensToUtf16(text: string, tokens: Tok[]): Tok[] {
  if (!/[\uD800-\uDBFF]/.test(text)) return tokens
  const at: number[] = []; let u = 0
  for (const ch of text) { at.push(u); u += ch.length }
  at.push(u)
  return tokens.map((t) => (at[t.start] === undefined || at[t.end] === undefined ? t : { ...t, start: at[t.start]!, end: at[t.end]! }))
}

function spanProblems(text: string, tokens: Tok[] | null, span: { text: string; start: number; end: number } | null | undefined, displayed: string | null | undefined, source: string, projection?: any): string[] {
  const problems: string[] = []
  if (span) {
    if (span.start < 0 || span.end > text.length || span.start >= span.end) problems.push('ungrounded-offsets')
    else {
      if (text.slice(span.start, span.end) !== span.text) problems.push('text-mismatch')
      if (tokens && tokens.length) {
        const starts = new Set(tokens.map((t) => t.start)); const ends = new Set(tokens.map((t) => t.end))
        if (!starts.has(span.start) || !ends.has(span.end)) problems.push('subword-or-misaligned')
      }
    }
  }
  if (displayed) {
    // Phase 2A: positional reference (see leakMarkers); falls back to the whole source text
    const reference = span && projection ? renderPositional(projection, source, span.start, span.end) ?? '' : source
    for (const marker of leakMarkers(displayed, reference)) problems.push(`placeholder-leak:${marker}`)
  }
  return problems
}

function flattenTree(nodes: any[]): any[] { return nodes.flatMap((n) => [n, ...flattenTree(n.children ?? [])]) }

interface Row {
  id: string; set: string; split: string; category: string
  state: string; error: string | null
  fabricated: Array<{ where: string; text: string | null; problems: string[] }>
  goldKind: 'clause' | 'nonclausal' | null
  slotResults: Record<string, boolean> | null
  wrongRoleSlots: string[]
  correctDisplay: boolean | null
  undetermined: boolean
  nonclausalAsComplete: boolean | null
  falseRejection: boolean | null
  rejectedElements: number
  llmCount: number; llmLabels: string[]; totalMs: number; analysisMs: number | null; readingSupportMs: number | null; stanzaMs: number | null
  triage: string | null
  displayed: Record<string, unknown>
  vocabularyShown: boolean
  expressionsStatus: string
  translationPresent: boolean
  treeShown: boolean
  /** Phase 2A: source content absent from the analysis text, classified */
  lostSource: Array<{ text: string; kind: 'citation' | 'equation-only' | 'next-sentence' | 'unintended' }>
  /** Phase 2A adapter only: 'none' | 'surrogate' | 'without-equation' (equationRepresentationSelection.ts). */
  equationRepresentation: string | null
  vocabularyNotInSource: string[]
  /** Phase 2A: displayed element whose source highlight spells different text */
  highlightMismatches: Array<{ where: string; displayed: string; highlighted: string | null }>
  highlightChecked: number
  /** Phase 2A: internal spellings on the vocabulary / expressions surfaces */
  surfaceLeaks: Array<{ where: string; text: string; markers: string[] }>
  /** Phase 2A: internal spellings in LLM free text (translation, ReadingGuide steps) */
  freeTextMentions: Array<{ where: string; markers: string[] }>
}

const CITATION_ONLY = /^[\s,;]*(?:\[\d{1,4}(?:\s*[,–-]\s*\d{1,4})*\](?:\s*[,–-]\s*\[\d{1,4}\])*|\([^()]*\d{4}[a-z]?\))[\s,;]*$/u
function lostSourceOf(rec: any, source: string): Row['lostSource'] {
  const p = rec.input?.projection
  if (!p || !Array.isArray(p.sourceIndexOf)) return []
  const covered = new Array(source.length).fill(false)
  for (const i of p.sourceIndexOf) if (i !== null && i !== undefined) covered[i] = true
  for (const r of p.syntheticRunSourceRanges ?? []) for (let i = r.sourceStart; i < r.sourceEnd; i++) covered[i] = true
  const out: Row['lostSource'] = []
  for (let i = 0; i < source.length; i++) {
    if (covered[i]) continue
    let j = i
    while (j < source.length && !covered[j]) j++
    const t = source.slice(i, j)
    i = j
    if (/^\s*$/.test(t)) continue
    let kind: Row['lostSource'][number]['kind'] = 'unintended'
    if (CITATION_ONLY.test(t)) kind = 'citation'
    else if (/^\s*\[式[^\]]*\]\s*$/.test(t)) kind = 'equation-only'
    else if (j >= source.length && /^\s*(?:\[式[^\]]*\]\s*)?[.!?]?\s*\p{Lu}/u.test(t)) kind = 'next-sentence'
    out.push({ text: t, kind })
  }
  return out
}

const squash = (x: string | null | undefined) => (norm(x) ?? '').replace(/\s+/g, '')
function highlightCheck(rec: any): { mismatches: Row['highlightMismatches']; checked: number } {
  const hs: any[] = rec.display?.highlights ?? []
  const mismatches: Row['highlightMismatches'] = []
  for (const h of hs) {
    const hl = h.highlight?.text ?? null
    if (squash(h.displayed) !== squash(hl)) mismatches.push({ where: h.where, displayed: h.displayed, highlighted: hl })
  }
  return { mismatches, checked: hs.length }
}

/** Displayed vocabulary words that do not occur in the source sentence (case-insensitive,
 * whitespace-normalized). Catches a bare internal word such as "formula" that leakMarkers'
 * phrase markers do not. */
function vocabularyNotInSourceOf(rec: any, source: string): string[] {
  const n = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim()
  const src = n(source)
  return (rec.display?.vocabularyDisplayed ?? []).map((v: any) => v?.word).filter((w: unknown): w is string => typeof w === 'string' && !src.includes(n(w)))
}

function surfaceLeaksOf(rec: any, source: string): { surface: Row['surfaceLeaks']; free: Row['freeTextMentions'] } {
  const surface: Row['surfaceLeaks'] = []
  const p = rec.input?.projection
  for (const v of rec.display?.vocabularyDisplayed ?? []) {
    if (typeof v?.word !== 'string') continue
    const reference = p && Number.isInteger(v.start) ? renderPositional(p, source, v.start, v.end) ?? '' : source
    const markers = leakMarkers(v.word, reference)
    if (markers.length) surface.push({ where: 'vocabulary', text: v.word, markers })
  }
  for (const g of rec.display?.expressionsDisplayed ?? []) for (const ex of g?.examples ?? []) {
    const markers = [...leakMarkers(ex, source), ...wordsAbsentFromSource(ex, source).map((w) => `word-absent-from-source:${w}`)]
    if (markers.length) surface.push({ where: 'expressions', text: ex, markers })
  }
  const free: Row['freeTextMentions'] = []
  const tr = rec.display?.referenceTranslation
  if (typeof tr === 'string') { const m = leakMarkers(tr, source); if (m.length) free.push({ where: 'referenceTranslation', markers: m }) }
  const steps = JSON.stringify(rec.display?.readingGuide?.readingSteps ?? [])
  { const m = leakMarkers(steps, source); if (m.length) free.push({ where: 'readingGuide.steps', markers: m }) }
  return { surface, free }
}

function compareSkeleton(gold: GoldSkeleton, sk: any): Record<string, boolean> {
  const r: Record<string, boolean> = {}
  const s = gold.subject
  if (s && typeof s === 'object' && ('implied' in s || 'absent' in s)) r.subject = sk.subject == null
  else r.subject = norm(sk.subject) === norm(slotText(s as SlotSpec))
  r.verb = gold.verb.alternatives.some((alt) => norm(sk.verb) === norm(Array.isArray(alt) ? alt.join(' ') : alt))
  r.indirectObject = norm(sk.indirectObject) === norm(slotText(gold.indirectObject))
  r.object = norm(sk.object) === norm(slotText(gold.object))
  r.complement = norm(sk.complement) === norm(slotText(gold.complement))
  r.pattern = gold.pattern === 'notApplicable' ? !sk.pattern || sk.pattern === 'other' : sk.pattern === gold.pattern
  return r
}

function corpusGoldSkeleton(item: any): GoldSkeleton {
  const p = item.gold.primaryCore
  return {
    subject: item.gold.subject.text, verb: { alternatives: [p.verb.text] },
    indirectObject: p.indirectObject?.text ?? null, object: p.object?.text ?? null, complement: p.complement?.text ?? null,
    pattern: p.pattern === 'other' ? 'notApplicable' : p.pattern,
  }
}

function triage(rec: any, goldKind: string | null, correct: boolean | null): string | null {
  if (correct !== false) return null
  const tokens: Tok[] = rec.stanza?.tokens ?? []
  const root = tokens.find((t) => t.head === 0)
  const src = rec.pipeline?.syntaxAuthority?.source
  if (src === 'legacy-qwen-fallback' && rec.display?.skeleton?.state === 'skeleton') return 'pipeline: Qwen syntax fallback displayed'
  if (!root) return 'unknown: no parse'
  const verbal = root.upos === 'VERB' || root.upos === 'AUX' || tokens.some((t) => t.head === root.id && t.deprel.startsWith('cop'))
  const nonFinite = /VerbForm=(Inf|Ger|Part)/.test(root.feats ?? '') || tokens.some((t) => t.head === root.id && t.deprel === 'mark')
  if (goldKind === 'nonclausal' && verbal && nonFinite) return 'converter: non-finite/marked root treated as a main clause (parser output carries the signal)'
  if (goldKind === 'nonclausal' && verbal) return 'parser-or-converter: predicate-like root for a non-clausal gold (needs gold tree)'
  if (goldKind === 'clause' && !verbal) return 'parser-suspect: no predicate-like root for a clausal gold'
  return 'converter-or-parser: needs gold dependency tree to separate'
}

function scoreRecord(rec: any): Row {
  const cand = candidateById.get(rec.id)
  const corp = corpusById.get(rec.id)
  const sk = rec.display?.skeleton ?? { state: 'analysis-error' }
  const text: string = rec.input?.analysisText ?? ''
  const source: string = rec.input?.trimmed ?? rec.text
  // Recorded tokens are the RAW service output: Python code-point offsets. Displayed spans are
  // UTF-16 offsets. Convert by position (as the product does) before checking alignment, so an
  // astral character earlier in the sentence is not reported as misalignment by the scorer itself.
  const tokens: Tok[] | null = rec.stanza?.tokens ? codePointTokensToUtf16(rec.input?.analysisText ?? '', rec.stanza.tokens) : null
  const fabricated: Row['fabricated'] = []
  // Phase 2B: subordinate-only / non-finite displays show the same slots (not as a main clause)
  if (sk.state === 'skeleton' || sk.state === 'subordinate-only' || sk.state === 'non-finite') {
    for (const slot of ['subject', 'subjectHead', 'verb', 'indirectObject', 'object', 'complement']) {
      const displayed = slot === 'subjectHead' ? sk.subjectHead : sk[slot]
      if (displayed == null && !sk.spans?.[slot]) continue
      const problems = spanProblems(text, tokens, sk.spans?.[slot], displayed, source, rec.input?.projection)
      for (const w of wordsAbsentFromSource(displayed, source)) problems.push(`word-absent-from-source:${w}`)
      if ((slot === 'subjectHead' || slot === 'verb') && positionalMismatch(displayed, sk.spans?.[slot], rec.input?.projection, source)) problems.push('not-source-rendering')
      if (problems.length) fabricated.push({ where: `skeleton.${slot}`, text: displayed ?? sk.spans?.[slot]?.text ?? null, problems })
    }
  }
  if (sk.state === 'phrase' && sk.phrase && sk.spans) {
    const items: Array<[string, string, any]> = [...phraseHeadItems(sk.phrase, sk.spans), ...sk.phrase.dependents.map((d: any, i: number) => [`phrase.${d.label}`, d.text, sk.spans.dependents[i]] as [string, string, any])]
    for (const [where, displayed, e] of items) {
      const problems = spanProblems(text, tokens, e ? { text: e.text, start: e.start, end: e.end } : null, displayed, source, rec.input?.projection)
      for (const w of wordsAbsentFromSource(displayed, source)) problems.push(`word-absent-from-source:${w}`)
      if (problems.length) fabricated.push({ where, text: displayed, problems })
    }
  }
  if (rec.display?.tree?.shown) {
    for (const node of flattenTree(rec.display.tree.nodes ?? [])) {
      if (!node.text) continue
      const problems = spanProblems(text, tokens, { text: node.text, start: node.start, end: node.end }, node.text, source, rec.input?.projection).filter((p) => p !== 'text-mismatch')
      for (const w of wordsAbsentFromSource(node.text, source)) problems.push(`word-absent-from-source:${w}`)
      if (problems.length) fabricated.push({ where: `tree.${node.role}`, text: node.text, problems })
    }
  }

  let goldKind: Row['goldKind'] = null
  let gold: GoldSkeleton | null = null
  let hasMainFinite = true
  if (cand) { gold = cand.expected.skeleton; hasMainFinite = cand.expected.hasMainFinitePredicate; goldKind = gold ? 'clause' : 'nonclausal' }
  else if (corp) { gold = corpusGoldSkeleton(corp); goldKind = 'clause' }

  const shown = sk.state === 'skeleton'
  let slotResults: Row['slotResults'] = null
  const wrongRoleSlots: string[] = []
  let correctDisplay: boolean | null = null
  if (goldKind === 'clause' && gold) {
    if (shown) {
      slotResults = compareSkeleton(gold, sk)
      for (const [slot, ok] of Object.entries(slotResults)) {
        if (ok || slot === 'pattern') continue
        const displayed = sk[slot]
        const isFabricated = fabricated.some((f) => f.where === `skeleton.${slot}`)
        if (displayed != null && !isFabricated) wrongRoleSlots.push(slot)
      }
      correctDisplay = Object.values(slotResults).every(Boolean)
    } else correctDisplay = false
  } else if (goldKind === 'nonclausal') {
    // shown as anything but a main clause (Phase 2B: phrase / subordinate-only / non-finite)
    correctDisplay = ['no-main-predicate', 'phrase', 'subordinate-only', 'non-finite'].includes(sk.state)
    if (shown) for (const slot of ['subject', 'verb', 'indirectObject', 'object', 'complement']) {
      if (sk[slot] != null && !fabricated.some((f) => f.where === `skeleton.${slot}`)) wrongRoleSlots.push(slot)
    }
  }
  const nonclausalAsComplete = cand ? (!hasMainFinite || goldKind === 'nonclausal') ? shown && sk.verb != null : null : null

  // False rejection: syntax withheld although the parser-derived core was correct for the gold.
  let falseRejection: boolean | null = null
  if (goldKind === 'clause' && gold) {
    const withheld = sk.state === 'validation-failed' || sk.state === 'no-main-predicate' || sk.state === 'undetermined'
    if (withheld) {
      const cs = rec.stanza?.internals?.coreSet
      const p0 = cs?.predicateCores?.[0]
      const pre = p0 ? { subject: cs.subjectPresentationText ?? cs.subject?.text ?? null, verb: p0.verb?.text ?? null, indirectObject: p0.indirectObjectPresentationText ?? p0.indirectObject?.text ?? null, object: p0.objectPresentationText ?? p0.object?.text ?? null, complement: p0.complementPresentationText ?? p0.complement?.text ?? null, pattern: p0.pattern } : null
      falseRejection = pre ? Object.values(compareSkeleton(gold, pre)).every(Boolean) : false
    } else falseRejection = false
  }

  const stanzaCalls = rec.stanza?.calls ?? []
  return {
    id: rec.id, set: rec.set, split: rec.split, category: cand?.category ?? (rec.set === 'corpus96' ? 'corpus96' : rec.set),
    state: sk.state, error: rec.error ?? null, fabricated, goldKind, slotResults, wrongRoleSlots, correctDisplay,
    undetermined: !['skeleton', 'phrase', 'subordinate-only', 'non-finite', 'analysis-error'].includes(sk.state),
    nonclausalAsComplete, falseRejection,
    rejectedElements: (rec.pipeline?.syntaxAuthority?.rejectedElements?.length ?? 0) + (rec.display?.tree?.rejected?.length ?? 0),
    llmCount: rec.llm?.count ?? 0, llmLabels: (rec.llm?.calls ?? []).map((c: any) => c.label),
    totalMs: rec.totalMs, analysisMs: rec.analysisMs, readingSupportMs: rec.readingSupportMs,
    stanzaMs: stanzaCalls.length ? stanzaCalls.reduce((a: number, c: any) => a + c.ms, 0) : null,
    triage: triage(rec, goldKind, correctDisplay),
    vocabularyShown: Boolean(rec.display?.vocabularyShown),
    expressionsStatus: rec.display?.expressionsStatus ?? 'not-started',
    translationPresent: Boolean(rec.display?.referenceTranslation),
    treeShown: Boolean(rec.display?.tree?.shown),
    lostSource: lostSourceOf(rec, source),
    equationRepresentation: rec.input?.equationRepresentation ?? null,
    vocabularyNotInSource: vocabularyNotInSourceOf(rec, source),
    ...(() => { const h = highlightCheck(rec); return { highlightMismatches: h.mismatches, highlightChecked: h.checked } })(),
    ...(() => { const l = surfaceLeaksOf(rec, source); return { surfaceLeaks: l.surface, freeTextMentions: l.free } })(),
    displayed: { state: sk.state, S: sk.subject ?? null, V: sk.verb ?? null, IO: sk.indirectObject ?? null, O: sk.object ?? null, C: sk.complement ?? null, pattern: sk.pattern ?? null, syntax: rec.pipeline?.syntaxAuthority?.status ?? rec.pipeline?.syntaxAuthority?.source ?? null, coreRepair: rec.pipeline?.coreRepair ?? null },
  }
}

const rows = all.map(scoreRecord)
const rate = (xs: Row[], f: (r: Row) => boolean | null) => { const d = xs.filter((r) => f(r) !== null); return { n: d.length, hits: d.filter((r) => f(r) === true).length, rate: d.length ? +(d.filter((r) => f(r) === true).length / d.length).toFixed(4) : null } }
const pct = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))]!) }
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

function summarize(xs: Row[]) {
  const clauseGold = xs.filter((r) => r.goldKind === 'clause')
  const slotRate = (slot: string) => rate(clauseGold.filter((r) => r.slotResults), (r) => r.slotResults![slot]!)
  const labels: Record<string, number> = {}
  for (const r of xs) for (const l of r.llmLabels) labels[l.replace(/\.(initial|repair\.\d+)$/, '')] = (labels[l.replace(/\.(initial|repair\.\d+)$/, '')] ?? 0) + 1
  const problemCounts: Record<string, number> = {}
  for (const r of xs) for (const f of r.fabricated) for (const p of f.problems) {
    const key = p.startsWith('placeholder-leak') ? 'placeholder-leak' : p
    problemCounts[key] = (problemCounts[key] ?? 0) + 1
  }
  const support = (pred: (r: Row) => boolean) => rate(xs, (r) => pred(r))
  return {
    cases: xs.length,
    states: xs.reduce((a: Record<string, number>, r) => { a[r.state] = (a[r.state] ?? 0) + 1; return a }, {}),
    fabricatedElementsByProblem: problemCounts,
    readingSupport: {
      vocabularyShown: support((r) => r.vocabularyShown),
      expressionsSucceeded: support((r) => r.expressionsStatus === 'success'),
      expressionsNotStarted: support((r) => r.expressionsStatus === 'not-started'),
      referenceTranslationPresent: support((r) => r.translationPresent),
      structureTreeShown: support((r) => r.treeShown),
    },
    fabricatedElements: sum(xs.map((r) => r.fabricated.length)),
    phase2a: {
      vocabularyNotInSource: sum(xs.map((r) => r.vocabularyNotInSource.length)),
      equationRepresentation: xs.reduce((a: Record<string, number>, r) => { if (r.equationRepresentation) a[r.equationRepresentation] = (a[r.equationRepresentation] ?? 0) + 1; return a }, {}),
      unintendedSourceLossCases: xs.filter((r) => r.lostSource.some((l) => l.kind === 'unintended')).length,
      lostSourceByKind: xs.reduce((a: Record<string, number>, r) => { for (const l of r.lostSource) a[l.kind] = (a[l.kind] ?? 0) + 1; return a }, {}),
      highlightChecked: sum(xs.map((r) => r.highlightChecked)),
      highlightMismatches: sum(xs.map((r) => r.highlightMismatches.length)),
      casesWithHighlightMismatch: xs.filter((r) => r.highlightMismatches.length).length,
      surfaceLeaks: sum(xs.map((r) => r.surfaceLeaks.length)),
      surfaceLeaksByWhere: xs.reduce((a: Record<string, number>, r) => { for (const l of r.surfaceLeaks) a[l.where] = (a[l.where] ?? 0) + 1; return a }, {}),
      freeTextMentions: xs.reduce((a: Record<string, number>, r) => { for (const l of r.freeTextMentions) a[l.where] = (a[l.where] ?? 0) + 1; return a }, {}),
    },
    casesWithFabricatedElements: xs.filter((r) => r.fabricated.length).length,
    wrongRoleElements: sum(xs.map((r) => r.wrongRoleSlots.length)),
    rejectedByInvariants: sum(xs.map((r) => r.rejectedElements)),
    correctDisplay: rate(xs, (r) => r.correctDisplay),
    undetermined: rate(xs, (r) => r.undetermined),
    falseRejection: rate(xs, (r) => r.falseRejection),
    nonclausalAsComplete: rate(xs, (r) => r.nonclausalAsComplete),
    completeSentenceSkeleton: {
      itemAllSlotsCorrect: rate(clauseGold, (r) => r.correctDisplay),
      subject: slotRate('subject'), verb: slotRate('verb'), object: slotRate('object'), complement: slotRate('complement'), indirectObject: slotRate('indirectObject'), pattern: slotRate('pattern'),
    },
    llm: { callsTotal: sum(xs.map((r) => r.llmCount)), callsPerCaseMean: +(sum(xs.map((r) => r.llmCount)) / Math.max(1, xs.length)).toFixed(2), byLabel: labels },
    timingMs: {
      total: { p50: pct(xs.map((r) => r.totalMs), 0.5), p95: pct(xs.map((r) => r.totalMs), 0.95), max: pct(xs.map((r) => r.totalMs), 1) },
      analysis: { p50: pct(xs.map((r) => r.analysisMs ?? 0), 0.5), p95: pct(xs.map((r) => r.analysisMs ?? 0), 0.95) },
      readingSupport: { p50: pct(xs.map((r) => r.readingSupportMs ?? 0), 0.5), p95: pct(xs.map((r) => r.readingSupportMs ?? 0), 0.95) },
      stanzaHttp: { p50: pct(xs.filter((r) => r.stanzaMs != null).map((r) => r.stanzaMs!), 0.5), p95: pct(xs.filter((r) => r.stanzaMs != null).map((r) => r.stanzaMs!), 0.95) },
    },
  }
}

// ---- existing Tree metrics (corpus only, comparable offsets only)
const treeEval = { comparable: 0, excludedNormalizedText: 0, treeNotShown: 0, flags: {} as Record<string, number> }
for (const rec of all.filter((r: any) => r.set === 'corpus96')) {
  if (rec.input?.analysisText !== rec.text) { treeEval.excludedNormalizedText++; continue }
  if (!rec.display?.tree?.shown) { treeEval.treeNotShown++; continue }
  treeEval.comparable++
  const m = evaluateTree(corpusById.get(rec.id) as any, rec.display.tree.nodes)
  for (const [k, v] of Object.entries(m)) if (v) treeEval.flags[k] = (treeEval.flags[k] ?? 0) + 1
}

// ---- repeated known-failure runs
const knownIds = [...new Set(known.map((r: any) => r.id))]
const repeats = knownIds.map((id) => {
  const recs = [all.find((r: any) => r.id === id), ...known.filter((r: any) => r.id === id)].filter(Boolean)
  const scored = recs.map(scoreRecord)
  return {
    id, runs: recs.length,
    displayedVerbs: [...new Set(scored.map((s) => `${s.displayed.state}:${s.displayed.V ?? '-'}`))],
    runsWithFabricatedElements: scored.filter((s) => s.fabricated.length).length,
    runsShowingSkeleton: scored.filter((s) => s.state === 'skeleton').length,
    llmCalls: scored.map((s) => s.llmCount),
  }
})

// ---- resources
let resources: unknown = null
const csvPath = path.join(runDir, 'resources.csv')
if (existsSync(csvPath)) {
  const lines = readFileSync(csvPath, 'utf8').trim().split('\n').slice(1)
  const docker: Record<string, { cpu: number[]; memMiB: number[] }> = {}
  const gpu: { mem: number[]; util: number[] } = { mem: [], util: [] }
  const toMiB = (s: string) => { const m = s.match(/([\d.]+)\s*([KMG]i?B)/); if (!m) return NaN; const v = +m[1]!; return m[2]!.startsWith('G') ? v * 1024 : m[2]!.startsWith('K') ? v / 1024 : v }
  for (const line of lines) {
    const cells = line.match(/("[^"]*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, '').replace(/^"|"$/g, ''))
    const [, src, name, cpu, mem, gmem, gutil] = cells
    if (src === 'docker') { (docker[name!] ??= { cpu: [], memMiB: [] }).cpu.push(+cpu!); docker[name!]!.memMiB.push(toMiB(mem!.split('/')[0]!)) }
    else if (src === 'gpu') { gpu.mem.push(+gmem!); gpu.util.push(+gutil!) }
  }
  const stats = (xs: number[]) => xs.length ? { mean: +(sum(xs) / xs.length).toFixed(1), max: Math.max(...xs), samples: xs.length } : null
  resources = {
    note: 'docker stats CPU% is relative to one core; GPU figures are whole-GPU totals shared by Ollama, PaddleOCR and the host desktop',
    containers: Object.fromEntries(Object.entries(docker).map(([k, v]) => [k.replace('paper-grammar-tutor-', ''), { cpuPercent: stats(v.cpu), memMiB: stats(v.memMiB) }])),
    gpu: { memUsedMiB: stats(gpu.mem), utilPercent: stats(gpu.util) },
  }
}

const bySet = (s: string) => rows.filter((r) => r.set === s)
const phase2aRows = phase2aRecs.map(scoreRecord)
const phase2bRows = phase2bRecs.map(scoreRecord)
const out = {
  runDir, scoredAt: new Date().toISOString(),
  provenance: {
    candidates: 'cases.ts: provisional-ai-single annotation, humanVerified=false, constructed sentences (except one user-reported title)',
    corpus96: 'existing repo gold (dataset.ts / blindHoldoutV2.ts); provenance/independence not re-audited; clausal-only schema',
    triage: 'heuristic labels only; no gold dependency trees exist, so converter-only accuracy is NOT measured',
  },
  overall: summarize(rows),
  corpus96: summarize(bySet('corpus96')),
  candidates: summarize(bySet('candidates')),
  candidatesByCategory: Object.fromEntries([...new Set(bySet('candidates').map((r) => r.category))].map((c) => [c, summarize(bySet('candidates').filter((r) => r.category === c))])),
  phase2aSet: phase2aRows.length ? summarize(phase2aRows) : null,
  phase2aByCategory: phase2aRows.length ? Object.fromEntries([...new Set(phase2aRows.map((r) => r.category))].map((c) => [c, summarize(phase2aRows.filter((r) => r.category === c))])) : null,
  phase2bSet: phase2bRows.length ? summarize(phase2bRows) : null,
  existingTreeMetricsCorpus96: treeEval,
  knownFailureRepeats: repeats,
  resources,
  rows,
  phase2aRows,
  phase2bRows,
}
writeFileSync(outFile, JSON.stringify(out, null, 2))
console.log(JSON.stringify({ overall: out.overall, corpus96: { correctDisplay: out.corpus96.correctDisplay, skeleton: out.corpus96.completeSentenceSkeleton }, candidates: { correctDisplay: out.candidates.correctDisplay, nonclausalAsComplete: out.candidates.nonclausalAsComplete }, tree: treeEval, repeats }, null, 1))
