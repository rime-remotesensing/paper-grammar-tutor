/**
 * Phase 2A — Phase 1 (latest) vs Phase 2A comparison report (Markdown).
 * Uses the score.ts outputs AND the raw run records (for analysis text / raw Stanza output).
 *
 * node --no-warnings benchmark/safety-eval/compare-phase2a.ts <p1-run-dir> <p1-score.json> <p2a-run-dir> <p2a-score.json> <out.md>
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [aDir, aScoreFile, bDir, bScoreFile, outFile] = process.argv.slice(2) as [string, string, string, string, string]
const A = JSON.parse(readFileSync(aScoreFile, 'utf8'))
const B = JSON.parse(readFileSync(bScoreFile, 'utf8'))
const readJsonl = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
const recs = (dir: string) => new Map<string, any>([...readJsonl(path.join(dir, 'all.r0.jsonl')), ...readJsonl(path.join(dir, 'phase2a.r0.jsonl'))].map((r) => [r.id, r]))
const aRecs = recs(aDir)
const bRecs = recs(bDir)

const fmtRate = (x: any) => (x?.rate === null || x?.rate === undefined ? 'n/a' : `${x.hits}/${x.n} (${(x.rate * 100).toFixed(1)}%)`)
const line = (label: string, a: unknown, b: unknown) => `| ${label} | ${a} | ${b} |`
const disp = (d: any) => d.state === 'skeleton' ? `S=${d.S ?? '∅'} / V=${d.V ?? '∅'}${d.O ? ` / O=${d.O}` : ''}${d.C ? ` / C=${d.C}` : ''}${d.IO ? ` / IO=${d.IO}` : ''} [${d.pattern}]` : `«${d.state}»`

const out: string[] = ['# Phase 2A vs Phase 1 (latest main) — comparison', '',
  'Gold: provisional AI annotation (not human-verified). 96-sentence parity is change detection, not accuracy.', '']
for (const scope of ['overall', 'corpus96', 'candidates', 'phase2aSet'] as const) {
  const a = A[scope]; const b = B[scope]
  if (!a || !b) continue
  out.push(`## ${scope}`, '', '| metric | Phase 1 | Phase 2A |', '|---|---|---|',
    line('cases', a.cases, b.cases),
    line('display states', JSON.stringify(a.states), JSON.stringify(b.states)),
    line('fabricated displayed elements (by problem)', `${a.fabricatedElements} ${JSON.stringify(a.fabricatedElementsByProblem)}`, `${b.fabricatedElements} ${JSON.stringify(b.fabricatedElementsByProblem)}`),
    line('wrong-role elements (gold)', a.wrongRoleElements, b.wrongRoleElements),
    line('elements rejected by invariants', a.rejectedByInvariants, b.rejectedByInvariants),
    line('correct display (gold)', fmtRate(a.correctDisplay), fmtRate(b.correctDisplay)),
    line('undetermined', fmtRate(a.undetermined), fmtRate(b.undetermined)),
    line('false rejection', fmtRate(a.falseRejection), fmtRate(b.falseRejection)),
    line('non-clausal shown as complete', fmtRate(a.nonclausalAsComplete), fmtRate(b.nonclausalAsComplete)),
    line('complete-sentence skeleton all slots', fmtRate(a.completeSentenceSkeleton.itemAllSlotsCorrect), fmtRate(b.completeSentenceSkeleton.itemAllSlotsCorrect)),
    ...['subject', 'verb', 'object', 'complement', 'pattern'].map((s) => line(`  slot ${s}`, fmtRate(a.completeSentenceSkeleton[s]), fmtRate(b.completeSentenceSkeleton[s]))),
    line('equation representation (Phase 2A selection)', JSON.stringify(a.phase2a.equationRepresentation ?? {}), JSON.stringify(b.phase2a.equationRepresentation ?? {})),
    line('cases with unintended source loss', a.phase2a.unintendedSourceLossCases, b.phase2a.unintendedSourceLossCases),
    line('lost source by kind', JSON.stringify(a.phase2a.lostSourceByKind), JSON.stringify(b.phase2a.lostSourceByKind)),
    line('highlight mismatches / checked', `${a.phase2a.highlightMismatches} / ${a.phase2a.highlightChecked}`, `${b.phase2a.highlightMismatches} / ${b.phase2a.highlightChecked}`),
    line('surface leaks (vocabulary/expressions)', `${a.phase2a.surfaceLeaks} ${JSON.stringify(a.phase2a.surfaceLeaksByWhere)}`, `${b.phase2a.surfaceLeaks} ${JSON.stringify(b.phase2a.surfaceLeaksByWhere)}`),
    line('displayed vocabulary words absent from the source', a.phase2a.vocabularyNotInSource ?? 'n/a', b.phase2a.vocabularyNotInSource ?? 'n/a'),
    line('LLM free-text mentions of internal spellings', JSON.stringify(a.phase2a.freeTextMentions), JSON.stringify(b.phase2a.freeTextMentions)),
    line('vocabulary shown', fmtRate(a.readingSupport.vocabularyShown), fmtRate(b.readingSupport.vocabularyShown)),
    line('expressions succeeded', fmtRate(a.readingSupport.expressionsSucceeded), fmtRate(b.readingSupport.expressionsSucceeded)),
    line('translation present', fmtRate(a.readingSupport.referenceTranslationPresent), fmtRate(b.readingSupport.referenceTranslationPresent)),
    line('tree shown', fmtRate(a.readingSupport.structureTreeShown), fmtRate(b.readingSupport.structureTreeShown)),
    line('LLM calls (per case)', `${a.llm.callsTotal} (${a.llm.callsPerCaseMean})`, `${b.llm.callsTotal} (${b.llm.callsPerCaseMean})`),
    line('total ms p50 / p95', `${a.timingMs.total.p50} / ${a.timingMs.total.p95}`, `${b.timingMs.total.p50} / ${b.timingMs.total.p95}`),
    line('Stanza HTTP ms p50 / p95', `${a.timingMs.stanzaHttp.p50} / ${a.timingMs.stanzaHttp.p95}`, `${b.timingMs.stanzaHttp.p50} / ${b.timingMs.stanzaHttp.p95}`),
    '')
}
if (A.existingTreeMetricsCorpus96 && B.existingTreeMetricsCorpus96) {
  out.push('## existing Tree metrics (corpus96, comparable cases)', '', '```', `Phase 1:  ${JSON.stringify(A.existingTreeMetricsCorpus96)}`, `Phase 2A: ${JSON.stringify(B.existingTreeMetricsCorpus96)}`, '```', '')
}

// ---- per-case changes
const aRows = new Map<string, any>([...A.rows, ...(A.phase2aRows ?? [])].map((r: any) => [r.id, r]))
const bRows = new Map<string, any>([...B.rows, ...(B.phase2aRows ?? [])].map((r: any) => [r.id, r]))
const changed: string[] = []
let improved = 0, regressed = 0, neutral = 0
for (const [id, b] of bRows) {
  const a = aRows.get(id)
  if (!a) continue
  const da = disp(a.displayed), db = disp(b.displayed)
  const leakA = a.fabricated.length, leakB = b.fabricated.length
  if (da === db && leakA === leakB) continue
  let tag = 'changed'
  if (a.correctDisplay === false && b.correctDisplay === true) { tag = 'IMPROVED'; improved++ }
  else if (a.correctDisplay === true && b.correctDisplay === false) { tag = 'REGRESSED'; regressed++ }
  else neutral++
  changed.push(`| ${id} | ${tag} | ${da} | ${db} |`)
}
out.push('## per-case display changes', '', `improved ${improved}, regressed ${regressed}, other changes ${neutral} (gold-based tags; provisional gold)`, '',
  '| case | tag | Phase 1 | Phase 2A |', '|---|---|---|---|', ...changed, '')

// ---- analysis text / raw Stanza output changes
const tokSig = (t: any[] | null) => (t ?? []).map((k) => `${k.text}/${k.upos}/${k.deprel}>${k.head}`).join(' ')
const textChanges: string[] = []
let sameText = 0, stanzaDiffSameText = 0
for (const [id, b] of bRecs) {
  const a = aRecs.get(id)
  if (!a) continue
  const ta = a.input?.analysisText, tb = b.input?.analysisText
  if (ta === tb) {
    sameText++
    if (tokSig(a.stanza?.tokens) !== tokSig(b.stanza?.tokens)) stanzaDiffSameText++
    continue
  }
  textChanges.push(`### ${id}`, '', `- source: \`${b.input?.trimmed}\``, `- Phase 1 analysis text: \`${ta}\``, `- Phase 2A analysis text: \`${tb}\``,
    `- Phase 1 Stanza: \`${tokSig(a.stanza?.tokens)}\``, `- Phase 2A Stanza: \`${tokSig(b.stanza?.tokens)}\``, '')
}
out.push('## normalization (analysis text) and raw Stanza output changes', '',
  `cases with identical analysis text: ${sameText}; of those, raw Stanza output differs: ${stanzaDiffSameText} (must be 0 — same input, same model)`,
  `cases whose analysis text changed: ${textChanges.filter((l) => l.startsWith('### ')).length}`, '', ...textChanges)

// ---- leaks / highlight mismatches in Phase 2A
const listing = (rows: Map<string, any>, label: string) => {
  const items: string[] = []
  for (const [id, r] of rows) {
    for (const f of r.fabricated) items.push(`- ${id}: ${f.where} \`${f.text}\` ${f.problems.join(',')}`)
    for (const s of r.surfaceLeaks ?? []) items.push(`- ${id}: ${s.where} \`${s.text}\` ${s.markers.join(',')}`)
    for (const h of r.highlightMismatches ?? []) items.push(`- ${id}: highlight ${h.where} displayed \`${h.displayed}\` vs highlighted \`${h.highlighted}\``)
    for (const w of r.vocabularyNotInSource ?? []) items.push(`- ${id}: vocabulary word absent from source \`${w}\``)
    for (const l of r.lostSource ?? []) if (l.kind === 'unintended') items.push(`- ${id}: unintended source loss \`${l.text}\``)
  }
  return [`## ${label}`, '', ...(items.length ? items : ['(none)']), '']
}
out.push(...listing(aRows, 'Phase 1: leaks / highlight mismatches / unintended loss'), ...listing(bRows, 'Phase 2A: leaks / highlight mismatches / unintended loss'))
writeFileSync(outFile, out.join('\n'))
console.log(`wrote ${outFile}: improved ${improved}, regressed ${regressed}, other ${neutral}`)
