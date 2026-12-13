/**
 * Where the browser checks of coordination-eval write: the throw-away Chrome profile, the JSON record
 * and the screenshots. Nothing is written to the OS temporary folder (on Windows that is on the system
 * drive): everything goes under one scratch root, by default `benchmark/results/` of this checkout
 * (outside Git, on the drive the repository is on). Set PGT_BENCHMARK_TMP to use another folder;
 * every path can also be given on the command line (--profile / --out / --shots).
 */
import { rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BENCHMARK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export const arg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

/** The scratch root: PGT_BENCHMARK_TMP, else benchmark/results of this checkout. */
export function scratchRoot(): string {
  const configured = process.env.PGT_BENCHMARK_TMP
  return path.resolve(configured && configured.trim() !== '' ? configured : path.join(BENCHMARK_DIR, 'results'))
}

/** `--<option>` when given, else `<scratch root>/<...fallback>`. */
export function outputPath(option: string, ...fallback: string[]): string {
  const given = arg(option)
  return path.resolve(given ?? path.join(scratchRoot(), ...fallback))
}

/** A fresh Chrome profile folder (`--profile`, else under the scratch root); removed again by `dispose`. */
export function chromeProfile(name: string): { dir: string; dispose: () => void } {
  const dir = outputPath('profile', 'chrome-profiles', name)
  const remove = () => rmSync(dir, { recursive: true, force: true })
  remove()
  return { dir, dispose: () => { try { remove() } catch { /* Chrome may still hold a file briefly; the folder is outside Git */ } } }
}

/** Chrome: `--chrome`, else PGT_CHROME, else the usual install location of the platform. */
export function chromeExecutable(): string {
  const given = arg('chrome') ?? process.env.PGT_CHROME
  if (given) return given
  if (process.platform === 'win32') return 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return 'google-chrome'
}
