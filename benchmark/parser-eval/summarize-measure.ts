/**
 * Phase 4 — summarises measure.sh output: cold start, warm latency (client HTTP, all distinct inputs
 * x2) for normal (< 50 tokens) and long (>= 50 tokens) inputs, back-to-back burst, CPU % / memory
 * from docker stats, GPU memory before / after load, and the model files each condition loads.
 *
 * node --no-warnings benchmark/parser-eval/summarize-measure.ts --dir <measure dir> --data <data dir> --out <summary.json>
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const dir = arg('dir')!, data = arg('data')
const q = (xs: number[], p: number) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); return Math.round(s[Math.min(s.length - 1, Math.ceil(s.length * p) - 1)]!) }
const mib = (s: string) => { const m = /([\d.]+)\s*([KMG]i?B)/.exec(s); if (!m) return null; const v = Number(m[1]); return Math.round(m[2]!.startsWith('G') ? v * 1024 : m[2]!.startsWith('K') ? v / 1024 : v) }
const FILES: Record<string, string[]> = {
  A: ['tokenize/combined_nocharlm.pt', 'pos/combined_charlm.pt', 'lemma/combined_nocharlm.pt', 'depparse/combined_charlm.pt', 'pretrain/conll17.pt', 'forward_charlm/1billion.pt', 'backward_charlm/1billion.pt'],
  B: ['tokenize/combined_charlm.pt', 'pos/combined_electra-large.pt', 'lemma/combined_charlm.pt', 'depparse/combined_electra-large.pt', 'pretrain/conll17.pt', 'forward_charlm/1billion.pt', 'backward_charlm/1billion.pt'],
}
FILES.C = [...FILES.A!, 'constituency/ptb3-revised_charlm.pt']
FILES.D = [...FILES.B!, 'constituency/ptb3-revised_electra-large.pt']
FILES.Bt = ['tokenize/combined_nocharlm.pt', 'pos/combined_electra-large.pt', 'lemma/combined_nocharlm.pt', 'depparse/combined_electra-large.pt', 'pretrain/conll17.pt', 'forward_charlm/1billion.pt', 'backward_charlm/1billion.pt']
// the HF cache blobs are owned by the container user (not stat-able from the host): size passed in (du -sb)
function hfSize(): number { return Number(arg('hf-bytes') ?? 0) }
const out: any = {}
for (const f of readdirSync(dir).filter((x) => x.endsWith('.meta.json'))) {
  const key = f.replace('.meta.json', '')
  const [cfg, dev] = key.split('-') as [string, string]
  const meta = JSON.parse(readFileSync(path.join(dir, f), 'utf8'))
  const rows = readFileSync(path.join(dir, `${key}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.kind === 'case')
  const normal: number[] = [], long: number[] = [], parse: number[] = []
  for (const r of rows) { const n = r.response.tokens?.length ?? 0; (n >= 50 ? long : normal).push(...r.latencyMs); parse.push(r.response.parseMs) }
  const stats = existsSync(path.join(dir, `${key}.stats.csv`)) ? readFileSync(path.join(dir, `${key}.stats.csv`), 'utf8').trim().split('\n').map((l) => l.split(',')) : []
  const cpu = stats.map((s) => parseFloat(s[1]!)).filter((x) => !Number.isNaN(x))
  const mem = stats.map((s) => mib(s[2]!.split('/')[0]!)).filter((x): x is number => x !== null)
  const burst = JSON.parse(readFileSync(path.join(dir, `${key}.burst.json`), 'utf8'))
  const disk = data ? FILES[cfg]!.reduce((s, p) => s + statSync(path.join(data, 'stanza_resources', 'en', p)).size, 0) + (/electra/.test(JSON.stringify(meta.health.processors)) ? hfSize() : 0) : null
  out[key] = {
    cfg, dev, coldStartToReadyMs: meta.containerStartToReadyMs, importMs: meta.health.importMs, pipelineInitMs: meta.health.initMs,
    rssMiB: { beforeLoad: meta.health.memBefore.VmRSS, afterLoad: meta.health.memAfterLoad.VmRSS, peak: meta.health.memNow.VmHWM, dockerMax: mem.length ? Math.max(...mem) : null },
    cuda: dev === 'cuda' ? { allocatedMiB: meta.health.memNow.cudaAllocatedMiB, reservedMiB: meta.health.memNow.cudaReservedMiB, maxAllocatedMiB: meta.health.memNow.cudaMaxAllocatedMiB, gpuUsedMiB: meta.gpuUsedMiB } : null,
    cpuPct: { mean: cpu.length ? Math.round(cpu.reduce((a, b) => a + b, 0) / cpu.length) : null, max: cpu.length ? Math.round(Math.max(...cpu)) : null },
    latencyMs: { normal: { n: normal.length, median: q(normal, 0.5), p95: q(normal, 0.95) }, long: { n: long.length, median: q(long, 0.5), p95: q(long, 0.95) } },
    serverParseMsMedian: q(parse, 0.5), burst, diskMiB: disk !== null ? Math.round(disk / 2 ** 20) : null,
  }
}
writeFileSync(arg('out')!, JSON.stringify(out, null, 1))
for (const [k, v] of Object.entries<any>(out)) console.log(k.padEnd(8), `cold ${v.coldStartToReadyMs}ms init ${v.pipelineInitMs}ms rss ${v.rssMiB.afterLoad}/${v.rssMiB.peak}MiB cpu ${v.cpuPct.mean}/${v.cpuPct.max}% normal ${v.latencyMs.normal.median}/${v.latencyMs.normal.p95} long ${v.latencyMs.long.median}/${v.latencyMs.long.p95} burst ${v.burst.totalMs}ms disk ${v.diskMiB}MiB`, v.cuda ? JSON.stringify(v.cuda) : '')
