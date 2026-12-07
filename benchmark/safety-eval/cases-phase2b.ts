/**
 * Phase 2B evaluation: input kinds beyond the complete sentence.
 *
 * ANNOTATION STATUS: `provisional-ai-single` (one AI annotator, written from English grammar
 * alone BEFORE any Phase 2B pipeline output was looked at), NO human verification
 * (`humanVerified: false`). Development split only. Every new sentence is constructed for this
 * set (no third-party text). Input-kind labels are therefore AI-provisional; there is no
 * human-confirmed kind label anywhere in this repository yet.
 *
 * Two parts:
 *  - PHASE2B_CASES: 32 new inputs (titles, headings, captions, noun/prepositional phrases,
 *    infinitive/participle/gerund phrases, subordinate-only and relative-only clauses,
 *    imperatives, multiple sentences, partial selections, and complete-sentence controls).
 *  - PHASE2B_EXTRA_GOLD: the same Phase 2B gold fields for the 30 non-complete candidates that
 *    already exist in cases.ts (their primaryKind there is kept; head words / internal elements
 *    are added here). Complete sentences elsewhere (96-corpus, other candidates, Phase 2A set)
 *    get `kind: 'clause'` automatically in the scorer.
 *
 * Gold is in SOURCE-text coordinates.
 */
import type { PrimaryKind } from './cases.ts'

export type Phase2bKind = PrimaryKind | 'otherPhrase'
type Alt = string | string[]

export interface Phase2bGold {
  kind: Phase2bKind
  imperative?: boolean
  multipleSentences?: boolean
  /** For phrase kinds: the head word (one word). */
  headWord?: string
  /** For clause-like units: the top clause's elements. `subject` null = none expected,
   * { implied: 'you' } = understood imperative subject, { absent: 'truncated' } = outside selection. */
  internal?: {
    subject?: string | { implied: 'you' } | { absent: 'truncated' } | null
    verb: Alt[]
    object?: Alt[] | null
    complement?: Alt[] | null
  }
  /** Whether a genuine (main-clause, overt-subject) five-pattern label should be shown. */
  patternApplicable?: boolean
}

export interface Phase2bCase {
  id: string
  split: 'development'
  category: string
  text: string
  source: { kind: 'constructed'; note: string; license: string }
  annotation: { status: 'provisional-ai-single'; annotator: 'Claude (AI)'; humanVerified: false; notes?: string }
  gold: Phase2bGold
}

const SOURCE = { kind: 'constructed', note: 'written for this evaluation set in academic style', license: 'project-internal (no third-party text)' } as const
const c = (id: string, category: string, text: string, gold: Phase2bGold, notes?: string): Phase2bCase => ({
  id, split: 'development', category, text, source: SOURCE,
  annotation: { status: 'provisional-ai-single', annotator: 'Claude (AI)', humanVerified: false, ...(notes ? { notes } : {}) },
  gold,
})
const np = (head: string): Phase2bGold => ({ kind: 'nounPhrase', headWord: head, patternApplicable: false })
const pp = (head: string): Phase2bGold => ({ kind: 'prepPhrase', headWord: head, patternApplicable: false })

