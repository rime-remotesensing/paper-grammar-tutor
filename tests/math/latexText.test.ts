import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { formulaAsEditorText, hasMath, mathRanges, parseMathText, tidyRecognizedLatex, unrecognizedFormula } from '../../src/features/math/latexText.ts'
import { MathPreview } from '../../src/features/math/MathPreview.tsx'
import { MathText } from '../../src/features/math/MathText.tsx'
import { renderLatex } from '../../src/features/math/renderLatex.ts'
import { substituteFormulas } from '../../src/features/pdf/domain/formulaSubstitution.ts'
import { projectSentenceForGrammarAnalysis, projectSentenceForReadingGuide } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { renderAnalysisRangeAsSource } from '../../src/features/grammar/domain/textProjection.ts'

/** Phase 6.2 — English + LaTeX text: parsing, recognised-LaTeX tidying, substitution, preview,
 * and the analysis input (formulas shielded for Stanza, mapped back to the source). */
describe('parseMathText', () => {
  it('splits text, inline and display formulas, covering the text exactly once', () => {
    const text = 'where $u$ is $$y = x \\tag{1}$$ done'
    const segs = parseMathText(text)
    expect(segs.map((s) => s.kind)).toEqual(['text', 'math', 'text', 'math', 'text'])
    expect(segs.map((s) => text.slice(s.start, s.end)).join('')).toBe(text)
    expect(segs[1]).toMatchObject({ kind: 'math', display: false, latex: 'u' })
    expect(segs[3]).toMatchObject({ kind: 'math', display: true, latex: 'y = x \\tag{1}' })
  })
  it('treats \\$ as a literal dollar and flags an unclosed $', () => {
    expect(hasMath('costs \\$5 only')).toBe(false)
    expect(parseMathText('a $x + 1').map((s) => s.kind)).toEqual(['text', 'unclosed'])
  })
  it('lists formula ranges', () => {
    expect(mathRanges('a $x$ b $$y$$')).toEqual([{ start: 2, end: 5, display: false }, { start: 8, end: 13, display: true }])
  })
})

describe('recognised LaTeX', () => {
  it('joins letters the model spaced out and uses standard operators', () => {
    expect(tidyRecognizedLatex('\\operatorname{s o f t m a x}(x)')).toBe('\\operatorname{softmax}(x)')
    expect(tidyRecognizedLatex('\\operatorname{l o g}p\\;')).toBe('\\log p')
  })
  it('writes a display formula with its equation number', () => {
    expect(formulaAsEditorText('y=x', true, '3')).toBe('$$y=x \\tag{3}$$')
    expect(formulaAsEditorText('u', false)).toBe('$u$')
  })
  it('keeps an unrecognised formula as escaped PDF text', () => {
    expect(unrecognizedFormula('x_1 {a}')).toBe('$\\unrecognized{x\\_1 \\{a\\}}$')
    expect(renderLatex('\\unrecognized{x}', false).error).toBeNull()
  })
})

describe('substituteFormulas', () => {
  it('replaces placeholders by recognised LaTeX, an unrecognised formula by its PDF text', () => {
    const text = 'where 0 is 1 , and 2'
    const out = substituteFormulas(text, [
      { placeholder: '0', display: false, sourceText: 'u' },
      { placeholder: '1', display: true, tag: '2', sourceText: 'y = x' },
      { placeholder: '2', display: false, sourceText: 'z ∈ R' },
    ], [{ latex: 'u', error: null }, { latex: 'y=x', error: null }, { latex: null, error: 'empty_result' }])
    expect(out).toBe('where $u$ is $$y=x \\tag{2}$$, and $\\unrecognized{z ∈ R}$')
  })
})

