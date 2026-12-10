/** Every case of the evaluation sets, by id (learning-run.ts, parser-eval/build-inputs.ts):
 * the frozen regression sentences of earlier phases (cases-regression.json) and the Phase 7 sets,
 * both kept in benchmark/local-data/ (local-cases.ts). */
import { loadPhase7Cases, loadRegressionCases } from './local-cases.ts'

const { PHASE7_CONFIRM, PHASE7_DEV, PHASE7_FINAL } = await loadPhase7Cases()
const regression = loadRegressionCases()

export const ALL_CASES = [
  ...regression.cases,
  ...PHASE7_DEV.map((c) => ({ id: c.id, set: 'phase7-dev', text: c.text })),
  ...PHASE7_FINAL.map((c) => ({ id: c.id, set: 'phase7-final', text: c.text })),
  ...PHASE7_CONFIRM.map((c) => ({ id: c.id, set: 'phase7-confirm', text: c.text })),
]

/** The learning-support regression set ("--set quality"). */
export const QUALITY_IDS: readonly string[] = regression.qualityIds
