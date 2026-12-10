/**
 * The Phase 7 case sets, loaded from benchmark/local-data/ (outside Git).
 *
 * Most of these cases are sentences of the published papers used for the evaluation, so the
 * case files (cases-phase7.ts, cases-phase7-terms.ts, cases-regression.json) are not part of the
 * repository: they are kept, with the papers, in benchmark/local-data/safety-eval/ on the machine
 * that runs the evaluation. This module keeps their types and loads them at run time; a script
 * that needs them stops with an explanation when they are absent.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export interface Phase7Case {
  id: string
  text: string
  source: string
  constructed?: boolean
  expect?: {
    expressions?: string[]
    vocab?: Array<{ word: string; must?: string; mustNot?: string }>
    compounds?: string[]
    pos?: Array<{ word: string; label: string }>
  }
}

export interface TermExpectation {
  term: string
  technical: boolean
  accept: string[]
  reject?: string[]
}

export interface TermCase {
  id: string
  split: 'dev' | 'final' | 'new'
  field: string
  constructed?: boolean
  text: string
  context: { title: string; abstract: string } | null
  terms: TermExpectation[]
}

export interface RegressionData {
  qualityIds: string[]
  cases: Array<{ id: string; set: string; text: string }>
}

const LOCAL = new URL('../local-data/safety-eval/', import.meta.url)

function localFile(name: string): URL {
  const url = new URL(name, LOCAL)
  if (!existsSync(url)) {
    throw new Error(`${fileURLToPath(url)} is missing. The Phase 7 case sets contain text of published papers and are kept outside Git, in benchmark/local-data/ (see benchmark/README.md).`)
  }
  return url
}

export async function loadPhase7Cases(): Promise<{ PHASE7_DEV: Phase7Case[]; PHASE7_FINAL: Phase7Case[]; PHASE7_CONFIRM: Phase7Case[]; PHASE7_CASES: Phase7Case[] }> {
  return import(localFile('cases-phase7.ts').href)
}

export async function loadPhase7TermCases(): Promise<TermCase[]> {
  return ((await import(localFile('cases-phase7-terms.ts').href)) as { PHASE7_TERM_CASES: TermCase[] }).PHASE7_TERM_CASES
}

export function loadRegressionCases(): RegressionData {
  return JSON.parse(readFileSync(localFile('cases-regression.json'), 'utf8')) as RegressionData
}
