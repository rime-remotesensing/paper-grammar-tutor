/** Every case of the evaluation sets, by id (learning-run.ts, parser-eval/build-inputs.ts):
 * the frozen regression sentences of earlier phases (cases-regression.json) and the Phase 7 sets. */
import { readFileSync } from 'node:fs'
import { PHASE7_CONFIRM, PHASE7_DEV, PHASE7_FINAL } from './cases-phase7.ts'

interface RegressionData {
  qualityIds: string[]
  cases: Array<{ id: string; set: string; text: string }>
}
const regression = JSON.parse(readFileSync(new URL('./cases-regression.json', import.meta.url), 'utf8')) as RegressionData

export const ALL_CASES = [
  ...regression.cases,
  ...PHASE7_DEV.map((c) => ({ id: c.id, set: 'phase7-dev', text: c.text })),
  ...PHASE7_FINAL.map((c) => ({ id: c.id, set: 'phase7-final', text: c.text })),
  ...PHASE7_CONFIRM.map((c) => ({ id: c.id, set: 'phase7-confirm', text: c.text })),
]

/** The learning-support regression set ("--set quality"). */
export const QUALITY_IDS: readonly string[] = regression.qualityIds