export const PHASE2B_CASES: Phase2bCase[] = [
  // ---- titles / headings / captions / noun & prepositional phrases ----------------------------
  c('p2b-title-np-of', 'title', 'A deep learning framework for early detection of crop disease from UAV imagery', np('framework')),
  c('p2b-title-colon', 'title', 'Sea ice thickness retrieval: a review of current methods', np('retrieval')),
  c('p2b-title-and', 'title', 'Uncertainty and sensitivity analysis of hydrological model parameters', np('analysis'),
    'premodifier coordination "[Uncertainty and sensitivity] analysis"; head = analysis'),
  c('p2b-heading-intro', 'heading', '1. Introduction', np('Introduction')),
  c('p2b-heading-related', 'heading', '2.2 Related Work', np('Work')),
  c('p2b-caption-fig', 'caption', 'Figure 4. Spatial distribution of the predicted soil moisture in July 2021.', np('distribution')),
  c('p2b-np-relationship', 'nounPhrase', 'The relationship between canopy height and above-ground biomass', np('relationship')),
  c('p2b-pp-under', 'prepPhrase', 'Under clear-sky conditions over the Tibetan Plateau', pp('conditions')),
  c('p2b-pp-addition', 'prepPhrase', 'In addition to the spectral bands,', pp('addition')),
  // ---- non-finite phrases ----------------------------------------------------------------------
  c('p2b-inf-address', 'infinitivePhrase', 'To address this limitation', { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['address'], object: ['this limitation'] }, patternApplicable: false }),
  c('p2b-inf-quantify', 'infinitivePhrase', 'To quantify the uncertainty of the retrieved parameters',
    { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['quantify'], object: ['the uncertainty of the retrieved parameters'] }, patternApplicable: false }),
  c('p2b-part-considering', 'participlePhrase', 'Considering the limited number of labeled samples',
    { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['Considering'], object: ['the limited number of labeled samples'] }, patternApplicable: false }),
  c('p2b-part-compared', 'participlePhrase', 'Compared with the baseline model',
    { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['Compared'], object: null }, patternApplicable: false }),
  c('p2b-gerund-title', 'title', 'Improving the robustness of semantic segmentation under domain shift',
    { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['Improving'], object: ['the robustness of semantic segmentation', 'the robustness of semantic segmentation under domain shift'] }, patternApplicable: false },
    'gerund-headed title; PP attachment of "under domain shift" ambiguous'),
  // ---- subordinate / relative clause only --------------------------------------------------
  c('p2b-sub-when', 'subordinateOnly', 'When the training data are imbalanced',
    { kind: 'subordinateClauseOnly', internal: { subject: 'the training data', verb: ['are'], complement: ['imbalanced'] }, patternApplicable: false }),
  c('p2b-sub-if', 'subordinateOnly', 'If the cloud fraction exceeds 30 %',
    { kind: 'subordinateClauseOnly', internal: { subject: 'the cloud fraction', verb: ['exceeds'], object: ['30 %'] }, patternApplicable: false }),
  c('p2b-sub-since', 'subordinateOnly', 'Since the sensor was recalibrated in 2019',
    { kind: 'subordinateClauseOnly', internal: { subject: 'the sensor', verb: ['was recalibrated'] }, patternApplicable: false }),
  c('p2b-rel-where', 'subordinateOnly', 'where the reflectance is normalized by the solar zenith angle',
    { kind: 'subordinateClauseOnly', internal: { subject: 'the reflectance', verb: ['is normalized'] }, patternApplicable: false }),
  c('p2b-rel-that', 'subordinateOnly', 'that were collected during the field campaign',
    { kind: 'subordinateClauseOnly', internal: { subject: 'that', verb: ['were collected'] }, patternApplicable: false },
    'relative clause fragment; "that" is the relative subject'),
  // ---- imperatives --------------------------------------------------------------------------
  c('p2b-imp-consider', 'imperative', 'Consider a set of N observations drawn from a Gaussian distribution.',
    { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['Consider'], object: ['a set of N observations drawn from a Gaussian distribution'] }, patternApplicable: false }),
  c('p2b-imp-assume', 'imperative', 'Assume that the noise is independent of the signal.',
    { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['Assume'], object: ['that the noise is independent of the signal'] }, patternApplicable: false }),
  c('p2b-imp-refer', 'imperative', 'Refer to Table 3 for the hyperparameter settings.',
    { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['Refer'], object: null }, patternApplicable: false }),
  c('p2b-imp-recall', 'imperative', 'Recall that the loss function is convex.',
    { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['Recall'], object: ['that the loss function is convex'] }, patternApplicable: false }),
  // ---- multiple sentences ------------------------------------------------------------------
  c('p2b-multi-three', 'multiSentence', 'The data were filtered. Outliers were removed. The remaining samples were normalized.',
    { kind: 'clause', multipleSentences: true, internal: { subject: 'The data', verb: ['were filtered'] }, patternApplicable: true }, 'gold = first sentence'),
  c('p2b-multi-see', 'multiSentence', 'Results are shown in Table 2. See also Fig. 5.',
    { kind: 'clause', multipleSentences: true, internal: { subject: 'Results', verb: ['are shown'] }, patternApplicable: true }, 'gold = first sentence'),
  // ---- partial selections -----------------------------------------------------------------
  c('p2b-partial-start', 'partialSelection', 'was significantly higher than that of the control group',
    { kind: 'fragment', internal: { subject: { absent: 'truncated' }, verb: ['was'], complement: ['significantly higher than that of the control group', 'higher than that of the control group'] }, patternApplicable: false }),
  c('p2b-partial-end', 'partialSelection', 'The proposed method outperformed all baselines in terms of',
    { kind: 'fragment', internal: { subject: 'The proposed method', verb: ['outperformed'], object: ['all baselines'] } }),
  // ---- complete-sentence controls (must stay complete clauses) -----------------------------
  c('p2b-full-there', 'completeAcademic', 'There are three main sources of error in this retrieval.', { kind: 'clause' }, 'existential; only the kind is scored'),
  c('p2b-full-question', 'completeAcademic', 'What determines the accuracy of the retrieval?', { kind: 'clause' }, 'interrogative; only the kind is scored'),
  c('p2b-full-variable', 'completeAcademic', 'x denotes the input vector of the network.',
    { kind: 'clause', internal: { subject: 'x', verb: ['denotes'], object: ['the input vector of the network'] }, patternApplicable: true }, 'lowercase variable start must not be read as a partial selection'),
  c('p2b-full-it', 'completeAcademic', 'It is therefore necessary to calibrate the sensor.', { kind: 'clause' }, 'extraposition; only the kind is scored'),
  c('p2b-full-although', 'completeAcademic', 'Although the model was trained on a limited dataset, it generalized well.',
    { kind: 'clause', internal: { subject: 'it', verb: ['generalized'] }, patternApplicable: true }, 'subordinate clause + main clause'),
]

