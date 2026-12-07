/**
 * Phase 2B — deterministic (no LLM) rebuild of the CSR, Basic Skeleton view and Structure Tree of
 * recorded runs with a given source tree, from the RECORDED Stanza output.
 *
 * The Stanza service is replaced by a fetch stub that returns the recorded raw response for the
 * recorded analysis text (any other request fails), so the variant's own client (offset
 * conversion), `analyzeSyntaxAuthority`, CSR builder, legacy projection, grounding validation,
 * `buildSyntaxView` and `buildDisplayedStructureTree` run exactly as in the app. `resolveSyntax`
 * is not exported; its few lines are mirrored below.
 *
 * LLM-dependent inputs are taken from the record, not recomputed: the core shown in the skeleton
 * is the RECORDED effective core (identical to the projection's primary core unless a Qwen repair
 * changed it -- counted in the output) and `coreUncertain` is the recorded verification status.
 *
 * Phase 2C: when the source tree has the syntax track (`syntaxTrack.ts`), the product's own
 * `analyzeSyntaxTrack` is called instead of the mirror (the app's real code path), and
 * `coreUncertain` is false as in the Phase 2C panel (Qwen's complement verification no longer
 * reaches the CSR display). Rows record `syntaxPath` ('syntax-track' | 'mirror').
 *
 * usage: node rebuild-syntax-display.ts <src> <out.json> <run-dir> [<run-dir>...]
 *        (each run dir: all.r0.jsonl, phase2a.r0.jsonl, phase2b.r0.jsonl when present)
 */
import path from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const [src, out, ...runDirs] = process.argv.slice(2)
if (!src || !out || runDirs.length === 0) throw new Error('usage: rebuild-syntax-display.ts <src> <out.json> <run-dir>...')
const imp = (rel: string) => import(pathToFileURL(path.join(src, rel)).href)
const hasSyntaxTrack = existsSync(path.join(src, 'features/grammar/domain/syntaxTrack.ts'))
const m = {
  ...(hasSyntaxTrack ? await imp('features/grammar/domain/syntaxTrack.ts') : {}),
  ...(await imp('features/grammar/domain/analyzeSyntaxAuthority.ts')),
  ...(await imp('features/grammar/domain/syntax/buildCanonicalSyntax.ts')),
  ...(await imp('features/grammar/domain/syntax/legacyProjection.ts')),
  ...(await imp('features/grammar/domain/syntax/syntaxView.ts')),
  ...(await imp('features/grammar/domain/syntax/canonicalSyntax.ts')),
  ...(await imp('features/grammar/domain/syntaxGrounding.ts')),
  ...(await imp('features/grammar/domain/syntaxDisplay.ts')),
  ...(await imp('features/grammar/domain/sentenceCoreSet.ts')),
  ...(await imp('features/grammar/domain/mathRunPresentation.ts')),
}

let served: { text: string; body: unknown } | null = null
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.includes('/analyze')) return realFetch(input, init)
  const text = JSON.parse(String(init?.body ?? '{}')).text
  if (!served || text !== served.text) throw new Error(`unexpected Stanza request: ${JSON.stringify(text)}`)
  return new Response(JSON.stringify(served.body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}) as typeof fetch

/** Head word vs central nominal expression vs preposition (no gold needed): the head word is ONE
 * token inside the head phrase; the head phrase contains no token of the preposition; every
 * element reproduces the analysis text at its own offsets. */
function headStructureProblems(text: string, tokens: any[], p: any): string[] {
  const problems: string[] = []
  const hp = p.headPhrase ?? p.head
  for (const [name, e] of [['headPhrase', hp], ['headWord', p.headWord], ['preposition', p.preposition]] as const) {
    if (e && text.slice(e.start, e.end) !== e.text) problems.push(`${name}-not-source-span`)
  }
  if (p.headWord.tokenIds.length !== 1) problems.push('headWord-not-one-token')
  if (!hp.tokenIds.includes(p.headWord.tokenIds[0])) problems.push('headWord-outside-headPhrase')
  if (p.preposition && p.preposition.tokenIds.some((id: number) => hp.tokenIds.includes(id))) problems.push('preposition-inside-headPhrase')
  const caseIn = hp.tokenIds.map((id: number) => tokens.find((t: any) => t.id === id)).filter((t: any) => t && t.deprel === 'case' && t.head === p.headWord.headTokenId && t.start < p.headWord.start)
  if (caseIn.length) problems.push('case-marker-inside-headPhrase')
  return problems
}

