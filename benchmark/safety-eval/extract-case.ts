/**
 * Prints the full intermediate chain of one case from a run file, for every repeat found:
 * input -> normalization -> Stanza root / ClauseFrames / core set -> syntax status ->
 * Qwen initial core + any forced-core output -> effective core -> displayed skeleton -> Tree.
 * node --no-warnings benchmark/safety-eval/extract-case.ts <runDir> <id> [out.json]
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [runDir, id, out] = process.argv.slice(2) as [string, string, string | undefined]
const files = readdirSync(runDir).filter((f) => f.endsWith('.jsonl'))
const recs = files.flatMap((f) => readFileSync(path.join(runDir, f), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((r) => r.id === id)
const flat = (ns: any[]): any[] => ns.flatMap((n) => [n, ...flat(n.children ?? [])])
const chains = recs.map((r) => {
  const tokens = r.stanza?.tokens ?? []
  const root = tokens.find((t: any) => t.head === 0)
  const call = (prefix: string) => r.llm?.calls?.find((c: any) => c.label.startsWith(prefix))
  const parse = (s: string | undefined) => { try { return s ? JSON.parse(s) : null } catch { return s } }
  return {
    repeat: r.repeat, variant: r.variant,
    input: { source: r.input?.trimmed, analysisText: r.input?.analysisText },
    stanza: {
      root: root ? `${root.text}/${root.upos}/${root.deprel}${root.feats ? ` (${root.feats})` : ''}` : null,
      deps: tokens.map((t: any) => `${t.text}/${t.upos}/${t.deprel}>${t.head}`).join(' '),
      clauseFrames: r.stanza?.internals?.clauses?.map((c: any) => ({ head: tokens.find((t: any) => t.id === c.headTokenId)?.text, relation: c.relation, predicates: c.predicateHeadIds.length })),
      coreSetPredicateCount: r.stanza?.internals?.coreSet?.predicateCores?.length ?? null,
    },
    syntaxAuthority: r.pipeline?.syntaxAuthority ?? null,
    coreRepair: r.pipeline?.coreRepair ?? null,
    qwenInitialCore: parse(call('grammar-analysis.initial')?.rawText)?.sentenceCoreSet ?? null,
    forcedCoreRaw: parse(call('forced-core')?.rawText) ?? null,
    effectiveCoreSet: r.pipeline?.effectiveCoreSet ?? null,
    displayedSkeleton: r.display?.skeleton ? { ...r.display.skeleton, spans: undefined } : null,
    structureTree: r.display?.tree?.shown ? flat(r.display.tree.nodes).filter((n: any) => n.text).map((n: any) => `${n.role}: ${n.text}`) : '(not shown)',
    llmCalls: r.llm?.calls?.map((c: any) => `${c.label} ${Math.round(c.ms)}ms`),
    referenceTranslation: r.display?.referenceTranslation ?? null,
  }
})
const result = { runDir, id, repeats: chains.length, chains }
if (out) writeFileSync(out, JSON.stringify(result, null, 2))
console.log(JSON.stringify(result, null, 1).slice(0, 6000))
