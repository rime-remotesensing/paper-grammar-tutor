/**
 * Phase 4 — parser comparison: NEW held-out academic sentences + the five known-issue sentences,
 * with a PROVISIONAL gold written by an AI annotator (not a human-verified gold) BEFORE any model of
 * the comparison was run on them. Fixed by sha256 in CRITERIA.md. Never tune rules on these.
 *
 * Conventions
 *  - Every word / span is in the ANALYSIS text (what the parser receives: the product's
 *    trimSentenceForAnalysis + projectSentenceForGrammarAnalysis; identical to `text` unless the
 *    sentence has mathematics, where the equation becomes MATH_EXPR).
 *  - deps: [dependent, head, relation] as words of the analysis text. "word#2" = 2nd occurrence.
 *    "a|b" = any of the alternatives is accepted (both for heads and for relations). Relations are
 *    compared on the UD base label (before ':'), e.g. nsubj:pass -> nsubj.
 *  - root: the head of the (first) sentence, alternatives with '|'.
 *  - spans: [labels, text] gold constituents (PTB-style labels; alternatives with '|').
 *    A span text with ' || ' lists alternative extents (genuine attachment ambiguity).
 *    Spans are compared ignoring punctuation tokens at either edge.
 *  - slots: the main clause's subject / object / complement as full phrases.
 *  - amb: the sentence has more than one reasonable reading (listed as alternatives).
 */
export interface Phase4Case {
  id: string
  cat: string
  kind: 'clause' | 'phrase' | 'title' | 'caption' | 'fragment' | 'multi'
  text: string
  sentences?: number
  root?: string
  deps?: [string, string, string][]
  spans?: [string, string][]
  slots?: { S?: string; O?: string; C?: string }
  amb?: string
}

