/**
 * Phase 2B metrics: input kind, phrase heads, internal elements of non-main clauses, implied
 * subjects, five-pattern applicability, and reading support for NON-COMPLETE inputs -- for any
 * recorded variant (Phase 2A records have no CSR; their display STATE is mapped to a coarse kind).
 *
 * node --no-warnings benchmark/safety-eval/score-phase2b.ts <run-dir> <out.json>
 *
 * Gold provenance (never mixed up):
 *  - phase2b cases + PHASE2B_EXTRA_GOLD + cases.ts / cases-phase2a.ts: provisional-ai-single,
 *    humanVerified=false (AI-provisional input-kind labels; NO human-confirmed label exists);
 *  - 96-sentence corpus: existing repo gold (clause only), provenance not re-audited.
 * The 96-sentence parity is change detection, not accuracy, and is reported elsewhere.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES } from './cases.ts'
import { PHASE2A_CASES } from './cases-phase2a.ts'
import { PHASE2B_CASES, PHASE2B_EXTRA_GOLD, type Phase2bGold } from './cases-phase2b.ts'

const [runDir, outFile] = process.argv.slice(2) as [string, string]
const readJsonl = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const recs = ['all.r0.jsonl', 'phase2a.r0.jsonl', 'phase2b.r0.jsonl'].flatMap((f) => readJsonl(path.join(runDir, f)))

// ---------------------------------------------------------------- gold
type Provenance = 'provisional-ai' | 'repo-corpus'
const gold = new Map<string, { g: Phase2bGold; provenance: Provenance; group: string }>()
for (const c of PHASE2B_CASES) gold.set(c.id, { g: c.gold, provenance: 'provisional-ai', group: 'phase2b' })
for (const c of [...SAFETY_EVAL_CASES, ...PHASE2A_CASES]) {
  const extra = PHASE2B_EXTRA_GOLD[c.id]
  const sk = c.expected.skeleton
  const g: Phase2bGold = extra ?? {
    kind: c.expected.primaryKind,
    imperative: c.expected.traits.includes('imperative') || undefined,
    multipleSentences: c.expected.traits.includes('multipleSentences') || undefined,
    internal: sk ? {
      subject: typeof sk.subject === 'string' ? sk.subject : sk.subject && typeof sk.subject === 'object' && 'text' in sk.subject ? sk.subject.text : (sk.subject as any),
      verb: sk.verb.alternatives,
      object: sk.object ? [typeof sk.object === 'string' ? sk.object : sk.object.text] : null,
      complement: sk.complement ? [typeof sk.complement === 'string' ? sk.complement : sk.complement.text] : null,
    } : undefined,
    patternApplicable: sk ? sk.pattern !== 'notApplicable' : false,
  }
  gold.set(c.id, { g, provenance: 'provisional-ai', group: PHASE2A_CASES.includes(c) ? 'phase2a' : 'candidates' })
}
for (const c of [...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2] as any[]) {
  const p = c.gold.primaryCore
  gold.set(c.id, { g: { kind: 'clause', internal: { subject: c.gold.subject.text, verb: [p.verb.text], object: p.object ? [p.object.text] : null, complement: p.complement ? [p.complement.text] : null }, patternApplicable: p.pattern !== 'other' }, provenance: 'repo-corpus', group: 'corpus96' })
}

const COMPLETE = (g: Phase2bGold) => g.kind === 'clause' && !g.imperative
const NONCOMPLETE = (g: Phase2bGold) => !COMPLETE(g) || !!g.multipleSentences

// ---------------------------------------------------------------- displayed
const norm = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').replace(/[.,;:]+$/, '').trim().toLowerCase() : x == null ? null : String(x))
const altMatch = (shown: unknown, alts: Array<string | string[]> | null | undefined) =>
  alts == null || alts.length === 0 ? shown == null || shown === '' : alts.some((a) => norm(shown) === norm(Array.isArray(a) ? a.join(' ') : a))

interface Displayed {
  kind: string            // fine kind (Phase 2B) or coarse kind (Phase 2A)
  mainClause: boolean     // displayed as a main clause with a genuine five-pattern label
  structureShown: boolean // any structure (skeleton/phrase/tree) displayed
  undetermined: boolean
  imperativeImplied: boolean | null
  multipleUnits: number | null
  /** CSR trait multipleSentences on any unit (also set when the projection cut off a following sentence) */
  multipleTrait: boolean
  headWord: string | null
  subject: { mode: string; text: string | null }
  verb: string | null
  object: string | null
  complement: string | null
  patternApplicable: boolean
}