describe('preview and rendered text', () => {
  it('renders formulas, never changes the text, and flags errors', () => {
    const html = renderToStaticMarkup(React.createElement(MathPreview, { text: 'with $x^2$ and $\\frac{1}{$ end' }))
    expect(html).toContain('class="katex"')
    expect(html).toContain('数式を表示できません')
    expect(html).toContain('編集不可')
  })
  it('is not shown for plain English', () => {
    expect(renderToStaticMarkup(React.createElement(MathPreview, { text: 'Plain English only.' }))).toBe('')
  })
  it('lists unrecognised formulas', () => {
    expect(renderToStaticMarkup(React.createElement(MathPreview, { text: 'a $\\unrecognized{x}$ b' }))).toContain('認識できなかった数式が 1 件')
  })
  it('MathText renders plain text unchanged and formulas with KaTeX', () => {
    expect(renderToStaticMarkup(React.createElement(MathText, { text: 'no math' }))).toBe('no math')
    expect(renderToStaticMarkup(React.createElement(MathText, { text: 'the $x$ value' }))).toContain('katex')
  })
})

describe('analysis input', () => {
  it('an inline formula becomes MATH_EXPR for Stanza and maps back to the source formula', () => {
    const source = 'where $\\mathbf{u}$ is the sensor input.'
    const p = projectSentenceForGrammarAnalysis(source)
    expect(p.text).toBe('where MATH_EXPR is the sensor input.')
    const at = p.text.indexOf('MATH_EXPR')
    expect(renderAnalysisRangeAsSource(p, source, at, at + 'MATH_EXPR'.length)).toBe('$\\mathbf{u}$')
  })
  it('a display formula becomes a display-equation stand-in; the LLM input keeps inline LaTeX', () => {
    const source = 'we use a filter defined as $$y = G(x) + x \\tag{1}$$ with $x$ the input.'
    expect(projectSentenceForGrammarAnalysis(source).text).not.toContain('$')
    const rg = projectSentenceForReadingGuide(source).text
    expect(rg).toContain('$x$')
    expect(rg).not.toContain('$$')
  })
  it('plain English is unchanged', () => {
    expect(projectSentenceForGrammarAnalysis('The model works well.').text).toBe('The model works well.')
    expect(projectSentenceForGrammarAnalysis('It works. It is fast.').text).toBe('It works. It is fast.')
  })
})

describe('display formula inside its sentence (Phase 6 confirmation fix)', () => {
  const ndvi = 'The normalized difference vegetation index (NDVI) is calculated as\n\n$$\\mathrm{NDVI}=\\frac{a-b}{a+b}$$\n\nwhere $\\rho_{\\mathrm{NIR}}$ and $\\rho_{\\mathrm{Red}}$ represent the reflectance, respectively.'
  it('blank lines around $$...$$ do not split the sentence; the where clause stays', () => {
    expect(projectSentenceForGrammarAnalysis(ndvi).text).toBe(
      'The normalized difference vegetation index (NDVI) is calculated as the formula where MATH_EXPR and MATH_EXPR represent the reflectance, respectively.',
    )
  })
  it('the formula stand-in still maps back to the source formula', () => {
    const p = projectSentenceForGrammarAnalysis(ndvi)
    const at = p.text.indexOf('the formula')
    expect(renderAnalysisRangeAsSource(p, ndvi, at, at + 'the formula'.length)).toBe('$$\\mathrm{NDVI}=\\frac{a-b}{a+b}$$')
  })
  it('punctuation written at the end of the formula follows the stand-in', () => {
    expect(projectSentenceForGrammarAnalysis('The output is given by\n$$h = \\sigma(Wx + b),$$\nwhere $W$ is a matrix.').text).toBe(
      'The output is given by the formula, where MATH_EXPR is a matrix.',
    )
    expect(projectSentenceForGrammarAnalysis('The loss is $$L = x^2 . \\tag{2}$$').text).toBe('The loss is the formula.')
  })
  it('a sentence after the formula is kept as a sentence of its own, never cut off', () => {
    expect(projectSentenceForGrammarAnalysis('The loss is defined as $$L = x^2.$$ This loss is minimized.').text).toBe(
      'The loss is defined as the formula. This loss is minimized.',
    )
    expect(projectSentenceForGrammarAnalysis('We compute the score as\n$$s = x^\\top W y$$\nHere $W$ is learned.').text).toBe(
      'We compute the score as the formula. Here MATH_EXPR is learned.',
    )
  })
  it('a formula alone is one noun-phrase stand-in', () => {
    expect(projectSentenceForGrammarAnalysis('$$x = y$$').text).toBe('the formula.')
  })
})
