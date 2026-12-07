/**
 * Phase 3 final check — Reading Guide coverage: for every Tree target of every case, why a note is
 * (not) shown, plus a heuristic usefulness check of the shown notes. Runs ONLY the Reading Guide
 * (no vocabulary call) with the variant's own target derivation, prompt, validation and grounding.
 *
 * Per target: shown | notInPrompt (left out by the prompt size budget) | promptTruncated (Ollama
 * cut the prompt: prompt_eval_count = num_ctx/2 with a longer prompt) | outputLimit (done_reason
 * "length") | invalidJson (no valid result even after the repair) | dropped (the model wrote a
 * note, grounding removed it: duplicate conflict / Chinese / no Japanese / empty / unknown id) |
 * notGenerated (the model wrote no note for it).
 * Usefulness of a shown note (heuristic, recorded per note): labelOnly (only names a grammar role,
 * no relation), chineseWord, repeatedText (the same note text for another target), tooShort.
 *
 * Context: --num-ctx N sends options.num_ctx (request-level; Ollama reloads the model with that
 * context) and, for the Phase 3 variant, sizes the prompt budget for it. Resources after a warm-up
 * request: `ollama ps` size / size_vram (offload = size_vram < size), nvidia-smi memory, docker
 * stats memory of the Ollama container.
 *
 * node --no-warnings benchmark/safety-eval/rg-coverage.ts --variant phase2c|phase3 --src <src>
 *   --set quality|--ids a,b [--num-ctx 4096] --out <file.jsonl>
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { ALL_CASES } from './learning-run-cases.ts'
import { PHASE3_QUALITY_IDS } from './cases-phase3.ts'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const need = (n: string) => arg(n) ?? (() => { throw new Error(`--${n} required`) })()
const variant = need('variant'), src = need('src'), out = need('out')
const numCtx = arg('num-ctx') ? Number(arg('num-ctx')) : undefined
const ids = arg('set') === 'quality' ? PHASE3_QUALITY_IDS : need('ids').split(',')
const model = 'qwen2.5:7b-instruct'
const OLLAMA = 'http://127.0.0.1:11434'

const m: Record<string, any> = {}
for (const rel of [
  'features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/equationRepresentationSelection.ts',
  'features/grammar/domain/syntaxTrack.ts', 'features/grammar/domain/syntaxDisplay.ts', 'features/grammar/domain/syntax/syntaxView.ts',
  'features/grammar/domain/mathRunPresentation.ts', 'features/grammar/domain/treeReadingTargets.ts', 'features/grammar/domain/analysisSession.ts',
  'features/grammar/domain/ReadingGuideAnalyzer.ts', 'features/grammar/domain/readingTargetSyntax.ts', 'utils/jsonExtract.ts',
]) { try { Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href)) } catch { /* not in this variant */ } }