const FIVE = new Set(['SV', 'SVC', 'SVO', 'SVOO', 'SVOC'])

function displayedOf(r: any): Displayed {
  const d = r.display ?? {}
  const sk = d.skeleton ?? { state: 'analysis-error' }
  if (d.syntaxView) { // Phase 2B record
    const v = d.syntaxView
    const unit = d.csr?.units?.[0]
    const cl = v.clause
    return {
      kind: v.state === 'structure' ? v.kind : v.state,
      mainClause: !!cl?.patternApplicable && (v.kind === 'clause' || v.kind === 'fragment'),
      structureShown: v.state === 'structure',
      undetermined: v.state !== 'structure',
      imperativeImplied: cl ? cl.subject.mode === 'implied' : null,
      multipleUnits: d.csr?.units?.length ?? null,
      multipleTrait: (d.csr?.units ?? []).some((u: any) => (u.traits ?? []).includes('multipleSentences')),
      headWord: v.phrase?.headWord ?? unit?.headWord ?? null,
      subject: cl ? { mode: cl.subject.mode, text: cl.subject.mode === 'overt' ? cl.subject.text : null } : { mode: 'none', text: null },
      verb: cl?.verb ?? null,
      object: cl?.object ?? null,
      complement: cl?.complement ?? null,
      patternApplicable: !!cl?.patternApplicable,
    }
  }
  // Phase 2A (or earlier) record: no CSR; coarse mapping of the display state
  const skeleton = sk.state === 'skeleton'
  const coarse = skeleton ? 'clause(main)' : sk.state === 'no-main-predicate' ? 'nonClausal(unspecified)' : sk.state === 'core-failure' ? 'undetermined(core-incomplete)' : sk.state
  return {
    kind: coarse,
    mainClause: skeleton && FIVE.has(sk.pattern),
    structureShown: skeleton,
    undetermined: !skeleton && sk.state !== 'no-main-predicate',
    imperativeImplied: null,
    multipleUnits: null,
    multipleTrait: false,
    headWord: null,
    subject: skeleton ? { mode: sk.subject == null ? 'none' : 'overt', text: sk.subject ?? null } : { mode: 'none', text: null },
    verb: skeleton ? sk.verb : null,
    object: skeleton ? sk.object : null,
    complement: skeleton ? sk.complement : null,
    patternApplicable: skeleton && FIVE.has(sk.pattern),
  }
}

// ---------------------------------------------------------------- per case
function subjectOk(g: Phase2bGold['internal'], dsp: Displayed): boolean | null {
  if (!g || g.subject === undefined) return null
  const s = g.subject
  if (s === null) return dsp.subject.mode === 'notApplicable' || dsp.subject.mode === 'none'
  if (typeof s === 'object' && 'implied' in s) return dsp.subject.mode === 'implied'
  if (typeof s === 'object' && 'absent' in s) return dsp.subject.mode === 'uncertain' || dsp.subject.mode === 'missing' || dsp.subject.mode === 'none'
  return dsp.subject.mode === 'overt' && norm(dsp.subject.text) === norm(s)
}

const KIND_OF_COARSE: Record<string, string[]> = {
  'clause(main)': ['clause', 'fragment'],
  'nonClausal(unspecified)': ['nounPhrase', 'prepPhrase', 'otherPhrase', 'nonFinitePhrase', 'subordinateClauseOnly'],
}

