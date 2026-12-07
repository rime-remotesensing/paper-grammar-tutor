import { describe, expect, it } from 'vitest'
import {
  normalizeSentenceForGrammarAnalysis,
  normalizeSentenceForReadingGuide,
  projectSentenceForGrammarAnalysis,
  projectSentenceForReadingGuide,
} from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import {
  collapseInternalSpaces,
  projectionFromSource,
  removeMatches,
  renderAnalysisRangeAsSource,
  replaceRangeWithSynthetic,
  syntheticRangeRelation,
  trimProjection,
  truncateProjection,
  type Projection,
} from '../../src/features/grammar/domain/textProjection.ts'
import { restoreTextForRange } from '../../src/features/grammar/domain/mathRunPresentation.ts'
import { projectAnalysisSpanToSourceHighlight } from '../../src/features/grammar/domain/sourceSentenceHighlight.ts'
import { checkSpanGrounding } from '../../src/features/grammar/domain/syntaxGrounding.ts'
import { groundVocabularyForDisplay } from '../../src/features/grammar/domain/vocabularyPresentation.ts'
import { prepareExpressionsForDisplay } from '../../src/features/grammar/domain/expressionPresentation.ts'
import { convertCodePointOffsetsToUtf16 } from '../../src/features/grammar/domain/stanzaSyntaxClient.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'

/**
 * Phase 2A — normalization keeps an exact, positional analysis<->source correspondence through
 * every step; display equations become a recorded analysis surrogate; nothing is restored or
 * detected by searching for a placeholder's spelling.
 */

/** Invariants every projection must satisfy (used as a property check over many inputs). */
function expectProjectionInvariants(source: string, p: Projection) {
  expect(p.sourceIndexOf.length).toBe(p.text.length)
  p.sourceIndexOf.forEach((idx, i) => {
    if (idx !== null) expect(p.text[i]).toBe(source[idx] === '\t' ? ' ' : source[idx])
  })
  const ranges = p.syntheticRunSourceRanges ?? []
  for (let k = 0; k < ranges.length; k++) {
    const r = ranges[k]!
    expect(r.analysisEnd).toBeGreaterThan(r.analysisStart)
    expect(r.sourceEnd).toBeGreaterThan(r.sourceStart)
    for (let i = r.analysisStart; i < r.analysisEnd; i++) expect(p.sourceIndexOf[i]).toBeNull()
    if (k > 0) expect(r.analysisStart).toBeGreaterThanOrEqual(ranges[k - 1]!.analysisEnd)
    const synthetic = p.text.slice(r.analysisStart, r.analysisEnd)
    if (r.kind === 'math-run') expect(synthetic).toBe('MATH_EXPR')
    if (r.kind === 'equation-surrogate') {
      expect(synthetic).toBe('the formula')
      expect(source.slice(r.sourceStart, r.sourceEnd)).toMatch(/^\[式(?:\s*\(\d{1,3}\))?\](?:\s+\[式(?:\s*\(\d{1,3}\))?\])*$/)
    }
  }
  // no source character is both copied and inside a recorded range
  const covered = new Set(p.sourceIndexOf.filter((i): i is number => i !== null))
  for (const r of ranges) for (let i = r.sourceStart; i < r.sourceEnd; i++) expect(covered.has(i)).toBe(false)
}

const VARIED_SOURCES = [
  'The weighting term in [式 (7)] controls the contribution of spatial neighbors.',
  'The normalized score, defined by [式 (3)], approaches unity under ideal conditions.',
  'The adjusted throughput, given by [式 (2)], exceeds the baseline capacity.',
  '[式 (3)] gives the posterior distribution of the regression coefficients.',
  'We minimize [式 (4)] with respect to the weights.',
  'The resulting estimator is [式 (5)].',
  'The loss is defined as follows: [式 (1)] [式 (2)] where n is the sample size.',
  'We set λ = 0.1 and use [式 (6)], where t = 2 holds [9].',
  'The formula of Smith (Smith, 2020) is simple, as shown by [式 (2)] (see [3]).',
  'Random forests (Breiman, 2001) and gradient boosting [7] were compared against [式].',
  'The loss is given by [式 (4)]. Then we optimize it.',
  'α-stable noise with σ = 0.2 affects the model’s near-infrared response  [1]–[3], [9].',
  'We define 𝑥 as the input and minimize the formula [式 (8)].',
]

