/**
 * Phase 2B (head word / head phrase follow-up) — re-renders the phrase display of RECORDED runs
 * with a given source tree, WITHOUT a Stanza or LLM call.
 *
 * For every record shown as a phrase (`display.skeleton.state === 'phrase'`) the recorded Stanza
 * output is fed through the variant's own client / CSR builder / view / Tree builder (fetch stub,
 * as in rebuild-syntax-display.ts), and these fields are recomputed: `display.skeleton`,
 * `display.syntaxView`, `display.csr`, `display.tree`, `display.readingTargets` and the source
 * highlights (`display.highlights`, via adapters/surfaces.ts). Everything LLM-generated
 * (vocabulary, ReadingGuide, expressions, translation) is copied unchanged -- where the Tree
 * targets changed, the recorded ReadingGuide was produced for the OLD targets (listed in
 * RERENDER.md). Other records are copied unchanged.
 *
 * node --no-warnings benchmark/safety-eval/rerender-phrase-display.ts --src <src-dir> --in <run-dir> --out <run-dir>
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { recordSurfaces, SURFACE_MODULES } from './adapters/surfaces.ts'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (name: string) => arg(name) ?? (() => { throw new Error(`--${name} required`) })()
const srcRoot = need('src'), inDir = need('in'), outDir = need('out')
const m: Record<string, any> = {}
for (const rel of [
  'features/grammar/domain/analyzeSyntaxAuthority.ts',
  'features/grammar/domain/syntax/buildCanonicalSyntax.ts',
  'features/grammar/domain/syntax/legacyProjection.ts',
  'features/grammar/domain/syntax/syntaxView.ts',
  'features/grammar/domain/syntax/canonicalSyntax.ts',
  'features/grammar/domain/syntaxDisplay.ts',
  'features/grammar/domain/sentenceCoreSet.ts',
  'features/grammar/domain/mathRunPresentation.ts',
  'features/grammar/domain/treeReadingTargets.ts',
  ...SURFACE_MODULES,
]) Object.assign(m, await import(pathToFileURL(path.resolve(srcRoot, rel)).href))

let served: { text: string; body: unknown } | null = null
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const url = String(input instanceof Request ? input.url : input)
  if (!url.includes('/analyze')) return realFetch(input, init)
  const text = JSON.parse(String(init?.body ?? '{}')).text
  if (!served || text !== served.text) throw new Error(`unexpected Stanza request: ${JSON.stringify(text)}`)
  return new Response(JSON.stringify(served.body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}) as typeof fetch

const EMPTY = { subject: null, subjectHead: null, predicateCores: [] }
mkdirSync(outDir, { recursive: true })
let records = 0, rerendered = 0
const notes: string[] = []
for (const file of readdirSync(inDir).filter((f) => f.endsWith('.jsonl'))) {
  const out: string[] = []
  for (const line of readFileSync(path.join(inDir, file), 'utf8').trim().split('\n').filter(Boolean)) {
    const rec = JSON.parse(line)
    records++
    if (rec.display?.skeleton?.state !== 'phrase' || !rec.stanza?.tokens) { out.push(line); continue }
    const text: string = rec.input.analysisText, projection = rec.input.projection, trimmed: string = rec.input.trimmed
    served = { text, body: { tokens: rec.stanza.tokens } }
    m.resetSyntaxAuthorityCache?.()
    const syntax = await m.analyzeSyntaxAuthority(text)
    if (syntax.status !== 'no-main-predicate') throw new Error(`${rec.id}: phrase record now ${syntax.status}`)
    const meta = { source: 'stanza', status: 'no-main-predicate', unavailableReason: syntax.reason, rejectedElements: [] }
    const csr = m.buildCanonicalSyntax(text, syntax.tokens, { projection, authorityVersion: m.SYNTAX_AUTHORITY_VERSION })
    const core = m.projectPrimaryCore(EMPTY)
    const shown = m.buildDisplayedStructureTree(text, meta, syntax.tokens, projection, csr, EMPTY)
    const view = m.buildSyntaxView({ syntaxAuthority: meta, syntax: csr, core, coreSet: EMPTY, coreUncertain: false, projection, sourceText: trimmed, treeNotices: [] })
    const unit = csr.units[0]
    const skeleton = view.state === 'structure' && view.phrase
      ? { state: 'phrase', phrase: view.phrase, spans: { headPhrase: unit.phrase.headPhrase, headWord: unit.phrase.headWord, preposition: unit.phrase.preposition, dependents: unit.phrase.dependents.map((d: any) => d.element) } }
      : { state: view.state, message: m.STATE_NOTICE[view.state] }
    const showTree = view.state === 'structure' && shown.nodes.length > 0
    const treeNodes = showTree ? m.restoreMathRunsInStructureTree(shown.nodes, projection, trimmed) : []
    const targets = m.deriveTreeReadingTargets(treeNodes, text, projection, trimmed).map((t: any) => ({ targetId: t.targetId, role: t.role, displayText: t.displayText }))
    const { highlights } = recordSurfaces(m, { sourceText: trimmed, projection, readingGuideProjection: null, normalizedText: text, skeleton, treeNodes, vocabulary: [], readingGuide: null, phase2a: true })
    const targetsChanged = JSON.stringify(targets) !== JSON.stringify(rec.display.readingTargets ?? [])
    if (targetsChanged) notes.push(`${file} ${rec.id}: Tree targets changed (${JSON.stringify((rec.display.readingTargets ?? []).map((t: any) => t.displayText))} -> ${JSON.stringify(targets.map((t: any) => t.displayText))}); the recorded ReadingGuide was generated for the old targets`)
    rerendered++
    out.push(JSON.stringify({
      ...rec,
      display: {
        ...rec.display,
        skeleton,
        syntaxView: view,
        csr: { units: csr.units.map((u: any) => ({ kind: u.kind, traits: u.traits, reliability: u.reliability, uncertainties: u.uncertainties.map((x: any) => x.kind), topFivePattern: m.topPredicateOf(u)?.fivePattern ?? null, headWord: u.phrase?.headWord?.text ?? null })) },
        tree: { ...rec.display.tree, shown: showTree, nodes: treeNodes, rejected: shown.rejected, skeletonMismatches: shown.skeletonMismatches },
        readingTargets: targets,
        highlights,
      },
      rerendered: { by: 'rerender-phrase-display.ts', fields: ['display.skeleton', 'display.syntaxView', 'display.csr', 'display.tree', 'display.readingTargets', 'display.highlights'], readingGuideForOldTargets: targetsChanged },
    }))
  }
  writeFileSync(path.join(outDir, file), out.join('\n') + '\n')
}
for (const extra of ['started.txt', 'finished.txt', 'resources.csv']) if (existsSync(path.join(inDir, extra))) writeFileSync(path.join(outDir, extra), readFileSync(path.join(inDir, extra)))
writeFileSync(path.join(outDir, 'RERENDER.md'), [`Re-rendered from \`${path.basename(inDir)}/\` (phrase displays only; no Stanza/LLM call).`, '', `records: ${records}, re-rendered: ${rerendered}`, '', ...notes.map((n) => `- ${n}`), ''].join('\n'))
console.log(`records ${records}, re-rendered ${rerendered}`)
for (const n of notes) console.log(`  ${n}`)