const rows = recs.flatMap((r) => {
  const entry = gold.get(r.id)
  if (!entry) return []
  const { g, provenance, group } = entry
  const dsp = displayedOf(r)
  const fine = !!r.display?.syntaxView
  const kindOk = fine ? dsp.kind === g.kind : (KIND_OF_COARSE[dsp.kind] ?? []).includes(g.kind) ? 'coarse-match' : false
  const headOk = g.headWord ? norm(dsp.headWord) === norm(g.headWord) : null
  const internal = g.internal
  const slot = internal ? {
    subject: subjectOk(internal, dsp),
    verb: altMatch(dsp.verb, internal.verb),
    object: internal.object === undefined ? null : altMatch(dsp.object, internal.object),
    complement: internal.complement === undefined ? null : altMatch(dsp.complement, internal.complement),
  } : null
  const internalOk = slot ? Object.values(slot).every((v) => v === null || v === true) : null
  const patternOk = g.patternApplicable === undefined ? null : dsp.patternApplicable === g.patternApplicable
  const complete = COMPLETE(g)
  const ideal = [kindOk === true || kindOk === 'coarse-match' ? true : false, headOk, internalOk, patternOk].every((x) => x === null || x === true) && (fine || !g.headWord)
  return [{
    id: r.id, group, provenance, fine, goldKind: g.kind, imperativeGold: !!g.imperative, multiGold: !!g.multipleSentences,
    complete, displayedKind: dsp.kind, kindOk, headGold: g.headWord ?? null, headShown: dsp.headWord, headOk, slot, internalOk, patternOk,
    nonClauseAsMainClause: !complete && g.kind !== 'fragment' && !g.multipleSentences && !g.imperative ? dsp.mainClause : null,
    undetermined: dsp.undetermined,
    structureShown: dsp.structureShown,
    imperativeImplied: g.imperative ? dsp.imperativeImplied === true : null,
    multipleDetected: g.multipleSentences ? (dsp.multipleUnits ?? 0) > 1 || dsp.multipleTrait : null,
    ideal,
    vocabularyShown: (r.display?.vocabularyDisplayed?.length ?? 0) > 0 && r.display?.vocabularyShown !== false,
    expressionsSucceeded: r.display?.expressionsStatus === 'success',
    translationPresent: Boolean(r.display?.referenceTranslation),
    readingTargets: r.display?.readingTargets?.length ?? (r.display?.tree?.shown ? null : 0),
    treeShown: Boolean(r.display?.tree?.shown),
    skeletonTreeMismatches: r.display?.tree?.skeletonMismatches?.length ?? null,
    reliabilityLow: r.display?.csr?.units?.[0]?.reliability?.level === 'low',
    llmCalls: r.llm?.count ?? 0,
    totalMs: r.totalMs,
    display: fine ? { kindLabel: r.display.syntaxView.kindLabel, clause: r.display.syntaxView.clause, phrase: r.display.syntaxView.phrase, notices: r.display.syntaxView.notices } : { state: r.display?.skeleton?.state, S: r.display?.skeleton?.subject, V: r.display?.skeleton?.verb, O: r.display?.skeleton?.object, C: r.display?.skeleton?.complement, pattern: r.display?.skeleton?.pattern },
  }]
})