describe('Phase 2A — projection invariants hold through every normalization step', () => {
  for (const source of VARIED_SOURCES) {
    it(`grammar and ReadingGuide projections: ${source.slice(0, 60)}`, () => {
      expectProjectionInvariants(source, projectSentenceForGrammarAnalysis(source))
      expectProjectionInvariants(source, projectSentenceForReadingGuide(source))
      // the string forms are literally the projection texts
      expect(normalizeSentenceForGrammarAnalysis(source)).toBe(projectSentenceForGrammarAnalysis(source).text)
      expect(normalizeSentenceForReadingGuide(source)).toBe(projectSentenceForReadingGuide(source).text)
    })
  }

  it('every primitive re-indexes ranges recorded earlier (they no longer go stale)', () => {
    const source = 'a  b k = 1 c  [9] d m = 2 e'
    let p = projectionFromSource(source)
    p = replaceRangeWithSynthetic(p, source.indexOf('m = 2'), source.indexOf('m = 2') + 5, 'MATH_EXPR')
    p = replaceRangeWithSynthetic(p, source.indexOf('k = 1'), source.indexOf('k = 1') + 5, 'MATH_EXPR') // earlier in the text: shifts the first range
    p = removeMatches(p, /\s+\[9\]/g, 'citation')
    p = collapseInternalSpaces(p)
    p = trimProjection(p)
    expectProjectionInvariants(source, p)
    expect(p.text).toBe('a b MATH_EXPR c d MATH_EXPR e')
    expect(p.syntheticRunSourceRanges!.map((r) => source.slice(r.sourceStart, r.sourceEnd))).toEqual(['k = 1', 'm = 2'])
    // the citation pattern consumes BOTH preceding spaces
    expect(p.removedSourceRanges).toEqual([{ sourceStart: source.indexOf('  [9]'), sourceEnd: source.indexOf('  [9]') + 5, kind: 'citation' }])
  })

  it('truncation drops ranges it cuts off and records the cut-off source', () => {
    const source = 'x k = 1 y. Next m = 2 z.'
    let p = projectionFromSource(source)
    p = replaceRangeWithSynthetic(p, 2, 7, 'MATH_EXPR')
    p = replaceRangeWithSynthetic(p, source.indexOf('m = 2'), source.indexOf('m = 2') + 5, 'MATH_EXPR')
    const cut = truncateProjection(p, p.text.indexOf(' Next'), 'after-sentence-boundary')
    expect(cut.text).toBe('x MATH_EXPR y.')
    expect(cut.syntheticRunSourceRanges).toHaveLength(1)
    expect(cut.removedSourceRanges).toContainEqual({ sourceStart: source.indexOf('m = 2'), sourceEnd: source.indexOf('m = 2') + 5, kind: 'after-sentence-boundary' })
  })
})

describe('Phase 2A — H1/H2/H3 normalization', () => {
  it('H1: the display-equation surrogate records the source range of the equation it replaces', () => {
    const source = 'The weighting term in [式 (7)] controls the contribution of spatial neighbors.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('The weighting term in the formula controls the contribution of spatial neighbors.')
    expect(p.syntheticRunSourceRanges).toEqual([
      { analysisStart: 22, analysisEnd: 33, sourceStart: 22, sourceEnd: 29, kind: 'equation-surrogate' },
    ])
    expect(renderAnalysisRangeAsSource(p, source, 0, p.text.indexOf(' controls'))).toBe('The weighting term in [式 (7)]')
  })

  it('H2: a comma, semicolon or colon after an equation never ends the sentence', () => {
    for (const [source, expected] of [
      ['The normalized score, defined by [式 (3)], approaches unity under ideal conditions.', 'The normalized score, defined by the formula, approaches unity under ideal conditions.'],
      ['The bound holds for [式 (2)]; it is tight in practice.', 'The bound holds for the formula; it is tight in practice.'],
      ['The update reads [式 (5)]: Each step is cheap.', 'The update reads the formula: Each step is cheap.'],
      ['The term (see [式 (4)]), Smith argued, is small.', 'The term (see the formula), Smith argued, is small.'],
    ] as const) {
      const p = projectSentenceForGrammarAnalysis(source)
      expect(p.text).toBe(expected)
      expect(p.removedSourceRanges ?? []).toEqual([])
    }
  })

  it('H2: an equation followed by a new capitalized sentence still ends the analysed sentence, keeping the source period and recording the rest', () => {
    const source = 'The loss is given by [式 (4)]. Then we optimize it.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('The loss is given by the formula.')
    expect(p.sourceIndexOf[p.text.length - 1]).toBe(source.indexOf('.'))
    expect(p.removedSourceRanges).toEqual([{ sourceStart: source.indexOf(' Then'), sourceEnd: source.length, kind: 'after-sentence-boundary' }])
  })

  it('H3: an equation in subject, object and complement position stays in the clause', () => {
    expect(normalizeSentenceForGrammarAnalysis('[式 (3)] gives the posterior distribution.')).toBe('the formula gives the posterior distribution.')
    expect(normalizeSentenceForGrammarAnalysis('We minimize [式 (4)] with respect to the weights.')).toBe('We minimize the formula with respect to the weights.')
    expect(normalizeSentenceForGrammarAnalysis('The resulting estimator is [式 (5)].')).toBe('The resulting estimator is the formula.')
  })

  it('adjacent display equations (one display block) become ONE surrogate mapped to the whole block', () => {
    const source = 'The loss is defined as follows: [式 (1)] [式 (2)] where n is the sample size.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('The loss is defined as follows: the formula where n is the sample size.')
    const r = p.syntheticRunSourceRanges!.find((x) => x.kind === 'equation-surrogate')!
    expect(source.slice(r.sourceStart, r.sourceEnd)).toBe('[式 (1)] [式 (2)]')
  })

  it('the same equation number appearing twice is mapped to each of its own occurrences', () => {
    const source = 'Using [式 (2)] we derive the bound, and [式 (2)] also gives the rate.'
    const p = projectSentenceForGrammarAnalysis(source)
    const ranges = p.syntheticRunSourceRanges!
    expect(ranges.map((r) => r.sourceStart)).toEqual([source.indexOf('[式'), source.lastIndexOf('[式')])
  })

  it('equation references in prose ("Eq. (3)", "Equation 3") are ordinary source text, not equations', () => {
    const source = 'As shown in Eq. (3) and Equation 4, the loss decreases.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe(source)
    expect(p.syntheticRunSourceRanges ?? []).toEqual([])
  })
})

