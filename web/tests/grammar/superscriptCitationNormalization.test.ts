import { describe, expect, it } from 'vitest'
import { findSuperscriptCitations } from '../../src/features/grammar/domain/citationNormalization.ts'
import {
  normalizeSentenceForGrammarAnalysis,
  normalizeSentenceForReadingGuide,
  projectSentenceForGrammarAnalysis,
} from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { projectSentenceForLearningSupport } from '../../src/features/grammar/domain/llmInputProjection.ts'
import { projectAnalysisSpanToSourceHighlight } from '../../src/features/grammar/domain/sourceSentenceHighlight.ts'

// Superscript digits reach the editor only from the layout service, which writes "¹" for a digit
// PyMuPDF marks as superscript (raised and smaller); a plain digit is never read as a citation.
const removed = (s: string) => findSuperscriptCitations(s).map((c) => s.slice(c.start, c.end))

describe('superscript citations: removed from the analysis text', () => {
  it.each([
    ['one number after a word', 'Clouds mask many acquisitions⁴ in humid regions.', 'Clouds mask many acquisitions in humid regions.'],
    ['a square after punctuation (no exponent follows a comma)', 'In humid regions,² clouds persist.', 'In humid regions, clouds persist.'],
    ['two digits', 'as reported previously¹² for crops.', 'as reported previously for crops.'],
    ['a comma list', 'gap-filling methods¹,² are fast.', 'gap-filling methods are fast.'],
    ['a comma list with a space', 'gap-filling methods¹, ² are fast.', 'gap-filling methods are fast.'],
    ['a hyphen range', 'deep networks³-⁵ are slow.', 'deep networks are slow.'],
    ['an en dash range', 'deep networks³–⁵ are slow.', 'deep networks are slow.'],
    ['a superscript minus range', 'deep networks³⁻⁵ are slow.', 'deep networks are slow.'],
    ['a range and a list', 'several studies¹⁻³,⁷ agree.', 'several studies agree.'],
    ['after a full stop', 'The error was low.¹² The model is small.', 'The error was low. The model is small.'],
    ['after a comma', 'In humid regions,³ clouds persist.', 'In humid regions, clouds persist.'],
    ['before a comma', 'Clouds mask acquisitions⁴, and gaps remain.', 'Clouds mask acquisitions, and gaps remain.'],
    ['after "et al."', 'Smith et al.⁸ proposed a spline.', 'Smith et al. proposed a spline.'],
    ['a capitalised word', 'as in Landsat¹⁴ archives.', 'as in Landsat archives.'],
    ['after a mixed-case name', 'implemented in TensorFlow⁷⁰ and run.', 'implemented in TensorFlow and run.'],
    ['after a name with digits', 'sequences from Uniclust30³⁶ were used.', 'sequences from Uniclust30 were used.'],
    ['after an acronym', 'reported as GDT³³ scores.', 'reported as GDT scores.'],
    ['after a parenthesis of words', 'the Critical Assessment (CASP14)¹⁵, which grows.', 'the Critical Assessment (CASP14), which grows.'],
    ['after a closing quote', 'the ‘protein folding problem’⁸—has stood.', 'the ‘protein folding problem’—has stood.'],
    ['after a quote closing a sentence', 'it was called “unsolved.”⁹ Today it is not.', 'it was called “unsolved.” Today it is not.'],
    // a lone square after a name may be an exponent as well: "Lee²" stays (in doubt, keep)
    ['an author affiliation list', 'John Smith¹,⁴, Ann Lee² and Bo Kim¹', 'John Smith, Ann Lee² and Bo Kim.'],
    ['a list after an acronym', 'the NDVI¹,² products were used.', 'the NDVI products were used.'],
    ['at the end','This agrees with earlier work¹⁰', 'This agrees with earlier work.'], // the closing period is the pipeline's own,
  ])('%s', (_name, source, expected) => {
    expect(normalizeSentenceForGrammarAnalysis(source)).toBe(expected)
  })
})