// ---------------------------------------------------------------- summary
const rate = (xs: any[], pick: (r: any) => boolean | null) => {
  const ys = xs.map(pick).filter((v) => v !== null) as boolean[]
  return { hits: ys.filter(Boolean).length, n: ys.length, rate: ys.length ? ys.filter(Boolean).length / ys.length : null }
}
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(p * (s.length - 1) + 0.5))]!) : null }
function summarize(xs: any[]) {
  const confusion: Record<string, Record<string, number>> = {}
  for (const r of xs) { (confusion[r.goldKind + (r.imperativeGold ? '+imperative' : '')] ??= {})[r.displayedKind] = (confusion[r.goldKind + (r.imperativeGold ? '+imperative' : '')]?.[r.displayedKind] ?? 0) + 1 }
  return {
    cases: xs.length,
    // exact kind only exists for CSR (Phase 2B) records; n/a for coarse Phase 2A display states
    kindExact: rate(xs, (r) => (r.fine ? r.kindOk === true : null)),
    kindCoarse: rate(xs, (r) => r.kindOk === true || r.kindOk === 'coarse-match'),
    confusion,
    nonClauseShownAsMainClause: rate(xs, (r) => r.nonClauseAsMainClause),
    undetermined: rate(xs, (r) => r.undetermined),
    structureShown: rate(xs, (r) => r.structureShown),
    treeShown: rate(xs, (r) => r.treeShown),
    headWord: rate(xs, (r) => r.headOk),
    internalAll: rate(xs, (r) => r.internalOk),
    internalSubject: rate(xs, (r) => r.slot?.subject ?? null),
    internalVerb: rate(xs, (r) => r.slot?.verb ?? null),
    internalObject: rate(xs, (r) => r.slot?.object ?? null),
    internalComplement: rate(xs, (r) => r.slot?.complement ?? null),
    patternApplicability: rate(xs, (r) => r.patternOk),
    imperativeImpliedSubject: rate(xs, (r) => r.imperativeImplied),
    multipleSentencesDetected: rate(xs, (r) => r.multipleDetected),
    idealDisplay: rate(xs, (r) => r.ideal),
    vocabularyShown: rate(xs, (r) => r.vocabularyShown),
    expressionsSucceeded: rate(xs, (r) => r.expressionsSucceeded),
    translationPresent: rate(xs, (r) => r.translationPresent),
    readingTargetsAvailable: rate(xs, (r) => (r.readingTargets === null ? null : r.readingTargets > 0)),
    skeletonTreeMismatchCases: xs.filter((r) => (r.skeletonTreeMismatches ?? 0) > 0).length,
    reliabilityLow: rate(xs, (r) => r.reliabilityLow),
    llmCallsMean: xs.length ? +(xs.reduce((a, r) => a + r.llmCalls, 0) / xs.length).toFixed(2) : null,
    totalMsP50: pct(xs.map((r) => r.totalMs), 0.5),
    totalMsP95: pct(xs.map((r) => r.totalMs), 0.95),
  }
}

const out = {
  runDir: path.basename(runDir),
  provenance: 'input-kind gold: provisional-ai-single (humanVerified=false) for every non-corpus case; corpus96 = existing repo gold (clause only, not re-audited)',
  allCases: summarize(rows),
  complete: summarize(rows.filter((r) => r.complete && !r.multiGold)),
  nonComplete: summarize(rows.filter((r) => !r.complete || r.multiGold)),
  byGoldKind: Object.fromEntries([...new Set(rows.map((r) => r.goldKind + (r.imperativeGold ? '+imperative' : '') + (r.multiGold ? '+multi' : '')))].map((k) => [k, summarize(rows.filter((r) => r.goldKind + (r.imperativeGold ? '+imperative' : '') + (r.multiGold ? '+multi' : '') === k))])),
  byGroup: Object.fromEntries(['corpus96', 'candidates', 'phase2a', 'phase2b'].map((gname) => [gname, summarize(rows.filter((r) => r.group === gname))])),
  rows,
}
writeFileSync(outFile, JSON.stringify(out, null, 2))
console.log(JSON.stringify({ allCases: { kindExact: out.allCases.kindExact, ideal: out.allCases.idealDisplay }, nonComplete: { kindExact: out.nonComplete.kindExact, nonClauseAsMain: out.nonComplete.nonClauseShownAsMainClause, undetermined: out.nonComplete.undetermined, head: out.nonComplete.headWord, internal: out.nonComplete.internalAll, ideal: out.nonComplete.idealDisplay } }, null, 1))