describe('Phase 2A — positional restoration never searches for placeholder spellings', () => {
  it('a source sentence that itself contains "the formula" keeps it, and only the real equation is restored', () => {
    const source = 'We minimize the formula [式 (8)] and report the formula error.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('We minimize the formula the formula and report the formula error.')
    expect(renderAnalysisRangeAsSource(p, source, 0, p.text.length)).toBe('We minimize the formula [式 (8)] and report the formula error.')
    // an element made of the SOURCE "the formula" is ordinary source text
    const first = p.text.indexOf('the formula')
    expect(syntheticRangeRelation(p, first, first + 11)).toBe('none')
    expect(restoreTextForRange('the formula', first, first + 11, p, source)).toBe('the formula')
  })

  it('a source sentence that itself contains "MATH_EXPR" keeps it; only the shielded run is restored', () => {
    const source = 'The token MATH_EXPR denotes λ = 0.1 in our code.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('The token MATH_EXPR denotes MATH_EXPR in our code.')
    const end = p.text.indexOf(' in our')
    expect(restoreTextForRange(p.text.slice(0, end), 0, end, p, source)).toBe('The token MATH_EXPR denotes λ = 0.1')
  })

  it('a range cutting through a synthetic run has no faithful rendering', () => {
    const source = 'The weighting term in [式 (7)] controls neighbors.'
    const p = projectSentenceForGrammarAnalysis(source)
    const formula = p.text.indexOf('formula')
    expect(syntheticRangeRelation(p, 0, formula)).toBe('partial')
    expect(renderAnalysisRangeAsSource(p, source, 0, formula)).toBeNull()
    expect(syntheticRangeRelation(p, formula, formula + 'formula'.length)).toBe('inside')
  })

  it('pure synthetic characters (an appended period) are not rendered as source', () => {
    const source = 'Results of the regional survey'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('Results of the regional survey.')
    expect(renderAnalysisRangeAsSource(p, source, 0, p.text.length)).toBe(source)
  })
})

