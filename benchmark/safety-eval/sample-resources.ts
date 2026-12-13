/**
 * Samples container CPU/RAM (docker stats) and GPU memory/utilization (nvidia-smi) every
 * --interval seconds into a CSV until the --stop file exists. GPU numbers are whole-GPU
 * totals: the GPU is shared by Ollama (Qwen), PaddleOCR, and anything else on the host, so a
 * per-service VRAM figure is NOT available from this sampler.
 * --match: the containers sampled, by a part of their name (default paper-grammar-tutor).
 */
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const out = arg('out')!
const stop = arg('stop')!
const intervalMs = Number(arg('interval') ?? '3') * 1000
const match = arg('match') ?? 'paper-grammar-tutor'
writeFileSync(out, 'timestamp,source,name,cpu_percent,mem_usage,gpu_mem_used_mib,gpu_util_percent\n')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
while (!existsSync(stop)) {
  const ts = new Date().toISOString()
  const ds = spawnSync('docker', ['stats', '--no-stream', '--format', '{{.Name}},{{.CPUPerc}},{{.MemUsage}}'], { encoding: 'utf8' })
  for (const line of (ds.stdout ?? '').split('\n').filter((l) => l.includes(match))) {
    const [name, cpu, mem] = line.split(',')
    appendFileSync(out, `${ts},docker,${name},${cpu?.replace('%', '')},"${mem}",,\n`)
  }
  const ns = spawnSync('nvidia-smi', ['--query-gpu=memory.used,utilization.gpu', '--format=csv,noheader,nounits'], { encoding: 'utf8' })
  const [mem, util] = (ns.stdout ?? '').trim().split(',').map((s) => s.trim())
  appendFileSync(out, `${ts},gpu,total,,,${mem},${util}\n`)
  await sleep(intervalMs)
}
