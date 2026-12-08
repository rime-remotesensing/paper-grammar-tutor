/**
 * Phase 5 — NEW held-out academic sentences for the final evaluation of the conversion rework
 * (CSR / Structure Tree / vocabulary roles). Written with a PROVISIONAL gold by an AI annotator
 * (not human-verified) BEFORE any Phase 5 code change was made and before any parser saw them.
 * Fixed by sha256 in FIXED.txt. These sentences are NEVER used to tune rules: during development
 * only the Phase 4 inputs (now "development" data) are looked at.
 *
 * Gold fields (all words / texts are in the analysis text = the sentence itself; no mathematics
 * that the projection would rewrite is used except where marked):
 *  - kind: expected input kind of the first sentence unit (CSR InputKind).
 *  - slots: main-clause subject / verb group / object / complement as shown by the Basic Skeleton.
 *    ' || ' separates acceptable alternatives. A missing key = no expectation; '-' = must be empty.
 *  - clauses: [head word, type] subordinate / non-finite / paratactic clauses that the Structure Tree
 *    must show as their own clause-level node (type is informational; scoring checks that a clause-
 *    level node headed by that word exists and is not merged into its parent's text only).
 *      adverbial | relative | reduced (non-finite noun modifier) | nounClause | infinitive |
 *      participle | parataxis | appositive | coordinate
 *  - coord: coordinations that must be shown as such (members given by a head word each, in source
 *    order). For predicates: the coordinated verbs. For nominals: the member head nouns.
 *  - visible: source words that must be visible somewhere in the Tree (in addition to the automatic
 *    "every content token is visible" check).
 *  - roles: [word, keyword] the vocabulary role / clause role shown for that word must contain the
 *    keyword (e.g. a subordinate predicate must not be labelled as a modifier of the main verb).
 *  - amb: genuinely ambiguous attachment, noted; alternatives are accepted.
 */
export interface Phase5Case {
  id: string
  cat: string
  kind: 'clause' | 'nounPhrase' | 'prepPhrase' | 'nonFinitePhrase' | 'subordinateClauseOnly' | 'fragment'
  text: string
  slots?: { S?: string; V?: string; O?: string; C?: string }
  clauses?: [string, string][]
  coord?: string[][]
  visible?: string[]
  roles?: [string, string][]
  amb?: string
}