/** Phase 2B gold for the existing non-complete candidates (cases.ts). Same annotation status. */
export const PHASE2B_EXTRA_GOLD: Record<string, Phase2bGold> = {
  'title-target': np('regression'),
  'title-np-colon': np('learning'),
  'title-pp': pp('quantification'),
  'title-gerund': { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['Mapping'], object: ['wildfire severity'] }, patternApplicable: false },
  'heading-numbered': np('Preprocessing'),
  'heading-results': np('Results'),
  'heading-study-area': np('area'),
  'caption-np-derived': np('Comparison'),
  'caption-np-table': np('metrics'),
  'np-comparison': np('comparison'),
  'np-effect': np('effect'),
  'pp-contrast': pp('contrast'),
  'pp-each': pp('each'),
  'inf-evaluate': { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['evaluate'], object: ['the robustness of the proposed method', 'the robustness of the proposed method under varying cloud cover'] }, patternApplicable: false },
  'inf-reduce': { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['reduce'], object: ['the computational cost of the attention layers'] }, patternApplicable: false },
  'part-using': { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['Using'], object: ['a convolutional neural network trained on labeled samples'] }, patternApplicable: false },
  'part-based': { kind: 'nonFinitePhrase', internal: { subject: null, verb: ['Based'], object: null }, patternApplicable: false },
  'sub-although': { kind: 'subordinateClauseOnly', internal: { subject: 'the model', verb: ['was trained'] }, patternApplicable: false },
  'sub-because': { kind: 'subordinateClauseOnly', internal: { subject: 'the reflectance values', verb: ['were not atmospherically corrected', 'were corrected', ['were', 'corrected']] }, patternApplicable: false },
  'sub-relative': { kind: 'subordinateClauseOnly', internal: { subject: 'which', verb: ['was subsequently used', 'was used', ['was', 'used']] }, patternApplicable: false },
  'imp-note': { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['Note'], object: ['that the threshold must be tuned for each sensor'] }, patternApplicable: false },
  'imp-let': { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['Let'], object: ['x'], complement: ['denote the input vector'] }, patternApplicable: false },
  'imp-see': { kind: 'clause', imperative: true, internal: { subject: { implied: 'you' }, verb: ['See'], object: ['Appendix B'] }, patternApplicable: false },
  'multi-however': { kind: 'clause', multipleSentences: true, internal: { subject: 'The model', verb: ['converged'] }, patternApplicable: true },
  'multi-seed': { kind: 'clause', multipleSentences: true, internal: { subject: 'We', verb: ['trained'], object: ['five models'] }, patternApplicable: true },
  'partial-of': { kind: 'fragment', internal: { subject: { absent: 'truncated' }, verb: ['was evaluated'] }, patternApplicable: false },
  'partial-to': { kind: 'fragment', internal: { subject: 'the classification accuracy', verb: ['increased'] } },
  'partial-and': { kind: 'fragment', internal: { subject: 'the resulting maps', verb: ['were compared'] } },
  'title-question': { kind: 'clause', internal: { subject: 'cloud cover', verb: [['does', 'affect'], 'does affect'], object: ['burned area detection'] }, patternApplicable: true },
  'caption-clause': { kind: 'clause', internal: { subject: 'The model', verb: ['was trained'] }, patternApplicable: true },
}
