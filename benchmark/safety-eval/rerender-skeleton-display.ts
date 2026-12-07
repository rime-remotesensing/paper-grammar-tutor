/**
 * Phase 2A (browser-verification follow-up) — re-renders the Basic Skeleton subject head and V of
 * RECORDED runs with a given source tree's display functions, WITHOUT re-running Stanza or Qwen.
 *
 * The head / V display is a pure function of the recorded core spans (`skeleton.spans`), the
 * recorded projection and the source sentence, so a change confined to that display can be
 * verified on every recorded case without LLM re-inference. Everything else in each record is
 * copied unchanged; each rewritten record gets `rerendered` naming the fields recomputed.
 *
 * node --no-warnings benchmark/safety-eval/rerender-skeleton-display.ts --src <src-dir> --in <run-dir> --out <run-dir>
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (name: string) => arg(name) ?? (() => { throw new Error(`--${name} required`) })()
const srcRoot = need('src'), inDir = need('in'), outDir = need('out')
const bsp = await import(pathToFileURL(path.resolve(srcRoot, 'features/grammar/domain/basicSkeletonPresentation.ts')).href)

mkdirSync(outDir, { recursive: true })
let records = 0, changed = 0
const changes: string[] = []
for (const file of readdirSync(inDir).filter((f) => f.endsWith('.jsonl'))) {
  const lines = readFileSync(path.join(inDir, file), 'utf8').trim().split('\n').filter(Boolean)
  const out = lines.map((line) => {
    const rec = JSON.parse(line)
    records++
    const sk = rec.display?.skeleton
    if (!sk || sk.state !== 'skeleton' || !rec.input?.projection) return line
    const spans = sk.spans ?? {}
    const core = { subject: spans.subject ?? null, subjectHead: spans.subjectHead ?? null, verb: spans.verb ?? null }
    const subjectHead = bsp.getSubjectHeadDisplayText(core, sk.subject ?? undefined, rec.input.projection, rec.input.trimmed)
    const verb = bsp.getVerbDisplayText(core, rec.input.projection, rec.input.trimmed) ?? null
    if (subjectHead !== (sk.subjectHead ?? null) || verb !== (sk.verb ?? null)) {
      changed++
      changes.push(`${file} ${rec.id}: head ${JSON.stringify(sk.subjectHead ?? null)} -> ${JSON.stringify(subjectHead)}; V ${JSON.stringify(sk.verb ?? null)} -> ${JSON.stringify(verb)}`)
    }
    return JSON.stringify({ ...rec, display: { ...rec.display, skeleton: { ...sk, subjectHead, verb } }, rerendered: { by: 'rerender-skeleton-display.ts', fields: ['display.skeleton.subjectHead', 'display.skeleton.verb'] } })
  })
  writeFileSync(path.join(outDir, file), out.join('\n') + '\n')
}
for (const extra of ['started.txt', 'finished.txt']) if (existsSync(path.join(inDir, extra))) writeFileSync(path.join(outDir, extra), readFileSync(path.join(inDir, extra)))
writeFileSync(path.join(outDir, 'RERENDER.md'), [`Re-rendered from \`${path.basename(inDir)}/\` (subject head and V only; no Stanza/LLM call).`, '', `records: ${records}, changed: ${changed}`, '', ...changes.map((c) => `- ${c}`), ''].join('\n'))
console.log(`records ${records}, changed ${changed}`)
for (const c of changes) console.log(`  ${c}`)