export const PHASE4_NEW: Phase4Case[] = [
  // five patterns
  { id: 'n01', cat: 'pattern-SV', kind: 'clause', text: 'The proposed algorithm converges rapidly.', root: 'converges',
    deps: [['algorithm', 'converges', 'nsubj'], ['rapidly', 'converges', 'advmod']],
    spans: [['NP', 'The proposed algorithm'], ['VP', 'converges rapidly']], slots: { S: 'The proposed algorithm' } },
  { id: 'n02', cat: 'pattern-SVC', kind: 'clause', text: 'The resulting error remains small across all test sites.', root: 'remains',
    deps: [['error', 'remains', 'nsubj'], ['small', 'remains', 'xcomp'], ['sites', 'remains|small', 'obl']],
    spans: [['NP', 'The resulting error'], ['PP', 'across all test sites'], ['NP', 'all test sites']],
    slots: { S: 'The resulting error', C: 'small' }, amb: 'across-PP: remains or small' },
  { id: 'n03', cat: 'pattern-SVO', kind: 'clause', text: 'Our model reduces the computational cost of inference by a factor of two.', root: 'reduces',
    deps: [['model', 'reduces', 'nsubj'], ['cost', 'reduces', 'obj'], ['inference', 'cost', 'nmod'], ['factor', 'reduces', 'obl'], ['two', 'factor', 'nmod']],
    spans: [['NP', 'the computational cost of inference'], ['PP', 'of inference'], ['PP', 'by a factor of two']],
    slots: { S: 'Our model', O: 'the computational cost of inference' } },
  { id: 'n04', cat: 'pattern-SVOO', kind: 'clause', text: 'The reviewers gave the authors several useful suggestions.', root: 'gave',
    deps: [['reviewers', 'gave', 'nsubj'], ['authors', 'gave', 'iobj'], ['suggestions', 'gave', 'obj']],
    spans: [['NP', 'the authors'], ['NP', 'several useful suggestions']], slots: { S: 'The reviewers', O: 'several useful suggestions' } },
  { id: 'n05', cat: 'pattern-SVOC', kind: 'clause', text: 'These results make the proposed approach attractive for operational use.', root: 'make',
    deps: [['results', 'make', 'nsubj'], ['approach', 'make', 'obj'], ['attractive', 'make', 'xcomp'], ['use', 'attractive', 'obl']],
    spans: [['NP', 'the proposed approach'], ['PP', 'for operational use']], slots: { S: 'These results', O: 'the proposed approach' } },
  { id: 'n06', cat: 'pattern-SVC', kind: 'clause', text: 'The main limitation of this study is the small sample size.', root: 'size',
    deps: [['limitation', 'size', 'nsubj'], ['is', 'size', 'cop'], ['study', 'limitation', 'nmod'], ['sample', 'size', 'compound']],
    spans: [['NP', 'The main limitation of this study'], ['NP', 'the small sample size'], ['PP', 'of this study']],
    slots: { S: 'The main limitation of this study', C: 'the small sample size' } },
  // passive
  { id: 'n07', cat: 'passive', kind: 'clause', text: 'The samples were collected from three monitoring stations in 2019.', root: 'collected',
    deps: [['samples', 'collected', 'nsubj'], ['were', 'collected', 'aux'], ['stations', 'collected', 'obl'], ['2019', 'collected|stations', 'obl|nmod']],
    spans: [['PP', 'from three monitoring stations'], ['NP', 'three monitoring stations']], slots: { S: 'The samples' } },
  { id: 'n08', cat: 'passive', kind: 'clause', text: 'The parameters of the network are optimized by stochastic gradient descent.', root: 'optimized',
    deps: [['parameters', 'optimized', 'nsubj'], ['network', 'parameters', 'nmod'], ['descent', 'optimized', 'obl']],
    spans: [['NP', 'The parameters of the network'], ['PP', 'by stochastic gradient descent'], ['NP', 'stochastic gradient descent']],
    slots: { S: 'The parameters of the network' } },
  { id: 'n09', cat: 'passive', kind: 'clause', text: 'It has been shown that the estimator is unbiased under mild assumptions.', root: 'shown',
    deps: [['It', 'shown', 'expl|nsubj'], ['unbiased', 'shown', 'csubj|ccomp'], ['estimator', 'unbiased', 'nsubj'], ['assumptions', 'unbiased', 'obl']],
    spans: [['SBAR', 'that the estimator is unbiased under mild assumptions'], ['PP', 'under mild assumptions']] },
  // participial constructions
  { id: 'n10', cat: 'participle', kind: 'clause', text: 'Using a multi-scale encoder, the network captures both local and global features.', root: 'captures',
    deps: [['Using', 'captures', 'advcl'], ['encoder', 'Using', 'obj'], ['network', 'captures', 'nsubj'], ['features', 'captures', 'obj']],
    spans: [['S|VP', 'Using a multi-scale encoder'], ['NP', 'both local and global features']], slots: { S: 'the network', O: 'both local and global features' } },
  { id: 'n11', cat: 'participle', kind: 'clause', text: 'The model, trained on synthetic data, generalizes poorly to real images.', root: 'generalizes',
    deps: [['model', 'generalizes', 'nsubj'], ['trained', 'model', 'acl'], ['data', 'trained', 'obl'], ['images', 'generalizes', 'obl']],
    spans: [['VP', 'trained on synthetic data'], ['PP', 'to real images']], slots: { S: 'The model, trained on synthetic data' } },
  { id: 'n12', cat: 'participle', kind: 'clause', text: 'Compared with the baseline, the proposed method achieves higher accuracy.', root: 'achieves',
    deps: [['baseline', 'Compared|achieves', 'obl'], ['method', 'achieves', 'nsubj'], ['accuracy', 'achieves', 'obj']],
    spans: [['S|VP|PP', 'Compared with the baseline'], ['NP', 'higher accuracy']], slots: { S: 'the proposed method', O: 'higher accuracy' } },
  { id: 'n13', cat: 'participle', kind: 'clause', text: 'The temperature increased steadily, reaching a maximum at noon.', root: 'increased',
    deps: [['reaching', 'increased', 'advcl'], ['maximum', 'reaching', 'obj'], ['noon', 'reaching', 'obl']],
    spans: [['S|VP', 'reaching a maximum at noon']], slots: { S: 'The temperature' } },
  // gerunds
  { id: 'n14', cat: 'gerund', kind: 'clause', text: 'Removing outliers improves the stability of the estimates.', root: 'improves',
    deps: [['Removing', 'improves', 'csubj'], ['outliers', 'Removing', 'obj'], ['stability', 'improves', 'obj'], ['estimates', 'stability', 'nmod']],
    spans: [['S|VP', 'Removing outliers'], ['NP', 'the stability of the estimates']], slots: { S: 'Removing outliers', O: 'the stability of the estimates' } },
  { id: 'n15', cat: 'gerund', kind: 'clause', text: 'This study focuses on improving the efficiency of data collection.', root: 'focuses',
    deps: [['improving', 'focuses', 'advcl|obl|xcomp'], ['efficiency', 'improving', 'obj'], ['collection', 'efficiency', 'nmod'], ['data', 'collection', 'compound']],
    spans: [['PP', 'on improving the efficiency of data collection'], ['NP', 'the efficiency of data collection'], ['NP|NML', 'data collection']],
    slots: { S: 'This study' } },
  { id: 'n16', cat: 'gerund', kind: 'clause', text: 'The cost of labeling large datasets remains a major obstacle.', root: 'remains',
    deps: [['cost', 'remains', 'nsubj'], ['labeling', 'cost', 'acl'], ['datasets', 'labeling', 'obj'], ['obstacle', 'remains', 'xcomp|obj']],
    spans: [['NP', 'The cost of labeling large datasets'], ['PP', 'of labeling large datasets']], slots: { S: 'The cost of labeling large datasets' } },
  // infinitives
  { id: 'n17', cat: 'infinitive', kind: 'clause', text: 'We used cross-validation to select the regularization parameter.', root: 'used',
    deps: [['select', 'used', 'advcl|xcomp'], ['parameter', 'select', 'obj'], ['regularization', 'parameter', 'compound']],
    spans: [['S|VP', 'to select the regularization parameter'], ['NP', 'the regularization parameter']], slots: { S: 'We' } },
  { id: 'n18', cat: 'infinitive', kind: 'clause', text: 'The goal of this work is to estimate soil moisture from radar data.', root: 'estimate|is',
    deps: [['moisture', 'estimate', 'obj'], ['data', 'estimate', 'obl'], ['work', 'goal', 'nmod']],
    spans: [['S|VP', 'to estimate soil moisture from radar data'], ['NP|NML', 'soil moisture'], ['NP', 'The goal of this work']],
    slots: { S: 'The goal of this work', C: 'to estimate soil moisture from radar data' } },
  { id: 'n19', cat: 'infinitive', kind: 'clause', text: 'Further experiments are needed to confirm this hypothesis.', root: 'needed',
    deps: [['experiments', 'needed', 'nsubj'], ['confirm', 'needed', 'advcl|xcomp'], ['hypothesis', 'confirm', 'obj']],
    spans: [['S|VP', 'to confirm this hypothesis']], slots: { S: 'Further experiments' } },
  // relative clauses
  { id: 'n20', cat: 'relative', kind: 'clause', text: 'The sensors that failed during the campaign were replaced.', root: 'replaced',
    deps: [['sensors', 'replaced', 'nsubj'], ['failed', 'sensors', 'acl'], ['campaign', 'failed', 'obl']],
    spans: [['SBAR', 'that failed during the campaign'], ['NP', 'The sensors that failed during the campaign']],
    slots: { S: 'The sensors that failed during the campaign' } },
  { id: 'n21', cat: 'relative', kind: 'clause', text: 'We propose a framework in which uncertainty is propagated explicitly.', root: 'propose',
    deps: [['framework', 'propose', 'obj'], ['propagated', 'framework', 'acl'], ['which', 'propagated', 'obl'], ['uncertainty', 'propagated', 'nsubj']],
    spans: [['SBAR', 'in which uncertainty is propagated explicitly'], ['NP', 'a framework in which uncertainty is propagated explicitly']],
    slots: { S: 'We', O: 'a framework in which uncertainty is propagated explicitly' } },
  { id: 'n22', cat: 'relative', kind: 'clause', text: 'The region where the fires occurred is dominated by shrubland.', root: 'dominated',
    deps: [['region', 'dominated', 'nsubj'], ['occurred', 'region', 'acl'], ['fires', 'occurred', 'nsubj'], ['shrubland', 'dominated', 'obl']],
    spans: [['SBAR', 'where the fires occurred'], ['NP', 'The region where the fires occurred'], ['PP', 'by shrubland']],
    slots: { S: 'The region where the fires occurred' } },
  { id: 'n23', cat: 'relative', kind: 'clause', text: 'Pixels whose values exceed the threshold are labeled as burned.', root: 'labeled',
    deps: [['Pixels', 'labeled', 'nsubj'], ['exceed', 'Pixels', 'acl'], ['values', 'exceed', 'nsubj'], ['threshold', 'exceed', 'obj'], ['burned', 'labeled', 'xcomp|obl|advcl']],
    spans: [['SBAR', 'whose values exceed the threshold'], ['NP', 'Pixels whose values exceed the threshold']],
    slots: { S: 'Pixels whose values exceed the threshold' } },
  // subordinate clauses
  { id: 'n24', cat: 'subordinate', kind: 'clause', text: 'Although the dataset is small, the results are consistent with previous studies.', root: 'consistent',
    deps: [['small', 'consistent', 'advcl'], ['Although', 'small', 'mark'], ['results', 'consistent', 'nsubj'], ['studies', 'consistent', 'obl']],
    spans: [['SBAR', 'Although the dataset is small'], ['PP', 'with previous studies']], slots: { S: 'the results', C: 'consistent with previous studies' } },
  { id: 'n25', cat: 'subordinate', kind: 'clause', text: 'If the noise level is high, the algorithm may fail to converge.', root: 'fail',
    deps: [['high', 'fail', 'advcl'], ['level', 'high', 'nsubj'], ['algorithm', 'fail', 'nsubj'], ['converge', 'fail', 'xcomp']],
    spans: [['SBAR', 'If the noise level is high'], ['S|VP', 'to converge']], slots: { S: 'the algorithm' } },
  { id: 'n26', cat: 'subordinate', kind: 'clause', text: 'We found that the error decreases as the sample size increases.', root: 'found',
    deps: [['decreases', 'found', 'ccomp'], ['error', 'decreases', 'nsubj'], ['increases', 'decreases|found', 'advcl'], ['size', 'increases', 'nsubj']],
    spans: [['SBAR', 'that the error decreases as the sample size increases'], ['SBAR', 'as the sample size increases'], ['NP', 'the sample size']],
    slots: { S: 'We', O: 'that the error decreases as the sample size increases' }, amb: 'as-clause: decreases (preferred) or found' },
  { id: 'n27', cat: 'subordinate', kind: 'clause', text: 'Because the images were acquired at night, cloud detection was difficult.', root: 'difficult',
    deps: [['acquired', 'difficult', 'advcl'], ['images', 'acquired', 'nsubj'], ['detection', 'difficult', 'nsubj']],
    spans: [['SBAR', 'Because the images were acquired at night'], ['NP', 'cloud detection']], slots: { S: 'cloud detection', C: 'difficult' } },
  // coordination
  { id: 'n28', cat: 'coordination', kind: 'clause', text: 'The method is simple, fast, and robust to noise.', root: 'simple',
    deps: [['method', 'simple', 'nsubj'], ['fast', 'simple', 'conj'], ['robust', 'simple', 'conj'], ['noise', 'robust', 'obl']],
    spans: [['ADJP|UCP', 'simple, fast, and robust to noise'], ['PP', 'to noise']], slots: { S: 'The method', C: 'simple, fast, and robust to noise' } },
  { id: 'n29', cat: 'coordination', kind: 'clause', text: 'We collected the data in 2020 and analyzed them in 2021.', root: 'collected',
    deps: [['analyzed', 'collected', 'conj'], ['them', 'analyzed', 'obj'], ['data', 'collected', 'obj'], ['2021', 'analyzed', 'obl']],
    spans: [['VP', 'collected the data in 2020 and analyzed them in 2021'], ['VP', 'analyzed them in 2021']], slots: { S: 'We', O: 'the data' } },
  { id: 'n30', cat: 'coordination', kind: 'clause', text: 'Precision, recall, and F1 score were computed for each class.', root: 'computed',
    deps: [['Precision', 'computed', 'nsubj'], ['recall', 'Precision', 'conj'], ['score', 'Precision', 'conj'], ['class', 'computed', 'obl']],
    spans: [['NP', 'Precision, recall, and F1 score'], ['PP', 'for each class']], slots: { S: 'Precision, recall, and F1 score' } },
  { id: 'n31', cat: 'coordination', kind: 'clause', text: 'The model performs well on clean data but degrades on noisy inputs.', root: 'performs',
    deps: [['degrades', 'performs', 'conj'], ['inputs', 'degrades', 'obl'], ['data', 'performs', 'obl']],
    spans: [['VP', 'degrades on noisy inputs'], ['PP', 'on clean data']], slots: { S: 'The model' } },
  // compound nouns
  { id: 'n32', cat: 'compound', kind: 'clause', text: 'The land surface temperature retrieval algorithm was validated against in situ measurements.', root: 'validated',
    deps: [['algorithm', 'validated', 'nsubj'], ['retrieval', 'algorithm', 'compound'], ['measurements', 'validated', 'obl']],
    spans: [['NP', 'The land surface temperature retrieval algorithm'], ['PP', 'against in situ measurements']],
    slots: { S: 'The land surface temperature retrieval algorithm' } },
  { id: 'n33', cat: 'compound', kind: 'clause', text: 'Deep convolutional neural networks achieve state-of-the-art performance in image segmentation.', root: 'achieve',
    deps: [['networks', 'achieve', 'nsubj'], ['performance', 'achieve', 'obj'], ['segmentation', 'achieve|performance', 'obl|nmod']],
    spans: [['NP', 'Deep convolutional neural networks'], ['PP', 'in image segmentation'], ['NP|NML', 'image segmentation']],
    slots: { S: 'Deep convolutional neural networks' }, amb: 'in-PP: achieve or performance' },
  { id: 'n34', cat: 'compound', kind: 'clause', text: 'Burn severity maps were derived from the differenced normalized burn ratio.', root: 'derived',
    deps: [['maps', 'derived', 'nsubj'], ['ratio', 'derived', 'obl']],
    spans: [['NP', 'Burn severity maps'], ['NP', 'the differenced normalized burn ratio'], ['PP', 'from the differenced normalized burn ratio']],
    slots: { S: 'Burn severity maps' } },
  // prepositional phrases
  { id: 'n35', cat: 'pp', kind: 'clause', text: 'The distribution of particle sizes in the sample was measured with a laser analyzer.', root: 'measured',
    deps: [['distribution', 'measured', 'nsubj'], ['sizes', 'distribution', 'nmod'], ['sample', 'distribution|sizes', 'nmod'], ['analyzer', 'measured', 'obl']],
    spans: [['NP', 'The distribution of particle sizes in the sample'], ['PP', 'with a laser analyzer']],
    slots: { S: 'The distribution of particle sizes in the sample' }, amb: 'in-PP: distribution or sizes' },
  { id: 'n36', cat: 'pp', kind: 'clause', text: 'Under these conditions, the reaction proceeds without a catalyst.', root: 'proceeds',
    deps: [['conditions', 'proceeds', 'obl'], ['catalyst', 'proceeds', 'obl'], ['reaction', 'proceeds', 'nsubj']],
    spans: [['PP', 'Under these conditions'], ['PP', 'without a catalyst']], slots: { S: 'the reaction' } },
  { id: 'n37', cat: 'pp', kind: 'clause', text: 'In contrast to previous approaches, our method does not require labeled data.', root: 'require',
    deps: [['approaches', 'require|contrast', 'obl|nmod'], ['data', 'require', 'obj'], ['method', 'require', 'nsubj']],
    spans: [['PP', 'In contrast to previous approaches'], ['NP', 'labeled data']], slots: { S: 'our method', O: 'labeled data' } },
  // ambiguous attachment
  { id: 'n38', cat: 'ambiguous', kind: 'clause', text: 'We observed the patterns with a high-resolution microscope.', root: 'observed',
    deps: [['patterns', 'observed', 'obj'], ['microscope', 'observed|patterns', 'obl|nmod']],
    spans: [['NP', 'the patterns || the patterns with a high-resolution microscope']],
    slots: { S: 'We', O: 'the patterns || the patterns with a high-resolution microscope' }, amb: 'instrument (observed, preferred) or patterns' },
  { id: 'n39', cat: 'ambiguous', kind: 'clause', text: 'The study examined the effect of temperature on growth rates.', root: 'examined',
    deps: [['effect', 'examined', 'obj'], ['temperature', 'effect', 'nmod'], ['rates', 'effect|examined', 'nmod|obl']],
    spans: [['NP', 'the effect of temperature on growth rates || the effect of temperature']],
    slots: { S: 'The study', O: 'the effect of temperature on growth rates || the effect of temperature' }, amb: 'on-PP: effect (preferred) or examined' },
  { id: 'n40', cat: 'ambiguous', kind: 'clause', text: 'Researchers analyzed images of forests taken after the fire.', root: 'analyzed',
    deps: [['images', 'analyzed', 'obj'], ['forests', 'images', 'nmod'], ['taken', 'images|forests', 'acl']],
    spans: [['VP', 'taken after the fire']],
    slots: { S: 'Researchers', O: 'images of forests taken after the fire' }, amb: 'taken: images (preferred) or forests' },
  // titles
  { id: 'n41', cat: 'title', kind: 'title', text: 'Deep Learning for Burned Area Mapping from Multispectral Satellite Imagery', root: 'Learning',
    deps: [['Mapping', 'Learning', 'nmod'], ['Imagery', 'Mapping|Learning', 'nmod']],
    spans: [['PP', 'for Burned Area Mapping from Multispectral Satellite Imagery || for Burned Area Mapping'], ['NP|NML', 'Burned Area Mapping']],
    amb: 'from-PP: Mapping or Learning' },
  { id: 'n42', cat: 'title', kind: 'title', text: 'A Comparative Study of Interpolation Methods for Precipitation Data', root: 'Study',
    deps: [['Methods', 'Study', 'nmod'], ['Data', 'Methods|Study', 'nmod']],
    spans: [['PP', 'of Interpolation Methods for Precipitation Data || of Interpolation Methods']], amb: 'for-PP: Methods or Study' },
  { id: 'n43', cat: 'title', kind: 'title', text: 'Towards Robust and Interpretable Models: A Survey', root: 'Models|Survey',
    deps: [['Interpretable', 'Robust', 'conj'], ['Robust', 'Models', 'amod']],
    spans: [['ADJP', 'Robust and Interpretable'], ['NP', 'A Survey']] },
  // figure / table captions
  { id: 'n44', cat: 'caption', kind: 'caption', text: 'Figure 3. Comparison of the predicted and observed values for the test set.', root: 'Figure|Comparison',
    deps: [['values', 'Comparison', 'nmod'], ['observed', 'predicted', 'conj'], ['set', 'Comparison|values', 'nmod']],
    spans: [['NP', 'the predicted and observed values || the predicted and observed values for the test set']] },
  { id: 'n45', cat: 'caption', kind: 'caption', text: 'Table 2: Accuracy of each classifier on the validation set', root: 'Table|Accuracy',
    deps: [['classifier', 'Accuracy', 'nmod'], ['set', 'Accuracy|classifier', 'nmod']],
    spans: [['NP', 'Accuracy of each classifier on the validation set']] },
  { id: 'n46', cat: 'caption', kind: 'caption', text: 'Fig. 5 Spatial distribution of the estimated burned area in 2023', root: 'Fig.|distribution',
    deps: [['area', 'distribution', 'nmod'], ['2023', 'distribution|area|estimated|burned', 'nmod|obl']],
    spans: [['NP', 'the estimated burned area || the estimated burned area in 2023'], ['PP', 'in 2023']] },
  // mathematics (analysis text: the product projects the equation to MATH_EXPR)
  { id: 'n47', cat: 'math', kind: 'clause', text: 'The loss is minimized when α = 0.5 and β is small.', root: 'minimized',
    deps: [['loss', 'minimized', 'nsubj'], ['small', 'minimized|MATH_EXPR', 'advcl|conj']],
    spans: [['SBAR', 'when MATH_EXPR and β is small']], slots: { S: 'The loss' }, amb: 'the projected equation is a proposition coordinated with a clause' },
  { id: 'n48', cat: 'math', kind: 'clause', text: 'We define the residual as r = y − ŷ, where ŷ denotes the predicted value.', root: 'define',
    deps: [['residual', 'define', 'obj'], ['MATH_EXPR', 'define|residual', 'obl|xcomp|nmod'], ['value', 'denotes', 'obj']],
    spans: [['SBAR', 'where ŷ denotes the predicted value'], ['NP', 'the predicted value']], slots: { S: 'We', O: 'the residual' },
    amb: 'where-clause: MATH_EXPR or define' },
  { id: 'n49', cat: 'math', kind: 'clause', text: 'Equation (4) shows that the variance decreases with n.', root: 'shows',
    deps: [['Equation', 'shows', 'nsubj'], ['decreases', 'shows', 'ccomp'], ['n', 'decreases', 'obl']],
    spans: [['SBAR', 'that the variance decreases with n']], slots: { O: 'that the variance decreases with n' } },
  // incomplete input
  { id: 'n50', cat: 'fragment', kind: 'fragment', text: 'the effect of the proposed method on', root: 'effect', deps: [['method', 'effect', 'nmod']] },
  { id: 'n51', cat: 'fragment', kind: 'fragment', text: 'which was not observed in the previous experiments', root: 'observed',
    deps: [['experiments', 'observed', 'obl'], ['which', 'observed', 'nsubj']], spans: [['PP', 'in the previous experiments']] },
  { id: 'n52', cat: 'fragment', kind: 'fragment', text: 'and therefore cannot be applied directly', root: 'applied', deps: [['directly', 'applied', 'advmod']] },
  // long sentences
  { id: 'n53', cat: 'long', kind: 'clause',
    text: 'Although several studies have reported that vegetation recovery after wildfires depends strongly on pre-fire conditions, few of them have quantified how the timing of the first post-fire rainfall, which varies considerably between years, influences the rate at which canopy cover returns to its original level.',
    root: 'quantified',
    deps: [['reported', 'quantified', 'advcl'], ['depends', 'reported', 'ccomp'], ['few', 'quantified', 'nsubj'], ['influences', 'quantified', 'ccomp'],
      ['timing', 'influences', 'nsubj'], ['varies', 'rainfall', 'acl'], ['rate', 'influences', 'obj'], ['returns', 'rate', 'acl'], ['level', 'returns', 'obl']],
    spans: [['SBAR', 'Although several studies have reported that vegetation recovery after wildfires depends strongly on pre-fire conditions'],
      ['SBAR', 'which varies considerably between years'], ['NP', 'the rate at which canopy cover returns to its original level'],
      ['SBAR', 'how the timing of the first post-fire rainfall, which varies considerably between years, influences the rate at which canopy cover returns to its original level']],
    slots: { S: 'few of them', O: 'how the timing of the first post-fire rainfall, which varies considerably between years, influences the rate at which canopy cover returns to its original level' } },
  { id: 'n54', cat: 'long', kind: 'clause',
    text: 'The proposed framework, which combines a physically based radiative transfer model with a data-driven correction trained on field observations collected over three growing seasons, reduces the retrieval error by nearly half while keeping the computational cost low enough for near-real-time applications.',
    root: 'reduces',
    deps: [['framework', 'reduces', 'nsubj'], ['combines', 'framework', 'acl'], ['model', 'combines', 'obj'], ['correction', 'combines', 'obl'],
      ['trained', 'correction', 'acl'], ['observations', 'trained', 'obl'], ['collected', 'observations', 'acl'], ['error', 'reduces', 'obj'],
      ['keeping', 'reduces', 'advcl'], ['cost', 'keeping', 'obj']],
    spans: [['SBAR', 'which combines a physically based radiative transfer model with a data-driven correction trained on field observations collected over three growing seasons'],
      ['VP', 'trained on field observations collected over three growing seasons'], ['NP', 'the retrieval error']],
    slots: { S: 'The proposed framework, which combines a physically based radiative transfer model with a data-driven correction trained on field observations collected over three growing seasons', O: 'the retrieval error' } },
  // PDF-derived multiple sentences
  { id: 'n55', cat: 'multi', kind: 'multi', text: 'The results are summarized in Table 3. As shown, the ensemble model outperforms all single models.', sentences: 2, root: 'summarized',
    deps: [['results', 'summarized', 'nsubj'], ['model', 'outperforms', 'nsubj'], ['models', 'outperforms', 'obj']] },
  { id: 'n56', cat: 'multi', kind: 'multi', text: 'Data were collected in 2018 (see Section 2.1). Missing values were removed prior to analysis.', sentences: 2, root: 'collected',
    deps: [['Data', 'collected', 'nsubj'], ['values', 'removed', 'nsubj']] },
  { id: 'n57', cat: 'multi', kind: 'multi', text: 'Similar trends were reported by Smith et al. (2019). However, these studies did not consider seasonal effects.', sentences: 2, root: 'reported',
    deps: [['trends', 'reported', 'nsubj'], ['studies', 'consider', 'nsubj'], ['effects', 'consider', 'obj']] },
]

