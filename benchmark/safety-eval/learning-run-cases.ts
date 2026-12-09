/** Phase 3 — every case of the evaluation sets, by id (shared by learning-run.ts and consecutive-run.ts). */
import { GENERALIZATION_DATASET } from '../generalization/dataset.ts'
import { BLIND_HOLDOUT_V2 } from '../generalization/blindHoldoutV2.ts'
import { SAFETY_EVAL_CASES } from './cases.ts'
import { PHASE2A_CASES } from './cases-phase2a.ts'
import { PHASE2B_CASES } from './cases-phase2b.ts'
import { PHASE3_CASES } from './cases-phase3.ts'
import { PHASE7_CONFIRM, PHASE7_DEV, PHASE7_FINAL } from './cases-phase7.ts'

export const ALL_CASES = [
  ...[...GENERALIZATION_DATASET, ...BLIND_HOLDOUT_V2].map((c) => ({ id: c.id, set: 'corpus96', text: c.text })),
  ...SAFETY_EVAL_CASES.map((c) => ({ id: c.id, set: 'candidates', text: c.text })),
  ...PHASE2A_CASES.map((c) => ({ id: c.id, set: 'phase2a', text: c.text })),
  ...PHASE2B_CASES.map((c) => ({ id: c.id, set: 'phase2b', text: c.text })),
  ...PHASE3_CASES.map((c) => ({ id: c.id, set: 'phase3', text: c.text })),
  ...PHASE7_DEV.map((c) => ({ id: c.id, set: 'phase7-dev', text: c.text })),
  ...PHASE7_FINAL.map((c) => ({ id: c.id, set: 'phase7-final', text: c.text })),
  ...PHASE7_CONFIRM.map((c) => ({ id: c.id, set: 'phase7-confirm', text: c.text })),
]
