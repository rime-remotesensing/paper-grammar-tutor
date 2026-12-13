/**
 * Where the browser evaluation scripts write, and how they clean up -- shared by every script that
 * drives Chrome (phase6-eval, phase7-eval, cpu-mode-eval, coordination-eval).
 *
 * Locations. Nothing is written to the OS temporary folder (on Windows that is on the system drive).
 * Every default goes under one scratch root:
 *   PGT_BENCHMARK_TMP (environment), else `benchmark/results/` of this checkout (outside Git, on the
 *   drive the repository is on);
 * and each path can be given on the command line instead (--out, --shots, --profile, ...).
 *
 * Chrome. --chrome, else PGT_CHROME, else the platform's usual install location.
 *
 * Clean-up. `startChrome` creates a fresh throw-away profile (marked with MARKER so that only a folder
 * these scripts created is ever deleted -- a --profile pointing at a real profile is refused, never
 * removed) and registers its clean-up: Chrome and its child processes are stopped and the profile is
 * removed when the script ends normally (`close`), throws, rejects, exits, or is interrupted (SIGINT /
 * SIGTERM / SIGHUP). `onCleanup` registers further clean-up of the same kind (e.g. restarting a service
 * a script stopped).
 */
import { spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { launchChrome } from './cdp.ts'

const BENCHMARK_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const MARKER = '.pgt-scratch-profile'
const PROFILES = 'chrome-profiles'

/** `--<name> <value>` of the command line. */
export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

/** A required `--<name> <value>`. */
export function need(name: string): string {
  const v = arg(name)
  if (v === undefined) throw new Error(`--${name} required`)
  return v
}

/** The scratch root: PGT_BENCHMARK_TMP, else benchmark/results of this checkout. */
export function scratchRoot(): string {
  const configured = process.env.PGT_BENCHMARK_TMP
  return path.resolve(configured && configured.trim() !== '' ? configured : path.join(BENCHMARK_DIR, 'results'))
}

/** `--<option>` when given, else `<scratch root>/<...fallback>`; the parent folder is created. A
 * fallback ending in a file name is a file, otherwise give `{ dir: true }` to create the folder itself. */
export function outputPath(option: string, fallback: string[], opts: { dir?: boolean } = {}): string {
  const p = path.resolve(arg(option) ?? path.join(scratchRoot(), ...fallback))
  mkdirSync(opts.dir ? p : path.dirname(p), { recursive: true })
  return p
}

/** Chrome: --chrome, else PGT_CHROME, else the usual install location of the platform. */
export function chromeExecutable(): string {
  const given = arg('chrome') ?? process.env.PGT_CHROME
  if (given) return given
  if (process.platform === 'win32') return 'C:/Program Files/Google/Chrome/Application/chrome.exe'
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  return 'google-chrome'
}

// ---------------------------------------------------------------------------------------- clean-up

const tasks = new Set<() => void>()
let installed = false

function runCleanup() {
  for (const task of [...tasks]) {
    tasks.delete(task)
    try { task() } catch { /* best effort: the remaining tasks still run */ }
  }
}

/** Registers a synchronous clean-up step, run once: on `process.exit` / normal end of the process, an
 * uncaught error or rejection, and SIGINT / SIGTERM / SIGHUP. Returns a function that runs it now and
 * unregisters it. */
export function onCleanup(task: () => void): () => void {
  if (!installed) {
    installed = true
    process.once('exit', runCleanup)
    for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]] as const) {
      process.once(signal, () => { runCleanup(); process.exit(code) })
    }
  }
  tasks.add(task)
  return () => { if (tasks.delete(task)) task() }
}

/** Stops a process and its children (Chrome starts renderer / GPU processes of its own). */
function stopProcessTree(child: ChildProcess) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else {
    try { process.kill(-child.pid, 'SIGKILL') } catch { child.kill('SIGKILL') } // its process group (spawned detached)
  }
}

const pause = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Removes a profile these scripts created. Windows keeps the folder locked for a moment after Chrome
 * stopped, so this retries for up to 10 s; the marker goes last, so a profile that could not be removed
 * is still recognised (and replaced) by the next run. */
function removeProfile(dir: string) {
  if (!existsSync(path.join(dir, MARKER))) return
  for (let attempt = 1; ; attempt++) {
    try {
      for (const entry of readdirSync(dir)) if (entry !== MARKER) rmSync(path.join(dir, entry), { recursive: true, force: true })
      rmSync(path.join(dir, MARKER), { force: true })
      rmdirSync(dir)
      break
    } catch (error) {
      if (attempt >= 40) { console.error(`could not remove the Chrome profile ${dir}: ${(error as Error).message}`); return }
      pause(250)
    }
  }
  const parent = path.dirname(dir)
  if (path.basename(parent) === PROFILES && existsSync(parent) && readdirSync(parent).length === 0) rmdirSync(parent)
}

function prepareProfile(dir: string) {
  if (existsSync(dir)) {
    const entries = readdirSync(dir)
    if (entries.length > 0 && !entries.includes(MARKER)) {
      throw new Error(`--profile ${dir} is not empty and was not created by these scripts; give an empty or new folder`)
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, MARKER), 'Throw-away Chrome profile of a benchmark script; removed when the script ends.\n')
}

export interface ChromeSession {
  proc: ChildProcess
  profileDir: string
  /** Stops Chrome and removes the profile (also done automatically on any exit). */
  close: () => void
}

/** Starts headless Chrome on `port` with a fresh throw-away profile (--profile, else
 * `<scratch root>/chrome-profiles/<name>`), cleaned up on every kind of exit. */
export async function startChrome(name: string, port: number): Promise<ChromeSession> {
  const profileDir = path.resolve(arg('profile') ?? path.join(scratchRoot(), PROFILES, name))
  prepareProfile(profileDir)
  let proc: ChildProcess | undefined
  const close = onCleanup(() => {
    if (proc) stopProcessTree(proc)
    removeProfile(profileDir)
  })
  try {
    proc = await launchChrome(chromeExecutable(), profileDir, port)
  } catch (error) {
    close()
    throw error
  }
  return { proc, profileDir, close }
}