describe('superscripts with a meaning: kept', () => {
  it.each([
    // exponents of acronyms and variables: no list of terms, general signals only
    ['an index squared', 'The NDVI² was computed for each parcel.'],
    ['a band squared', 'We used NIR² as a feature.'],
    ['a statistic squared', 'The SST² term dominates.'],
    ['an error squared', 'The RMSE² was reported.'],
    ['a difference (Greek letter in the word)', 'The ΔNDVI² increased.'],
    ['a mixed-case index squared', 'the ratio NIRv² was used.'],
    ['an index cubed', 'the NDVI³ term was used.'],
    ['an operator after the run', 'where NDVI² = 0.5 holds.'],
    ['operators on both sides', 'the sum NIR² + Red² is used.'],
    ['a word squared before a coordination', 'the sum of NIR² and red² is used.'],
    ['an operator before the word', 'the force ∝ distance² decays.'],
    ['a lone square after a word of prose', 'proportional to distance² in all cases.'],
    ['a lone cube after a word of prose', 'Clouds mask many acquisitions³ in humid regions.'],
    ['a word right after a number', 'an area of 100 pixels² was used.'],
    ['a one-digit run after a parenthesis of words', 'the Protein Data Bank (PDB)⁵, which grows.'],
    ['a division slash', 'clustered using MMseqs2/Linclust⁶³ again.'],
    ['an exponent of a number', 'The area is 10⁵ pixels.'],
    ['a power of a number', 'There are 2³ combinations.'],
    ['a variable exponent', 'The loss grows with x² for large errors.'],
    ['a statistic', 'The fit reached R² of 0.91.'],
    ['a Greek statistic', 'The χ² test was significant.'],
    ['a unit', 'The parcels cover 5 km² in total.'],
    ['a single-letter unit', 'an area of 200,000 m² was mapped.'],
    ['a negative unit exponent', 'speeds of 3 m s⁻¹ were measured.'],
    ['an unknown short unit after a number', 'yields of 5 ha² were counted.'],
    ['a unit joined to its number', 'an area of 5km² was mapped.'],
    ['a function power', 'the term sin² θ dominates.'],
    ['a function power before a symbol', 'the term sin²θ dominates.'],
    ['a charge (superscript plus)', 'Ca²⁺ ions were present.'],
    ['a charge (plain plus)', 'the Ca²+ ions were present.'],
    ['a charge (minus)', 'the SO₄²⁻ ions were present.'],
    ['an element symbol', 'the Fe³ state was observed.'],
    ['an isotope', 'the ¹⁴C content was measured.'],
    ['a two-letter acronym', 'the SD² was computed.'],
    ['a unit after a slash', 'a flux of 5 W/m² was measured.'],
    ['a known unit after a slash', 'a load of 3 N/mm² was applied.'],
    ['a bracketed expression', 'the value (x + 1)² was used.'],
    ['after a number and a full stop', 'the value was 5.² in total.'],
    ['a superscript followed by a letter', 'the value x²y was used.'],
    ['inside an inline LaTeX formula', 'the loss $x² + y²$ is convex.'],
    ['a squared statistic acronym', 'the RMSE² was reported.'],
    ['a power of a function in parentheses', 'the term (sin x)² dominates.'],
    ['a parenthesis of a symbol', 'the value (ab)² was used.'],
    ['a bracket of a symbol', 'the value [x]² was used.'],
    ['a Greek symbol after a hyphen', 'the lDDT-Cα² was used.'],
    ['a prime written as a quote', 'the value f’² was used.'],
    ['an identifier opening with a digit', 'the structure 6Y4F⁷⁷ was solved.'],
    ['a charge written with a hyphen', 'the CO3²- ions were present.'],
    ['a function name with digits', 'the value log10² was used.'],
    ['a unit in parentheses', 'the density (kg m)³ was used.'],
    ['plain digits (no PDF superscript evidence)','as reported previously12 for crops.'],
  ])('%s', (_name, source) => {
    expect(removed(source)).toEqual([])
    expect(normalizeSentenceForReadingGuide(source)).toBe(source)
  })
})

describe('superscript citations: source mapping', () => {
  const source = 'Clouds mask many acquisitions³⁻⁵, and the R² of the fit was high.¹²'

  it('is removed from the Stanza, Reading Guide and LLM texts alike', () => {
    expect(normalizeSentenceForGrammarAnalysis(source)).toBe('Clouds mask many acquisitions, and the R² of the fit was high.')
    expect(normalizeSentenceForReadingGuide(source)).toBe('Clouds mask many acquisitions, and the R² of the fit was high.')
    expect(projectSentenceForLearningSupport(source).text).toBe('Clouds mask many acquisitions, and the R² of the fit was high.')
  })

  it('records each removed run as a citation source range', () => {
    const p = projectSentenceForGrammarAnalysis(source)
    const at = source.indexOf('³⁻⁵')
    const end = source.indexOf('¹²')
    expect(p.removedSourceRanges).toEqual([
      { sourceStart: at, sourceEnd: at + 3, kind: 'citation' },
      { sourceStart: end, sourceEnd: end + 2, kind: 'citation' },
    ])
  })

  it('maps every analysis character back to its own source character', () => {
    const p = projectSentenceForGrammarAnalysis(source)
    p.sourceIndexOf.forEach((s, i) => {
      if (s !== null) expect(source[s]).toBe(p.text[i])
    })
    // a Tree span ending at the cited word highlights the word only
    const from = p.text.indexOf('many')
    const comma = p.text.indexOf(',')
    expect(projectAnalysisSpanToSourceHighlight(source, p, { start: from, end: comma }).activeRuns)
      .toEqual([{ start: source.indexOf('many'), end: source.indexOf('³') }])
    // a span across the citation highlights the source on both sides of it, the citation itself staying unhighlighted
    expect(projectAnalysisSpanToSourceHighlight(source, p, { start: from, end: p.text.indexOf(' and') + 4 }).activeRuns)
      .toEqual([{ start: source.indexOf('many'), end: source.indexOf('³') }, { start: source.indexOf(','), end: source.indexOf(' and') + 4 }])
  })

  it('goes together with bracketed citations', () => {
    expect(normalizeSentenceForGrammarAnalysis('Classical methods [1] and deep networks²,³ differ.')).toBe('Classical methods and deep networks differ.')
  })
})