const EMPTY = { subject: null, subjectHead: null, predicateCores: [] }
const MISMATCH_NOTICE = '基本の骨格と文の構造で一致しない要素があります。解析結果の一部が不確実です。'
const rows: unknown[] = []
let effectiveCoreDiffers = 0
for (const dir of runDirs) {
  for (const f of ['all.r0.jsonl', 'phase2a.r0.jsonl', 'phase2b.r0.jsonl']) {
    const p = path.join(dir, f)
    if (!existsSync(p)) continue
    for (const line of readFileSync(p, 'utf8').trim().split('\n')) {
      const r = JSON.parse(line)
      if (!r.stanza?.tokens || !r.input) { rows.push({ id: r.id, set: r.set, skipped: r.error ?? 'no recorded parse' }); continue }
      const text: string = r.input.analysisText
      const projection = r.input.projection
      served = { text, body: { tokens: r.stanza.tokens } }
      m.resetSyntaxAuthorityCache?.()
      m.resetSyntaxTrackCache?.()
      let meta: any, coreSet: any, tokens: any, csr: any
      if (hasSyntaxTrack) {
        const track = await m.analyzeSyntaxTrack({ sentence: text, projection })
        meta = track.syntaxAuthority; coreSet = track.coreSet; tokens = track.stanzaTokens; csr = track.syntax
      } else {
      const syntax = await m.analyzeSyntaxAuthority(text)
      // ---- mirror of resolveSyntax (analyzeSentenceWithSyntaxAuthority.ts) ----
      const csrOf = (tokens: unknown[]) => m.buildCanonicalSyntax(text, tokens, { projection, authorityVersion: m.SYNTAX_AUTHORITY_VERSION })
      if (syntax.status === 'no-main-predicate') {
        meta = { source: 'stanza', status: 'no-main-predicate', unavailableReason: syntax.reason, rejectedElements: [] }
        coreSet = EMPTY; tokens = syntax.tokens; csr = csrOf(syntax.tokens)
      } else if (syntax.status === 'unavailable') {
        meta = { source: 'stanza', status: syntax.reasonCode === 'service-unavailable' ? 'service-unavailable' : 'validation-failed', unavailableReason: syntax.reason, rejectedElements: [] }
        coreSet = EMPTY; tokens = syntax.tokens; csr = null
      } else {
        const built = csrOf(syntax.tokens)
        const projected = m.projectCanonicalSyntaxToCoreSet(built)
        const rejected = m.validateCoreSetGrounding({ text, tokens: syntax.tokens, projection }, projected)
        if (rejected.length > 0) { meta = { source: 'stanza', status: 'validation-failed', unavailableReason: 'grounding', rejectedElements: rejected }; coreSet = EMPTY; csr = null }
        else { meta = { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }; coreSet = projected; csr = built }
        tokens = syntax.tokens
      }
      }
      // ---- display, as in AnalysisResultPanel / adapters/phase2b.ts ----
      const recordedCore = r.pipeline?.effectiveCore ?? null
      const primary = m.projectPrimaryCore(coreSet)
      if (recordedCore && JSON.stringify(recordedCore) !== JSON.stringify(primary)) effectiveCoreDiffers++
      const core = recordedCore ?? primary
      // REBUILD_FORCE_UNCERTAIN=1 (probe): as if Qwen's complement verification had returned
      // 'uncertain' for every case -- shows what that LLM output could change in each variant's display.
      const verificationUncertain = process.env.REBUILD_FORCE_UNCERTAIN === '1' || r.pipeline?.verification?.status === 'uncertain'
      const coreUncertain = hasSyntaxTrack ? false : verificationUncertain
      const shown = m.buildDisplayedStructureTree(text, meta, tokens, projection, csr, coreSet)
      const view = m.buildSyntaxView({ syntaxAuthority: meta, syntax: csr, core, coreSet, coreUncertain, projection, sourceText: r.input.trimmed, treeNotices: shown.skeletonMismatches.length > 0 ? [MISMATCH_NOTICE] : [] })
      const treeNodes = view.state === 'structure' && shown.nodes.length > 0 ? m.restoreMathRunsInStructureTree(shown.nodes, projection, r.input.trimmed) : []
      rows.push({
        id: r.id, set: r.set, status: meta.status, syntaxPath: hasSyntaxTrack ? 'syntax-track' : 'mirror',
        recordedVerification: r.pipeline?.verification?.status ?? null,
        csr: csr ? csr.units.map((u: any) => ({
          kind: u.kind, traits: u.traits, reliability: u.reliability, uncertainties: u.uncertainties.map((x: any) => x.kind),
          topFivePattern: m.topPredicateOf(u)?.fivePattern ?? null,
          phrase: u.phrase ? { category: u.phrase.category, headPhrase: (u.phrase.headPhrase ?? u.phrase.head).text, headWord: u.phrase.headWord.text, preposition: u.phrase.preposition?.text ?? null, dependents: u.phrase.dependents.map((d: any) => [d.relation, d.element.text, d.connector?.text ?? null]) } : null,
          ...(u.phrase ? { headStructureProblems: headStructureProblems(text, csr.tokens, u.phrase) } : {}),
        })) : null,
        coreSet, view, tree: treeNodes, treeRejected: shown.rejected ?? [], skeletonMismatches: shown.skeletonMismatches,
        recorded: { syntaxView: r.display?.syntaxView ?? null, tree: r.display?.tree?.nodes ?? null },
      })
    }
  }
}
writeFileSync(out, JSON.stringify({ src: path.basename(path.resolve(src, '..')).replace(/^pgt-wt-/, '') + '/src', cases: rows.length, effectiveCoreDiffers, rows }, null, 1))
console.log(JSON.stringify({ cases: rows.length, effectiveCoreDiffers }))