export const PHASE5_HELDOUT: Phase5Case[] = [
  // ---- nested coordination / shared arguments
  { id: 'h5-01', cat: 'nested-coordination', kind: 'clause',
    text: 'The buoy measures wave height, stores hourly averages on board, and sends compressed summaries to the shore station.',
    slots: { S: 'The buoy', V: 'measures', O: 'wave height' }, coord: [['measures', 'stores', 'sends']] },
  { id: 'h5-02', cat: 'nested-coordination', kind: 'clause',
    text: 'Volunteers photographed the nesting sites, counted the chicks in each colony, and later archived both the images and the field notes.',
    slots: { S: 'Volunteers', V: 'photographed', O: 'the nesting sites' }, coord: [['photographed', 'counted', 'archived'], ['images', 'notes']] },
  { id: 'h5-03', cat: 'shared-object', kind: 'clause',
    text: 'The first model overestimates and the second model underestimates peak discharge during spring floods.',
    slots: { S: 'The first model', V: 'overestimates' }, visible: ['underestimates', 'discharge', 'floods'],
    amb: 'right-node raising: "peak discharge" is shared; parsers attach it to the second verb' },
  { id: 'h5-04', cat: 'shared-subject', kind: 'clause',
    text: 'The proposed index is simple to compute, robust to sensor noise, and directly comparable across regions.',
    slots: { S: 'The proposed index', V: 'is', C: 'simple to compute || simple' }, coord: [['simple', 'robust', 'comparable']] },
  { id: 'h5-05', cat: 'nominal-coordination', kind: 'clause',
    text: 'Elevation, slope, aspect, and distance to rivers were used as predictor variables.',
    slots: { S: 'Elevation, slope, aspect, and distance to rivers', V: 'were used' }, coord: [['Elevation', 'slope', 'aspect', 'distance']] },
  // ---- main and subordinate clauses
  { id: 'h5-06', cat: 'subordinate', kind: 'clause',
    text: 'Because the training set contains few extreme events, the network rarely predicts severe droughts.',
    slots: { S: 'the network', V: 'predicts', O: 'severe droughts' }, clauses: [['contains', 'adverbial']], roles: [['contains', '従属節']] },
  { id: 'h5-07', cat: 'subordinate', kind: 'clause',
    text: 'The error decreases as the number of ensemble members grows.',
    slots: { S: 'The error', V: 'decreases' }, clauses: [['grows', 'adverbial']], roles: [['grows', '従属節']] },
  { id: 'h5-08', cat: 'subordinate', kind: 'clause',
    text: 'Although the correction improves accuracy in dry seasons, it degrades performance when clouds are frequent.',
    slots: { S: 'it', V: 'degrades', O: 'performance' }, clauses: [['improves', 'adverbial'], ['frequent', 'adverbial']], roles: [['improves', '従属節']] },
  // ---- relative clauses
  { id: 'h5-09', cat: 'relative', kind: 'clause',
    text: 'Pixels that are covered by clouds are removed before the composite is generated.',
    slots: { S: 'Pixels that are covered by clouds', V: 'are removed' }, clauses: [['covered', 'relative'], ['generated', 'adverbial']] },
  { id: 'h5-10', cat: 'relative', kind: 'clause',
    text: 'We focus on catchments where groundwater dominates the summer baseflow.',
    slots: { S: 'We', V: 'focus' }, clauses: [['dominates', 'relative']] },
  { id: 'h5-11', cat: 'relative-nonrestrictive', kind: 'clause',
    text: 'The second experiment, which used a coarser grid, produced noticeably smoother fields.',
    slots: { S: 'The second experiment', V: 'produced', O: 'noticeably smoother fields' }, clauses: [['used', 'relative']], visible: ['coarser', 'grid'] },
  // ---- infinitive clauses / xcomp
  { id: 'h5-12', cat: 'infinitive', kind: 'clause',
    text: 'We applied a median filter to suppress speckle noise in the radar images.',
    slots: { S: 'We', V: 'applied', O: 'a median filter' }, clauses: [['suppress', 'infinitive']], visible: ['speckle', 'noise', 'radar', 'images'] },
  { id: 'h5-13', cat: 'xcomp', kind: 'clause',
    text: 'The authors attempted to reconstruct the missing observations from neighbouring stations.',
    slots: { S: 'The authors', V: 'attempted' }, clauses: [['reconstruct', 'infinitive']], visible: ['missing', 'observations', 'neighbouring', 'stations'] },
  { id: 'h5-14', cat: 'xcomp', kind: 'clause',
    text: 'This approach allows users to estimate uncertainty without additional field campaigns.',
    slots: { S: 'This approach', V: 'allows', O: 'users' }, clauses: [['estimate', 'infinitive']], visible: ['uncertainty', 'campaigns'] },
  // ---- participle phrases
  { id: 'h5-15', cat: 'participle', kind: 'clause',
    text: 'Using a nested grid, the model resolves convective storms at a horizontal resolution of one kilometre.',
    slots: { S: 'the model', V: 'resolves', O: 'convective storms' }, clauses: [['Using', 'participle']], visible: ['nested', 'grid', 'resolution', 'kilometre'] },
  { id: 'h5-16', cat: 'participle', kind: 'clause',
    text: 'Wells drilled after the drought showed markedly lower nitrate concentrations.',
    slots: { S: 'Wells drilled after the drought', V: 'showed', O: 'markedly lower nitrate concentrations' }, clauses: [['drilled', 'reduced']] },
  { id: 'h5-17', cat: 'participle', kind: 'clause',
    text: 'The river discharge increased sharply, reaching a maximum in late April.',
    slots: { S: 'The river discharge', V: 'increased' }, clauses: [['reaching', 'participle']], visible: ['maximum', 'April'] },
  // ---- ccomp / noun clauses
  { id: 'h5-18', cat: 'ccomp', kind: 'clause',
    text: 'Our measurements indicate that the glacier lost most of its mass during the last decade.',
    slots: { S: 'Our measurements', V: 'indicate', O: 'that the glacier lost most of its mass during the last decade' }, clauses: [['lost', 'nounClause']], roles: [['lost', '節']] },
  { id: 'h5-19', cat: 'ccomp', kind: 'clause',
    text: 'It remains unclear whether the observed trend reflects climate change or land management.',
    slots: { V: 'remains', C: 'unclear' }, clauses: [['reflects', 'nounClause']], visible: ['trend', 'climate', 'management'] },
  // ---- apposition
  { id: 'h5-20', cat: 'appos', kind: 'clause',
    text: 'The leaf area index, a measure of canopy density, was derived from hyperspectral data.',
    slots: { S: 'The leaf area index', V: 'was derived' }, clauses: [], visible: ['measure', 'canopy', 'density'] },
  { id: 'h5-21', cat: 'appos-tight', kind: 'clause',
    text: 'The scaling exponent β controls the shape of the response curve.',
    slots: { S: 'The scaling exponent β', V: 'controls', O: 'the shape of the response curve' } },
  // ---- parataxis / semicolon / colon lists
  { id: 'h5-22', cat: 'semicolon', kind: 'clause',
    text: 'The northern plots were irrigated weekly; the southern plots received only natural rainfall.',
    slots: { S: 'The northern plots', V: 'were irrigated' }, clauses: [['received', 'parataxis']], visible: ['southern', 'plots', 'natural', 'rainfall'] },
  { id: 'h5-23', cat: 'colon-list', kind: 'clause',
    text: 'Each record contains three fields: a timestamp, a station code, and the measured pressure.',
    slots: { S: 'Each record', V: 'contains', O: 'three fields' }, coord: [['timestamp', 'code', 'pressure']] },
  { id: 'h5-24', cat: 'colon-clauses', kind: 'clause',
    text: 'Two problems remain: the labels are noisy, and the classes are highly imbalanced.',
    slots: { S: 'Two problems', V: 'remain' }, visible: ['labels', 'noisy', 'classes', 'imbalanced'] },
  // ---- compound nouns / technical terms
  { id: 'h5-25', cat: 'compound', kind: 'clause',
    text: 'Snow cover duration controls spring groundwater recharge in alpine watersheds.',
    slots: { S: 'Snow cover duration', V: 'controls', O: 'spring groundwater recharge || spring groundwater recharge in alpine watersheds' } },
  { id: 'h5-26', cat: 'compound', kind: 'clause',
    text: 'Recurrent sequence models have improved flood inundation mapping from synthetic aperture radar.',
    slots: { S: 'Recurrent sequence models', V: 'have improved', O: 'flood inundation mapping || flood inundation mapping from synthetic aperture radar' } },
  // ---- prepositional phrases
  { id: 'h5-27', cat: 'pp', kind: 'clause',
    text: 'Annual yields varied considerably between irrigated and rainfed fields in the study area.',
    slots: { S: 'Annual yields', V: 'varied' }, visible: ['irrigated', 'rainfed', 'fields', 'area'],
    amb: 'in-PP: varied or fields' },
  { id: 'h5-28', cat: 'pp', kind: 'clause',
    text: 'The contrast between urban and rural surface temperatures weakens at night.',
    slots: { S: 'The contrast between urban and rural surface temperatures', V: 'weakens' }, visible: ['rural', 'night'] },
  // ---- mathematics
  { id: 'h5-29', cat: 'math-inline', kind: 'clause',
    text: 'The correlation coefficient r exceeds 0.9 for all stations.',
    slots: { S: 'The correlation coefficient r', V: 'exceeds', O: '0.9' } },
  { id: 'h5-30', cat: 'math-equals', kind: 'clause',
    text: 'We set the learning rate to 0.001 and the batch size to 64.',
    slots: { S: 'We', V: 'set', O: 'the learning rate' }, visible: ['batch', 'size', '64'] },
  // ---- figure / table labels
  { id: 'h5-31', cat: 'caption-clause', kind: 'clause',
    text: 'Table 3. Accuracy improves with longer training periods.',
    slots: { S: 'Accuracy', V: 'improves' }, visible: ['Table', '3'] },
  { id: 'h5-32', cat: 'caption-np', kind: 'nounPhrase',
    text: 'Figure 7. Spatial distribution of annual precipitation over the basin.',
    visible: ['distribution', 'precipitation', 'basin'] },
  // ---- incomplete inputs
  { id: 'h5-33', cat: 'title', kind: 'nounPhrase',
    text: 'Seasonal variability of evapotranspiration in semi-arid grasslands',
    visible: ['variability', 'evapotranspiration', 'grasslands'] },
  { id: 'h5-34', cat: 'title-gerund', kind: 'nonFinitePhrase',
    text: 'Estimating snow water equivalent from passive microwave observations',
    visible: ['snow', 'equivalent', 'microwave', 'observations'] },
  { id: 'h5-35', cat: 'subordinate-only', kind: 'subordinateClauseOnly',
    text: 'If the threshold is set too low',
    clauses: [] },
  { id: 'h5-36', cat: 'fragment', kind: 'fragment',
    text: 'which reduces the bias in coastal regions',
    visible: ['bias', 'coastal', 'regions'] },
  // ---- longer mixed sentences
  { id: 'h5-37', cat: 'long-mixed', kind: 'clause',
    text: 'When the soil is saturated, additional rainfall becomes surface runoff, which increases the risk of flash floods in steep catchments.',
    slots: { S: 'additional rainfall', V: 'becomes', C: 'surface runoff' }, clauses: [['saturated', 'adverbial'], ['increases', 'relative']], roles: [['increases', '節']] },
  { id: 'h5-38', cat: 'long-mixed', kind: 'clause',
    text: 'The lake model assimilates buoy temperatures every six hours and forecasts ice formation for the following week.',
    slots: { S: 'The lake model', V: 'assimilates', O: 'buoy temperatures' }, coord: [['assimilates', 'forecasts']] },
  { id: 'h5-39', cat: 'long-mixed', kind: 'clause',
    text: 'To reduce computational cost, the authors trained a smaller network, which they then distilled from the larger one.',
    slots: { S: 'the authors', V: 'trained', O: 'a smaller network' }, clauses: [['reduce', 'infinitive'], ['distilled', 'relative']] },
  { id: 'h5-40', cat: 'long-mixed', kind: 'clause',
    text: 'The results show that the hybrid model outperforms both baselines and that its advantage grows with forecast lead time.',
    slots: { S: 'The results', V: 'show' }, clauses: [['outperforms', 'nounClause'], ['grows', 'nounClause']], coord: [['outperforms', 'grows']] },
]
