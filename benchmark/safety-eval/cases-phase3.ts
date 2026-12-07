/**
 * Phase 3 evaluation: learning-support quality (vocabulary part of speech, Reading Guide,
 * expressions, translation, mathematics in LLM input).
 *
 * ANNOTATION STATUS: `provisional-ai-single` -- one AI annotator, written from English grammar
 * alone BEFORE any Phase 3 output was looked at; NO human verification. These labels are NOT
 * human gold and must never be reported as such. Every new sentence is constructed for this set
 * (no third-party text).
 *
 * PHASE3_CASES: 24 new inputs. PHASE3_QUALITY_IDS: the learning-support quality set = the new
 * inputs + existing cases that exercise mathematics, prepositional phrases, participles and
 * non-complete inputs (ids from cases.ts, cases-phase2a.ts, cases-phase2b.ts, the 96-corpus).
 *
 * `pos` (provisional AI): for an exact source substring, the expected lexical category if a
 * vocabulary item with exactly that text is shown. Categories:
 *   noun | properNoun | compoundNoun | nounPhrase | verb | pastParticiple | presentParticiple |
 *   gerund | infinitive | adjective | adverb | verbPreposition | phrasalVerb |
 *   prepositionalPhrase | participlePhrase | gerundPhrase | math
 * `ppTarget` (provisional AI): for a prepositional-phrase input, the source span the Reading
 * Guide should explain as one unit.
 */
export type Phase3PosCategory =
  | 'noun' | 'properNoun' | 'compoundNoun' | 'nounPhrase' | 'verb' | 'pastParticiple' | 'presentParticiple'
  | 'gerund' | 'infinitive' | 'adjective' | 'adverb' | 'verbPreposition' | 'phrasalVerb'
  | 'prepositionalPhrase' | 'participlePhrase' | 'gerundPhrase' | 'math'

export interface Phase3Case {
  id: string
  category: string
  text: string
  split: 'development'
  pos?: Record<string, Phase3PosCategory>
  ppTarget?: string
}

const c = (id: string, category: string, text: string, extra: Omit<Phase3Case, 'id' | 'category' | 'text' | 'split'> = {}): Phase3Case =>
  ({ id, category, text, split: 'development', ...extra })

