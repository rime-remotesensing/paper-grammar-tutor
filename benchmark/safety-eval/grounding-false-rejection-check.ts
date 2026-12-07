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

const src = process.argv[2]!
const out = process.argv[3]!
const imp = (rel: string) => import(pathToFileURL(path.join(src, rel)).href)
const { projectSentenceForGrammarAnalysis } = await imp('features/grammar/domain/grammarInputNormalization.ts')
const { fetchStanzaAnalysis } = await imp('features/grammar/domain/stanzaSyntaxClient.ts')
const { buildSentenceCoreSetFromStanzaTokens } = await imp('features/grammar/domain/stanzaSyntaxAuthority.ts')
const { buildStanzaHierarchicalTree } = await imp('features/grammar/domain/stanzaStructureTree.ts')
const { validateCoreSetGrounding, validateTreeGrounding } = await imp('features/grammar/domain/syntaxGrounding.ts')

const items = [
  ...[...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => ({ id: c.id, set: 'corpus96', text: c.text })),
  ...SAFETY_EVAL_CASES.map((c) => ({ id: c.id, set: 'candidates', text: c.text })),
  // Phase 2A additions (included only with --with-phase2a, so Phase 1 probe counts stay comparable)
  ...(process.argv.includes('--with-phase2a') ? PHASE2A_CASES.map((c) => ({ id: c.id, set: 'phase2a', text: c.text })) : []),
]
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
  rows.push({ ...item, analysisText: projection.text, coreRejected, treeRejected, treeNodeCount: n })
}
const summary = { cases: items.length, coreSetsChecked: coreSets, coreRejectedCases, treeNodesChecked: treeNodes, treeRejectedCases }
writeFileSync(out, JSON.stringify({ summary, rejectedRows: rows.filter((r) => r.coreRejected.length || r.treeRejected.length) }, null, 2))
console.log(JSON.stringify(summary))
for (const r of rows.filter((r) => r.coreRejected.length || r.treeRejected.length)) console.log(r.id, JSON.stringify([...r.coreRejected, ...r.treeRejected]).slice(0, 600))