/** The five sentences reported as known problems (section 10 of the Phase 4 instruction). */
export const PHASE4_KNOWN: Phase4Case[] = [
  { id: 'k1', cat: 'known', kind: 'clause', text: 'We set λ = 0.01 to prevent overfitting during model training.', root: 'set',
    deps: [['MATH_EXPR', 'set', 'obj'], ['prevent', 'set', 'advcl|xcomp'], ['overfitting', 'prevent', 'obj'], ['training', 'prevent|overfitting', 'obl|nmod']],
    spans: [['S|VP', 'to prevent overfitting during model training'], ['PP', 'during model training'], ['NP|NML', 'model training']],
    slots: { S: 'We', O: 'MATH_EXPR' }, amb: 'during-PP: prevent or overfitting' },
  { id: 'k2', cat: 'known', kind: 'clause', text: 'The method, offering improved spatial accuracy, is limited by the availability of training data.', root: 'limited',
    deps: [['method', 'limited', 'nsubj'], ['offering', 'method|limited', 'acl|advcl'], ['accuracy', 'offering', 'obj'], ['availability', 'limited', 'obl'], ['data', 'availability', 'nmod']],
    spans: [['VP|S', 'offering improved spatial accuracy'], ['PP', 'by the availability of training data']],
    slots: { S: 'The method || The method, offering improved spatial accuracy' }, amb: 'offering: method (acl) or limited (advcl)' },
  { id: 'k3', cat: 'known', kind: 'clause', text: 'As the number of observations increases, the normalized score gradually approaches unity.', root: 'approaches',
    deps: [['increases', 'approaches', 'advcl'], ['number', 'increases', 'nsubj'], ['score', 'approaches', 'nsubj'], ['unity', 'approaches', 'obj']],
    spans: [['SBAR', 'As the number of observations increases'], ['NP', 'the number of observations']], slots: { S: 'the normalized score', O: 'unity' } },
  { id: 'k4', cat: 'known', kind: 'clause', text: 'Ensemble learning improves the robustness of burned area mapping by combining multiple prediction models.', root: 'improves',
    deps: [['learning', 'improves', 'nsubj'], ['robustness', 'improves', 'obj'], ['mapping', 'robustness', 'nmod'], ['combining', 'improves', 'advcl'], ['models', 'combining', 'obj']],
    spans: [['NP|NML', 'burned area mapping'], ['PP', 'by combining multiple prediction models'], ['NP', 'multiple prediction models'], ['NP', 'the robustness of burned area mapping']],
    slots: { S: 'Ensemble learning', O: 'the robustness of burned area mapping' } },
  { id: 'k5', cat: 'known', kind: 'phrase', text: 'Under different environmental conditions.', root: 'conditions',
    deps: [['Under', 'conditions', 'case'], ['different', 'conditions', 'amod']],
    spans: [['PP', 'Under different environmental conditions'], ['NP', 'different environmental conditions']] },
]
