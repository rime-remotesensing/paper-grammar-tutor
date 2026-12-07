/**
 * Deterministic false-rejection probe for the Phase 1 grounding invariants: runs the CURRENT
 * Stanza core-set and Structure Tree builders (from --src) over the 96-sentence corpus and the
 * candidate set, and counts every element the invariants would reject. Since these builders
 * derive spans from parser tokens, any rejection here is either a builder defect or an
 * over-strict invariant -- both must be inspected before the invariants are enforced.
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES } from './cases.ts'
import { PHASE2A_CASES } from './cases-phase2a.ts'
import { PHASE2B_CASES } from './cases-phase2b.ts'

const src = process.argv[2]!
const out = process.argv[3]!
const imp = (rel: string) => import(pathToFileURL(path.join(src, rel)).href)
const { projectSentenceForGrammarAnalysis } = await imp('features/grammar/domain/grammarInputNormalization.ts')
const { fetchStanzaAnalysis } = await imp('features/grammar/domain/stanzaSyntaxClient.ts')
const { buildSentenceCoreSetFromStanzaTokens } = await imp('features/grammar/domain/stanzaSyntaxAuthority.ts')
const { buildStanzaHierarchicalTree } = await imp('features/grammar/domain/stanzaStructureTree.ts')
const { validateCoreSetGrounding, validateTreeGrounding } = await imp('features/grammar/domain/syntaxGrounding.ts')
// Phase 2B (--with-phase2b, requires a Phase 2B --src): additionally checks the CSR legacy
// projection core set, the displayed Structure Tree (phrase Tree or clause Tree, with the
// Basic Skeleton / Tree consistency check) and every CSR element position.
const withPhase2b = process.argv.includes('--with-phase2b')
const p2b = withPhase2b ? {
  ...(await imp('features/grammar/domain/syntax/buildCanonicalSyntax.ts')),
  ...(await imp('features/grammar/domain/syntax/legacyProjection.ts')),
  ...(await imp('features/grammar/domain/syntaxDisplay.ts')),
} : null

const items = [
  ...[...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => ({ id: c.id, set: 'corpus96', text: c.text })),
  ...SAFETY_EVAL_CASES.map((c) => ({ id: c.id, set: 'candidates', text: c.text })),
  // Phase 2A additions (included only with --with-phase2a, so Phase 1 probe counts stay comparable)
  ...(process.argv.includes('--with-phase2a') ? PHASE2A_CASES.map((c) => ({ id: c.id, set: 'phase2a', text: c.text })) : []),
  ...(withPhase2b ? PHASE2B_CASES.map((c) => ({ id: c.id, set: 'phase2b', text: c.text })) : []),
]
let csrCases = 0, csrCoreRejectedCases = 0, displayedTreeCases = 0, displayedTreeRejectedCases = 0, skeletonTreeMismatchCases = 0, csrElementPositionErrors = 0
const rows = []
let coreSets = 0, coreRejectedCases = 0, treeNodes = 0, treeRejectedCases = 0
for (const item of items) {
  const projection = projectSentenceForGrammarAnalysis(item.text.trim())
  const tokens = (await fetchStanzaAnalysis(projection.text)).tokens
  const { coreSet } = buildSentenceCoreSetFromStanzaTokens(projection.text, tokens)
  const tree = buildStanzaHierarchicalTree(projection.text, tokens)
  const ctx = { text: projection.text, tokens, projection }
  const coreRejected = coreSet.predicateCores.length > 0 ? validateCoreSetGrounding(ctx, coreSet) : []
  const treeRejected = validateTreeGrounding(ctx, tree)
  let n = 0; const count = (ns: any[]) => { for (const x of ns) { n++; count(x.children) } }; count(tree)
  if (coreSet.predicateCores.length > 0) coreSets++
  treeNodes += n
  if (coreRejected.length) coreRejectedCases++
  if (treeRejected.length) treeRejectedCases++
  let csrCoreRejected: unknown[] = [], displayedTreeRejected: unknown[] = [], skeletonMismatches: unknown[] = [], elementErrors: string[] = []
  if (p2b) {
    const csr = p2b.buildCanonicalSyntax(projection.text, tokens, { projection })
    csrCases++
    const csrCore = p2b.projectCanonicalSyntaxToCoreSet(csr)
    csrCoreRejected = csrCore.predicateCores.length > 0 ? validateCoreSetGrounding(ctx, csrCore) : []
    if (csrCoreRejected.length) csrCoreRejectedCases++
    // same status rule as analyzeSyntaxAuthority: no predicate core from the converter -> 'no-main-predicate'
    const meta = { source: 'stanza', status: coreSet.predicateCores.length === 0 ? 'no-main-predicate' : 'ok', unavailableReason: null, rejectedElements: [] }
    const shown = p2b.buildDisplayedStructureTree(projection.text, meta, tokens, projection, csr, csrCore)
    if (shown.nodes.length) displayedTreeCases++
    displayedTreeRejected = shown.rejected ?? []
    if (displayedTreeRejected.length) displayedTreeRejectedCases++
    skeletonMismatches = shown.skeletonMismatches ?? []
    if (skeletonMismatches.length) skeletonTreeMismatchCases++
    // every overt CSR element must reproduce the analysis text at its own offsets
    const els: Array<[string, any]> = []
    for (const u of csr.units) {
      if (u.phrase) { els.push(['phrase.headPhrase', u.phrase.headPhrase ?? u.phrase.head], ['phrase.headWord', u.phrase.headWord]); if (u.phrase.preposition) els.push(['phrase.preposition', u.phrase.preposition]); u.phrase.dependents.forEach((d: any) => els.push([`phrase.${d.relation}`, d.element])) }
      for (const c of u.clauses) for (const pr of c.predicates) {
        els.push(['verb', pr.verb])
        if (pr.subject && pr.subject.realization !== 'implied') els.push([`subject(${pr.subject.realization})`, pr.subject.element])
        for (const k of ['indirectObject', 'object', 'complement']) if ((pr as any)[k]) els.push([k, (pr as any)[k]])
      }
    }
    for (const [where, e] of els) if (e && projection.text.slice(e.start, e.end) !== e.text) elementErrors.push(`${where}:${e.text}@${e.start}`)
    csrElementPositionErrors += elementErrors.length
  }
  rows.push({ ...item, analysisText: projection.text, coreRejected, treeRejected, treeNodeCount: n, ...(p2b ? { csrCoreRejected, displayedTreeRejected, skeletonMismatches, elementErrors } : {}) })
}
const summary = { cases: items.length, coreSetsChecked: coreSets, coreRejectedCases, treeNodesChecked: treeNodes, treeRejectedCases, ...(p2b ? { csrCases, csrCoreRejectedCases, displayedTreeCases, displayedTreeRejectedCases, skeletonTreeMismatchCases, csrElementPositionErrors } : {}) }
const flagged = (r: any) => r.coreRejected.length || r.treeRejected.length || r.csrCoreRejected?.length || r.displayedTreeRejected?.length || r.skeletonMismatches?.length || r.elementErrors?.length
writeFileSync(out, JSON.stringify({ summary, rejectedRows: rows.filter(flagged) }, null, 2))
console.log(JSON.stringify(summary))
for (const r of rows.filter(flagged)) console.log(r.id, JSON.stringify([...r.coreRejected, ...r.treeRejected, ...((r as any).csrCoreRejected ?? []), ...((r as any).displayedTreeRejected ?? []), ...((r as any).skeletonMismatches ?? []), ...((r as any).elementErrors ?? [])]).slice(0, 600))