describe('Phase 2A — consumers', () => {
  const source = 'The weighting term in [式 (7)] controls the contribution of spatial neighbors.'
  const p = projectSentenceForGrammarAnalysis(source)

  it('grounding: an element cutting through the surrogate is rejected; the whole surrogate and elements containing it are accepted', () => {
    const ctx = { text: p.text, projection: p }
    const at = (s: string) => ({ text: s, start: p.text.indexOf(s), end: p.text.indexOf(s) + s.length })
    expect(checkSpanGrounding(ctx, at('The weighting term in the formula'))).toEqual([])
    expect(checkSpanGrounding(ctx, at('the formula'))).toEqual([])
    expect(checkSpanGrounding(ctx, at('The weighting term in the'))).toContain('partial-synthetic-run')
  })

  it('grounding: source text "the formula" without a recorded range is ordinary source text', () => {
    const text = 'We minimize the formula.'
    const q = projectSentenceForGrammarAnalysis(text)
    const span = { text: 'the formula', start: 12, end: 23 }
    expect(checkSpanGrounding({ text: q.text, projection: q }, span)).toEqual([])
  })

  it('highlight covers the equation for a span containing the surrogate', () => {
    const end = p.text.indexOf(' controls')
    expect(projectAnalysisSpanToSourceHighlight(source, p, { start: 0, end }).activeRuns).toEqual([{ start: 0, end: source.indexOf(' controls') }])
  })

  it('vocabulary: a phrase containing the surrogate is restored; a word inside it is dropped', () => {
    const items = [
      // (a determiner-initial noun phrase would be filtered out by prepareVocabularyForDisplay anyway)
      { word: 'weighting term in the formula', contextualMeaning: '式中の重み項', partOfSpeech: 'nounPhrase' as const },
      { word: 'formula', contextualMeaning: '公式', partOfSpeech: 'noun' as const },
      { word: 'controls', contextualMeaning: '制御する', partOfSpeech: 'verb' as const },
    ]
    const grounded = groundVocabularyForDisplay(items, p.text, p, source)
    expect(grounded.map((v) => v.word)).toEqual(['weighting term in [式 (7)]', 'controls'])
  })

  it('expressions (grounded against the ReadingGuide text) are restored by the ReadingGuide projection', () => {
    const rg = projectSentenceForReadingGuide(source)
    const mk = (text: string) => ({ text, start: rg.text.indexOf(text), end: rg.text.indexOf(text) + text.length, pattern: text, meaning: 'm', function: 'f' })
    const shown = prepareExpressionsForDisplay([mk('term in the formula'), mk('the formula controls'), mk('the contribution of')], 4, rg, source)
    expect(shown.flatMap((g) => g.examples)).toEqual(['term in [式 (7)]', '[式 (7)] controls', 'the contribution of'])
    const cut = prepareExpressionsForDisplay([{ ...mk('in the formula'), text: 'in the', end: rg.text.indexOf('in the') + 6 }], 4, rg, source)
    expect(cut).toEqual([])
  })
})

describe('Phase 2A — Stanza offsets (Python code points -> TypeScript UTF-16)', () => {
  const tok = (text: string, start: number, end: number): StanzaToken => ({ id: 1, text, lemma: text, upos: 'X', head: 0, deprel: 'root', start, end }) as StanzaToken

  it('converts offsets after an astral character (live-verified shift: "as" came back as " a")', () => {
    const text = 'We define 𝑥 as the input.'
    // code-point offsets as the Python service returns them
    const tokens = [tok('We', 0, 2), tok('𝑥', 10, 11), tok('as', 12, 14), tok('input', 19, 24)]
    const converted = convertCodePointOffsetsToUtf16(text, tokens)
    for (const t of converted) expect(text.slice(t.start, t.end)).toBe(t.text)
    expect(converted[2]).toMatchObject({ start: 13, end: 15 })
  })

  it('is a no-op for BMP-only text (Greek, accents, CJK placeholders)', () => {
    const text = 'α-stable noise in [式 (7)] is modelled.'
    const tokens = [tok('α-stable', 0, 8), tok('modelled', text.indexOf('modelled'), text.indexOf('modelled') + 8)]
    expect(convertCodePointOffsetsToUtf16(text, tokens)).toBe(tokens)
  })

  it('the identity projection has one entry per UTF-16 unit (formerly per code point: astral characters dropped the mapping of the last characters)', () => {
    const source = 'The variable 𝑥 denotes the input vector.'
    const p = projectionFromSource(source)
    expect(p.sourceIndexOf).toHaveLength(source.length)
    expect(p.sourceIndexOf[source.length - 1]).toBe(source.length - 1)
    const q = projectSentenceForGrammarAnalysis(source)
    expect(q.sourceIndexOf[q.text.length - 1]).toBe(source.length - 1)
    expect(renderAnalysisRangeAsSource(q, source, 0, q.text.length)).toBe(source)
  })

  it('never moves a token onto characters that do not spell it', () => {
    const text = 'A 𝑥 b'
    const bogus = [tok('zz', 0, 2)]
    expect(convertCodePointOffsetsToUtf16(text, bogus)[0]).toEqual(bogus[0])
  })
})
