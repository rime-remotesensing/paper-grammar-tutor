/**
 * Phase 2B — Phase 2A (final) vs Phase 2B comparison report (Markdown).
 *
 * node --no-warnings benchmark/safety-eval/compare-phase2b.ts <A-run-dir> <A-score.json> <A-p2b-score.json> <B-run-dir> <B-score.json> <B-p2b-score.json> <out.md>
 * (score.json from score.ts; p2b-score.json from score-phase2b.ts)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [aDir, aScoreF, aP2bF, bDir, bScoreF, bP2bF, outFile] = process.argv.slice(2) as string[] as [string, string, string, string, string, string, string]
const J = (f: string) => JSON.parse(readFileSync(f, 'utf8'))
const A = J(aScoreF), B = J(bScoreF), A2 = J(aP2bF), B2 = J(bP2bF)
const readJsonl = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const recs = (d: string) => new Map<string, any>(['all.r0.jsonl', 'phase2a.r0.jsonl', 'phase2b.r0.jsonl'].flatMap((f) => readJsonl(path.join(d, f))).map((r) => [r.id, r]))
const aRecs = recs(aDir), bRecs = recs(bDir)

const fr = (x: any) => (x?.rate === null || x?.rate === undefined ? 'n/a' : `${x.hits}/${x.n} (${(x.rate * 100).toFixed(1)}%)`)
const row = (label: string, a: unknown, b: unknown) => `| ${label} | ${a} | ${b} |`
const out: string[] = [
  '# Phase 2B vs Phase 2A (final main code) — comparison', '',
  'Gold: provisional AI annotation (humanVerified=false) for every input-kind label and every non-corpus case; the 96-sentence corpus gold is the existing repository gold (clause only). The 96-sentence parity is change detection, not linguistic accuracy.', '',
]

// ---- 1. existing (Phase 0–2A) metrics
out.push('## 1. Existing metrics (score.ts)', '')
for (const scope of ['overall', 'corpus96', 'candidates', 'phase2aSet', 'phase2bSet'] as const) {
  const a = A[scope], b = B[scope]
  if (!a || !b) continue
  out.push(`### ${scope}`, '', '| metric | Phase 2A | Phase 2B |', '|---|---|---|',
    row('cases', a.cases, b.cases),
    row('display states', JSON.stringify(a.states), JSON.stringify(b.states)),
    row('correct display (clause gold) / non-main display (non-clausal gold)', fr(a.correctDisplay), fr(b.correctDisplay)),
    row('undetermined', fr(a.undetermined), fr(b.undetermined)),
    row('false rejection', fr(a.falseRejection), fr(b.falseRejection)),
    row('non-clausal shown as complete', fr(a.nonclausalAsComplete), fr(b.nonclausalAsComplete)),
    row('fabricated displayed elements', `${a.fabricatedElements} ${JSON.stringify(a.fabricatedElementsByProblem)}`, `${b.fabricatedElements} ${JSON.stringify(b.fabricatedElementsByProblem)}`),
    row('wrong-role elements (gold)', a.wrongRoleElements, b.wrongRoleElements),
    row('highlight mismatches / checked', `${a.phase2a.highlightMismatches} / ${a.phase2a.highlightChecked}`, `${b.phase2a.highlightMismatches} / ${b.phase2a.highlightChecked}`),
    row('surface leaks', `${a.phase2a.surfaceLeaks}`, `${b.phase2a.surfaceLeaks}`),
    row('displayed vocabulary absent from source', a.phase2a.vocabularyNotInSource, b.phase2a.vocabularyNotInSource),
    row('unintended source loss (cases)', a.phase2a.unintendedSourceLossCases, b.phase2a.unintendedSourceLossCases),
    row('LLM free-text mentions', JSON.stringify(a.phase2a.freeTextMentions), JSON.stringify(b.phase2a.freeTextMentions)),
    row('vocabulary shown', fr(a.readingSupport.vocabularyShown), fr(b.readingSupport.vocabularyShown)),
    row('expressions succeeded', fr(a.readingSupport.expressionsSucceeded), fr(b.readingSupport.expressionsSucceeded)),
    row('translation present', fr(a.readingSupport.referenceTranslationPresent), fr(b.readingSupport.referenceTranslationPresent)),
    row('tree shown', fr(a.readingSupport.structureTreeShown), fr(b.readingSupport.structureTreeShown)),
    row('LLM calls (per case)', `${a.llm.callsTotal} (${a.llm.callsPerCaseMean})`, `${b.llm.callsTotal} (${b.llm.callsPerCaseMean})`),
    row('total ms p50 / p95', `${a.timingMs.total.p50} / ${a.timingMs.total.p95}`, `${b.timingMs.total.p50} / ${b.timingMs.total.p95}`),
    row('Stanza HTTP ms p50 / p95', `${a.timingMs.stanzaHttp.p50} / ${a.timingMs.stanzaHttp.p95}`, `${b.timingMs.stanzaHttp.p50} / ${b.timingMs.stanzaHttp.p95}`),
    '')
}
if (A.existingTreeMetricsCorpus96 && B.existingTreeMetricsCorpus96) {
  out.push('### existing Tree metrics (corpus96)', '', '```', `Phase 2A: ${JSON.stringify(A.existingTreeMetricsCorpus96)}`, `Phase 2B: ${JSON.stringify(B.existingTreeMetricsCorpus96)}`, '```', '')
}

// ---- 2. Phase 2B metrics
out.push('## 2. Phase 2B metrics (score-phase2b.ts)', '', 'Phase 2A has no input-kind concept: its display state is mapped coarsely (skeleton → clause(main); no-main-predicate → nonClausal(unspecified); core-failure → undetermined). Exact kind / head word are therefore n/a or 0 for Phase 2A by construction.', '')
const p2bMetrics: Array<[string, string]> = [
  ['cases', 'cases'], ['kind (exact, CSR only)', 'kindExact'], ['kind (coarse: main clause vs not)', 'kindCoarse'],
  ['non-clause shown as a main clause', 'nonClauseShownAsMainClause'], ['undetermined', 'undetermined'], ['structure shown', 'structureShown'],
  ['Tree shown', 'treeShown'], ['phrase head word', 'headWord'], ['internal elements (all)', 'internalAll'], ['  subject', 'internalSubject'],
  ['  verb', 'internalVerb'], ['  object', 'internalObject'], ['  complement', 'internalComplement'], ['five-pattern applicability', 'patternApplicability'],
  ['imperative: implied subject shown', 'imperativeImpliedSubject'], ['multiple sentences detected', 'multipleSentencesDetected'],
  ['ideal display (kind+head+internal+pattern)', 'idealDisplay'], ['vocabulary shown', 'vocabularyShown'], ['expressions succeeded', 'expressionsSucceeded'],
  ['translation present', 'translationPresent'], ['Reading Guide targets available', 'readingTargetsAvailable'],
  ['Basic Skeleton / Tree mismatch (cases)', 'skeletonTreeMismatchCases'], ['reliability low', 'reliabilityLow'], ['LLM calls (mean)', 'llmCallsMean'],
  ['total ms p50', 'totalMsP50'], ['total ms p95', 'totalMsP95'],
]
const table = (a: any, b: any) => ['| metric | Phase 2A | Phase 2B |', '|---|---|---|', ...p2bMetrics.map(([label, k]) => row(label, typeof a[k] === 'object' && a[k] !== null ? fr(a[k]) : a[k], typeof b[k] === 'object' && b[k] !== null ? fr(b[k]) : b[k]))]
for (const scope of ['nonComplete', 'complete', 'allCases'] as const) out.push(`### ${scope}`, '', ...table(A2[scope], B2[scope]), '')
out.push('### by gold kind', '')
for (const k of Object.keys(B2.byGoldKind)) if (A2.byGoldKind[k]) out.push(`#### ${k}`, '', ...table(A2.byGoldKind[k], B2.byGoldKind[k]), '')
out.push('### confusion (gold kind → displayed kind)', '', '```', `Phase 2A: ${JSON.stringify(A2.nonComplete.confusion, null, 1)}`, `Phase 2B: ${JSON.stringify(B2.allCases.confusion, null, 1)}`, '```', '')

// ---- 3. per-case changes
const aRows = new Map<string, any>(A2.rows.map((r: any) => [r.id, r]))
const sig = (r: any) => JSON.stringify(r.display)
const aLegacy = new Map<string, any>([...A.rows, ...(A.phase2aRows ?? []), ...(A.phase2bRows ?? [])].map((r: any) => [r.id, r]))
const bLegacy = new Map<string, any>([...B.rows, ...(B.phase2aRows ?? []), ...(B.phase2bRows ?? [])].map((r: any) => [r.id, r]))
let improved = 0, regressed = 0
const lines: string[] = []
for (const b of B2.rows) {
  const a = aRows.get(b.id)
  if (!a) continue
  const la = aLegacy.get(b.id), lb = bLegacy.get(b.id)
  const legacyChange = la && lb && la.correctDisplay !== lb.correctDisplay
  const idealChange = a.ideal !== b.ideal
  const displayChanged = la && lb && JSON.stringify(la.displayed) !== JSON.stringify(lb.displayed)
  if (!idealChange && !legacyChange && !displayChanged) continue
  let tag = 'changed'
  const better = (!a.ideal && b.ideal) || (la?.correctDisplay === false && lb?.correctDisplay === true)
  const worse = (a.ideal && !b.ideal) || (la?.correctDisplay === true && lb?.correctDisplay === false)
  if (better && !worse) { tag = 'IMPROVED'; improved++ } else if (worse && !better) { tag = 'REGRESSED'; regressed++ } else if (better && worse) tag = 'MIXED'
  const bd = b.display
  const bDesc = bd.kindLabel ? `${bd.kindLabel}; ${bd.clause ? `S=${bd.clause.subject.text ?? '-'} V=${bd.clause.verb}${bd.clause.object ? ` O=${bd.clause.object}` : ''}${bd.clause.complement ? ` C=${bd.clause.complement}` : ''} 型=${bd.clause.patternText}` : ''}${bd.phrase ? `中心語=${bd.phrase.headWord}` : ''}` : JSON.stringify(bd)
  const ad = a.display
  const aDesc = `${ad.state}${ad.state === 'skeleton' ? ` S=${ad.S ?? '∅'} V=${ad.V}${ad.O ? ` O=${ad.O}` : ''}${ad.C ? ` C=${ad.C}` : ''} [${ad.pattern}]` : ''}`
  lines.push(`| ${b.id} | ${b.goldKind}${b.imperativeGold ? '+imp' : ''} | ${tag} | ${aDesc} | ${bDesc} |`)
}
out.push('## 3. Per-case changes', '', `improved ${improved}, regressed ${regressed} (tags from the provisional gold: "ideal display" for Phase 2B metrics, score.ts correctDisplay for complete sentences)`, '',
  '| case | gold kind | tag | Phase 2A | Phase 2B |', '|---|---|---|---|---|', ...lines, '')

// ---- 4. normalization / raw Stanza identity
let same = 0, stanzaDiff = 0
const textDiff: string[] = []
const tokSig = (t: any[] | null) => (t ?? []).map((k) => `${k.text}/${k.upos}/${k.deprel}>${k.head}`).join(' ')
for (const [id, b] of bRecs) {
  const a = aRecs.get(id)
  if (!a) continue
  if (a.input?.analysisText !== b.input?.analysisText) { textDiff.push(id); continue }
  same++
  if (tokSig(a.stanza?.tokens) !== tokSig(b.stanza?.tokens)) stanzaDiff++
}
out.push('## 4. Normalization and raw parser output', '', `identical analysis text: ${same}; of those, raw Stanza output differs: ${stanzaDiff} (must be 0)`, `analysis text differs: ${textDiff.length} ${textDiff.join(', ')}`, '')

// ---- 5. Phase 2B problems listing
const items: string[] = []
for (const [id, r] of bLegacy) {
  for (const f of r.fabricated ?? []) items.push(`- ${id}: ${f.where} \`${f.text}\` ${f.problems.join(',')}`)
  for (const s of r.surfaceLeaks ?? []) items.push(`- ${id}: ${s.where} \`${s.text}\` ${s.markers.join(',')}`)
  for (const h of r.highlightMismatches ?? []) items.push(`- ${id}: highlight ${h.where} displayed \`${h.displayed}\` vs \`${h.highlighted}\``)
  for (const l of r.lostSource ?? []) if (l.kind === 'unintended') items.push(`- ${id}: unintended source loss \`${l.text}\``)
}
for (const r of B2.rows) if ((r.skeletonTreeMismatches ?? 0) > 0) items.push(`- ${r.id}: Basic Skeleton / Tree mismatch (${r.skeletonTreeMismatches})`)
out.push('## 5. Phase 2B: fabricated / leaks / highlight mismatches / source loss / Skeleton–Tree mismatches', '', ...(items.length ? items : ['(none)']), '')
writeFileSync(outFile, out.join('\n'))
console.log(`wrote ${outFile}: improved ${improved}, regressed ${regressed}`)