type Call = { promptTokens: number; outputTokens: number; doneReason: string; promptChars: number; evalMs: number; promptEvalMs: number; wallMs: number; raw: string; userPrompt: string }
let calls: Call[] = []
/** provider: direct /api/chat so done_reason and num_ctx are visible */
const provider = {
  listModels: async () => [], healthCheck: async () => ({ ok: true, message: 'ok' }),
  async generateStructured(req: any) {
    const t = performance.now()
    const r = await fetch(`${OLLAMA}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
      model, stream: false, format: req.jsonSchema, keep_alive: '30m',
      options: { temperature: req.temperature, ...(numCtx ? { num_ctx: numCtx } : {}) },
      messages: [{ role: 'system', content: req.systemPrompt }, { role: 'user', content: req.userPrompt }],
    }) })
    const j: any = await r.json()
    const raw = j.message?.content ?? ''
    calls.push({ promptTokens: j.prompt_eval_count ?? -1, outputTokens: j.eval_count ?? -1, doneReason: j.done_reason ?? '?', promptChars: req.systemPrompt.length + req.userPrompt.length, evalMs: (j.eval_duration ?? 0) / 1e6, promptEvalMs: (j.prompt_eval_duration ?? 0) / 1e6, wallMs: performance.now() - t, raw, userPrompt: req.userPrompt })
    return { rawText: raw, elapsedMs: performance.now() - t }
  },
}

const LABEL = /(主語|述語|目的語|補語|動詞|名詞句|前置詞句|形容詞|副詞|修飾語|分詞|節)/
const RELATION = /(修飾|かか|係|付|加え|結び|つな|関係|意味|示|対|理由|条件|手段|原因|目的|場所|範囲|並列|説明|補足|内容|状況|方法|結果|比較|追加|ため|よって|として.{2,}|から読|の後)/
const CHINESE = /[们这说为对时过还进动产经现发问种样关从头见长门间东车边亲语读应该]|短語|語法上|整体|被動|植被|[A-Za-z]\s*和\s*[A-Za-z]/
function usefulness(note: string, all: string[]) {
  const ja = note.replace(/「[^」]*」|'[^']*'|"[^"]*"|[A-Za-z0-9\-.,;:()\[\]=<>+_/]+/g, '').replace(/\s+/g, '')
  const flags: string[] = []
  if (ja.length <= 24 && LABEL.test(ja) && !RELATION.test(ja)) flags.push('labelOnly')
  if (CHINESE.test(note)) flags.push('chineseWord')
  if (all.filter((x) => x === note).length > 1) flags.push('repeatedText')
  if (ja.length < 8) flags.push('tooShort')
  return flags
}

function resources() {
  const ps = spawnSync('curl', ['-s', `${OLLAMA}/api/ps`], { encoding: 'utf8' })
  let size = null, sizeVram = null, ctx = null
  try { const j = JSON.parse(ps.stdout); const e = j.models?.[0]; size = e?.size ?? null; sizeVram = e?.size_vram ?? null; ctx = e?.context_length ?? null } catch { /* */ }
  const gpu = spawnSync('nvidia-smi', ['--query-gpu=memory.used,memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8' }).stdout.trim()
  const mem = spawnSync('docker', ['stats', '--no-stream', '--format', '{{.MemUsage}}', 'paper-grammar-tutor-ollama-1'], { encoding: 'utf8' }).stdout.trim()
  return { ollamaSizeMiB: size && Math.round(size / 2 ** 20), ollamaVramMiB: sizeVram && Math.round(sizeVram / 2 ** 20), cpuOffload: size !== null && sizeVram !== null ? size > sizeVram : null, contextLength: ctx, gpuMemUsedTotalMiB: gpu, ollamaContainerMem: mem }
}
const truncLogCount = () => (spawnSync('docker', ['logs', '--since', '24h', 'paper-grammar-tutor-ollama-1'], { encoding: 'utf8' }).stderr + spawnSync('docker', ['logs', '--since', '24h', 'paper-grammar-tutor-ollama-1'], { encoding: 'utf8' }).stdout).split('truncating input prompt').length - 1

mkdirSync(path.dirname(out), { recursive: true })
// warm-up at this context (a context change reloads the model) and resources
const tWarm = performance.now()
await provider.generateStructured({ systemPrompt: 'Reply with JSON.', userPrompt: '{"ok": true}', jsonSchema: { type: 'object' }, temperature: 0.1 })
const warmMs = Math.round(performance.now() - tWarm)
const res = resources()
const truncBefore = truncLogCount()
appendFileSync(out, JSON.stringify({ kind: 'meta', variant, numCtx: numCtx ?? 'default', warmupMs: warmMs, resources: res }) + '\n')
console.log('resources', JSON.stringify(res), 'warmup ms', warmMs)

const EMPTY = { subject: null, subjectHead: null, predicateCores: [] }
for (const id of ids) {
  const c = ALL_CASES.find((x) => x.id === id)!
  const source = m.trimSentenceForAnalysis(c.text)
  const p = await m.selectGrammarAnalysisProjections(source)
  const v = await m.analyzeSyntaxTrack({ sentence: p.projection.text, projection: p.projection })
  const shown = m.buildDisplayedStructureTree(v.analysisText, v.syntaxAuthority, v.stanzaTokens, p.projection, v.syntax, v.coreSet)
  const view = m.buildSyntaxView({ syntaxAuthority: v.syntaxAuthority, syntax: v.syntax, core: v.core, coreSet: v.coreSet, coreUncertain: false, projection: p.projection, sourceText: source, treeNotices: [] })
  const tree = view.state === 'structure' ? m.restoreMathRunsInStructureTree(shown.nodes, p.projection, source) : []
  let targets: any[], params: any
  if (variant === 'phase3') {
    let state: any = m.reduceAnalysisSession(null, { type: 'start', requestId: 1, sourceText: source, at: 0 })
    state = m.reduceAnalysisSession(state, { type: 'projected', requestId: 1, projection: p.projection, llmProjection: p.llmProjection })
    state = m.reduceAnalysisSession(state, { type: 'syntaxSettled', requestId: 1, at: 1, outcome: { ok: true, value: v } })
    const req = m.deriveReadingGuideRequest({ session: state, tree, sourceText: source })
    targets = req.params.targets
    params = { sentence: req.params.originalText, targets, parsedWords: req.params.parsedWords, ...(numCtx ? { contextTokens: numCtx } : {}) }
  } else {
    targets = m.deriveTreeReadingTargets(tree, v.analysisText, p.projection, source)
    params = { sentence: p.readingGuideProjection.text, targets }
  }
  calls = []
  const outcome = await m.analyzeReadingGuide({ provider, model, temperature: 0.1, ...params })
  const last = calls[calls.length - 1]
  const anyTrunc = calls.some((k) => numCtx !== undefined ? k.promptTokens <= Math.floor((numCtx ?? 4096) / 2) + 5 && k.promptChars / 3.9 > (numCtx ?? 4096) : k.promptTokens <= 2055 && k.promptChars / 3.9 > 4096)
  const parsed = last ? m.tryParseJson(last.raw) : { error: 'no call' }
  // readingSteps is an array of {targetId, guidance} (Phase 2C / 3) or an object keyed by targetId (Phase 3 final)
  const rs = 'value' in parsed ? (parsed.value as any)?.readingSteps : null
  const rawSteps: any[] = Array.isArray(rs) ? rs : rs && typeof rs === 'object' ? Object.entries(rs).map(([targetId, guidance]) => ({ targetId, guidance })) : []
  const shownSteps = outcome.success ? outcome.readingGuide.readingSteps : []
  const notes = shownSteps.map((s: any) => s.guidance)
  const perTarget = targets.map((t: any) => {
    const shownNote = shownSteps.find((s: any) => s.targetId === t.targetId)
    let status: string
    if (shownNote) status = 'shown'
    else if (last && !new RegExp(`"targetId":\\s*"${t.targetId}"`).test(last.userPrompt)) status = 'notInPrompt'
    else if (anyTrunc) status = 'promptTruncated'
    else if (calls.some((k) => k.doneReason === 'length')) status = 'outputLimit'
    else if (!outcome.success) status = 'invalidJson'
    else if (rawSteps.some((s) => s?.targetId === t.targetId)) status = 'dropped'
    else status = 'notGenerated'
    let dropReason: string | null = null
    if (status === 'dropped') {
      const raws = rawSteps.filter((x) => x?.targetId === t.targetId).map((x) => String(x.guidance ?? '').trim())
      const valid = raws.filter((g) => g && !CHINESE.test(g) && /[぀-ヿ一-鿿]/.test(g))
      dropReason = raws.every((g) => !g) ? 'empty' : valid.length === 0 ? (raws.some((g) => /[぀-ヿ一-鿿]/.test(g)) ? 'chineseOrSimplified' : 'noJapanese') : new Set(valid).size > 1 ? 'conflictingRepeats' : 'other'
    }
    return { targetId: t.targetId, text: t.displayText, role: t.role, unitKind: t.unitKind ?? null, status, dropReason, flags: shownNote ? usefulness(shownNote.guidance, notes) : [], note: shownNote?.guidance ?? null }
  })
  const rec = {
    kind: 'case', variant, numCtx: numCtx ?? 'default', id, targets: perTarget,
    calls: calls.map(({ raw: _r, userPrompt: _u, ...k }) => k), outcomeSuccess: outcome.success,
    expressions: outcome.success ? outcome.readingGuide.expressions.length : 0,
  }
  appendFileSync(out, JSON.stringify(rec) + '\n')
  const count = (s: string) => perTarget.filter((x: any) => x.status === s).length
  console.log(`${variant} ctx=${numCtx ?? 'default'} ${id} targets=${perTarget.length} shown=${count('shown')} gen-miss=${count('notGenerated')} dropped=${count('dropped')} budget=${count('notInPrompt')} trunc=${count('promptTruncated')} tok=${last?.promptTokens}/${last?.outputTokens} ${last?.doneReason}`)
}
appendFileSync(out, JSON.stringify({ kind: 'end', truncationLogLinesDuringRun: truncLogCount() - truncBefore, resourcesAfter: resources() }) + '\n')