export const PHASE3_CASES: Phase3Case[] = [
  c('p3-pp-under', 'prepPhrase', 'Under different environmental conditions.', {
    pos: { 'different': 'adjective', 'environmental': 'adjective', 'conditions': 'noun', 'environmental conditions': 'nounPhrase', 'Under different environmental conditions': 'prepositionalPhrase' },
    ppTarget: 'Under different environmental conditions',
  }),
  c('p3-pp-contrast', 'prepPhrase', 'In contrast to previous studies', { ppTarget: 'In contrast to previous studies', pos: { 'In contrast to': 'prepositionalPhrase', 'previous': 'adjective' } }),
  c('p3-pp-addition', 'prepPhrase', 'In addition to spectral information', { ppTarget: 'In addition to spectral information', pos: { 'In addition to': 'prepositionalPhrase', 'spectral': 'adjective', 'spectral information': 'nounPhrase' } }),
  c('p3-pp-respect', 'prepPhrase', 'With respect to prediction accuracy', { ppTarget: 'With respect to prediction accuracy', pos: { 'With respect to': 'prepositionalPhrase', 'prediction accuracy': 'compoundNoun' } }),
  c('p3-using', 'participlePhrase', 'Using high-resolution satellite imagery.', {
    pos: { 'Using': 'presentParticiple', 'high-resolution': 'adjective', 'satellite imagery': 'compoundNoun', 'high-resolution satellite imagery': 'nounPhrase', 'imagery': 'noun' },
  }),
  c('p3-offering', 'completeAcademic', 'The proposed method, offering improved accuracy, requires less training data.', {
    pos: { 'proposed': 'pastParticiple', 'offering': 'presentParticiple', 'improved': 'pastParticiple', 'improved accuracy': 'nounPhrase', 'accuracy': 'noun', 'requires': 'verb', 'training data': 'compoundNoun', 'offering improved accuracy': 'participlePhrase' },
  }),
  c('p3-ensemble', 'completeAcademic', 'Ensemble learning combines several weak classifiers into a stronger model.', {
    pos: { 'Ensemble learning': 'compoundNoun', 'combines': 'verb', 'weak classifiers': 'nounPhrase', 'classifiers': 'noun', 'combines several weak classifiers into': 'verbPreposition' },
  }),
  c('p3-satellite-imagery', 'completeAcademic', 'Satellite imagery provides consistent observations of land cover change.', {
    pos: { 'Satellite imagery': 'compoundNoun', 'provides': 'verb', 'consistent': 'adjective', 'observations': 'noun', 'land cover change': 'compoundNoun', 'land cover': 'compoundNoun' },
  }),
  c('p3-limited-by', 'completeAcademic', 'The accuracy of the retrieval is limited by the spatial resolution of the sensor.', {
    pos: { 'limited by': 'verbPreposition', 'is limited by': 'verbPreposition', 'limited': 'pastParticiple', 'spatial resolution': 'nounPhrase', 'spatial': 'adjective', 'retrieval': 'noun', 'accuracy': 'noun' },
  }),
  c('p3-gerund-subject', 'completeAcademic', 'Collecting ground-truth data requires considerable field effort.', {
    pos: { 'Collecting': 'gerund', 'ground-truth data': 'compoundNoun', 'ground-truth': 'adjective', 'requires': 'verb', 'considerable': 'adjective', 'field effort': 'compoundNoun', 'Collecting ground-truth data': 'gerundPhrase' },
  }),
  c('p3-gerund-after-prep', 'completeAcademic', 'The model improves accuracy by combining spectral and temporal features.', {
    pos: { 'improves': 'verb', 'combining': 'gerund', 'spectral': 'adjective', 'temporal': 'adjective', 'temporal features': 'nounPhrase', 'features': 'noun' },
  }),
  c('p3-participle-postmod', 'completeAcademic', 'The images acquired during the summer season show strong vegetation signals.', {
    pos: { 'acquired': 'pastParticiple', 'summer season': 'compoundNoun', 'vegetation signals': 'compoundNoun', 'show': 'verb', 'strong': 'adjective', 'acquired during the summer season': 'participlePhrase' },
  }),
  c('p3-participle-opening', 'completeAcademic', 'Trained on a large dataset, the network generalizes well to unseen regions.', {
    pos: { 'Trained': 'pastParticiple', 'Trained on': 'verbPreposition', 'dataset': 'noun', 'generalizes': 'verb', 'generalizes well to': 'verbPreposition', 'unseen': 'adjective', 'well': 'adverb', 'unseen regions': 'nounPhrase' },
  }),
  c('p3-phrasal-carry-out', 'completeAcademic', 'We carried out the experiments over three study areas.', {
    pos: { 'carried out': 'phrasalVerb', 'experiments': 'noun', 'study areas': 'compoundNoun' },
  }),
  c('p3-phrasal-account-for', 'completeAcademic', 'Soil moisture accounts for most of the variance in the observed backscatter.', {
    pos: { 'Soil moisture': 'compoundNoun', 'accounts for': 'verbPreposition', 'variance': 'noun', 'observed': 'pastParticiple', 'backscatter': 'noun', 'observed backscatter': 'nounPhrase' },
  }),
  c('p3-clause-contrast', 'completeAcademic', 'In contrast to previous studies, we use a physically based model.', {
    pos: { 'In contrast to': 'prepositionalPhrase', 'physically': 'adverb', 'physically based': 'adjective', 'physically based model': 'nounPhrase', 'previous studies': 'nounPhrase' },
  }),
  c('p3-clause-respect', 'completeAcademic', 'With respect to prediction accuracy, the ensemble outperforms single models.', {
    pos: { 'With respect to': 'prepositionalPhrase', 'prediction accuracy': 'compoundNoun', 'outperforms': 'verb', 'ensemble': 'noun', 'single models': 'nounPhrase' },
  }),
  c('p3-hyphen', 'completeAcademic', 'The cloud-free composites were generated from multi-temporal Sentinel-2 observations.', {
    pos: { 'cloud-free': 'adjective', 'cloud-free composites': 'nounPhrase', 'composites': 'noun', 'generated from': 'verbPreposition', 'were generated from': 'verbPreposition', 'generated': 'pastParticiple', 'multi-temporal': 'adjective', 'Sentinel-2 observations': 'compoundNoun', 'Sentinel-2': 'properNoun', 'observations': 'noun' },
  }),
  c('p3-compound-long', 'completeAcademic', 'The land surface temperature retrieval algorithm relies on split-window coefficients.', {
    pos: { 'land surface temperature': 'compoundNoun', 'land surface temperature retrieval algorithm': 'compoundNoun', 'retrieval algorithm': 'compoundNoun', 'relies on': 'verbPreposition', 'split-window coefficients': 'compoundNoun', 'split-window': 'adjective', 'coefficients': 'noun' },
  }),
  c('p3-math-run', 'mathArgument', 'The learning rate λ = 0.01 was chosen to stabilize the gradient descent.', {
    pos: { 'learning rate': 'compoundNoun', 'chosen': 'pastParticiple', 'stabilize': 'infinitive', 'gradient descent': 'compoundNoun', 'λ = 0.01': 'math' },
  }),
  c('p3-math-formula-word', 'mathArgument', 'The formula given in [式 (3)] defines the normalized difference vegetation index.', {
    pos: { 'formula': 'noun', 'given': 'pastParticiple', 'defines': 'verb', 'normalized difference vegetation index': 'compoundNoun', 'vegetation index': 'compoundNoun', 'normalized': 'pastParticiple' },
  }),
  c('p3-math-inline', 'mathArgument', 'The threshold T was set to 0.5, and pixels with NDVI > T were labeled as vegetation.', {
    pos: { 'threshold': 'noun', 'set to': 'verbPreposition', 'was set to': 'verbPreposition', 'labeled as': 'verbPreposition', 'were labeled as': 'verbPreposition', 'pixels': 'noun', 'vegetation': 'noun', 'NDVI > T': 'math' },
  }),
  c('p3-infinitive', 'completeAcademic', 'To reduce the computational cost, we downsample the input images.', {
    pos: { 'reduce': 'infinitive', 'To reduce': 'infinitive', 'computational': 'adjective', 'computational cost': 'nounPhrase', 'downsample': 'verb', 'input images': 'compoundNoun' },
  }),
  c('p3-depends-on', 'completeAcademic', 'The retrieval accuracy depends on the quality of the atmospheric correction.', {
    pos: { 'retrieval accuracy': 'compoundNoun', 'depends on': 'verbPreposition', 'quality': 'noun', 'atmospheric': 'adjective', 'atmospheric correction': 'nounPhrase' },
  }),
]

/** Existing cases added to the quality set (mathematics, PP, participles, non-complete inputs, controls). */
export const PHASE3_EXISTING_QUALITY_IDS = [
  // mathematics (Phase 2A)
  'p2a-eq-subject', 'p2a-eq-object', 'p2a-eq-complement-mid', 'p2a-eq-comma-participle', 'p2a-eq-comma-where',
  'p2a-eq-appositive-2', 'p2a-eq-unicode', 'p2a-inline-subject', 'p2a-inline-complement', 'p2a-literal-formula-with-eq',
  'p2a-literal-formula-no-eq', 'p2a-eq-two',
  // prepositional / participle / non-complete (Phase 2B and earlier candidates)
  'p2b-pp-under', 'p2b-pp-addition', 'pp-contrast', 'p2b-part-considering', 'p2b-part-compared', 'p2b-inf-quantify',
  'p2b-gerund-title', 'p2b-title-np-of', 'p2b-np-relationship',
  // complete-sentence controls
  'p2a-plain-svo', 'p2a-plain-passive', 'p2b-full-although',
]

export const PHASE3_QUALITY_IDS = [...PHASE3_CASES.map((x) => x.id), ...PHASE3_EXISTING_QUALITY_IDS]
