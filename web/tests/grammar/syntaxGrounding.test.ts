import { describe, expect, it } from 'vitest'
import {
  checkSpanGrounding,
  validateCoreSetGrounding,
  validateTreeGrounding,
} from '../../src/features/grammar/domain/syntaxGrounding.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import type { SentenceCoreSet, Span } from '../../src/features/grammar/schemas/grammarAnalysis.schema.ts'
import type { Projection } from '../../src/features/grammar/domain/textProjection.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'

/**
 * Phase 1 grounding invariants. Property-style cases: each rejection case is a general shape
 * (offset outside the text, end inside a token, synthetic-only content...), and each
 * acceptance case is a legitimate structure the invariants must NOT break (hyphen/apostrophe/
 * Unicode words, interrupting adverbs, removed citations, math placeholders, discontinuous
 * coordination). Tokens are produced by a simple deterministic tokenizer that mirrors
 * Stanza's word-level splitting for these shapes; UPOS is assigned per word where it matters.
 */

const WORD = /[\p{L}\p{N}_^]+|'s|[^\s\p{L}\p{N}]/gu
function tokenize(text: string, upos: Record<string, string> = {}): StanzaToken[] {
  return [...text.matchAll(WORD)].map((m, i) => ({
    id: i + 1, text: m[0], lemma: m[0], upos: upos[m[0]] ?? 'NOUN', head: 0, deprel: 'dep',
    start: m.index!, end: m.index! + m[0].length,
  }))
}
function at(text: string, piece: string, occurrence = 0): Span {
  let from = 0; let start = -1
  for (let i = 0; i <= occurrence; i++) { start = text.indexOf(piece, from); from = start + piece.length }
  if (start < 0) throw new Error(`fixture: "${piece}" not in "${text}"`)
  return { text: piece, start, end: start + piece.length }
}
function coreSet(text: string, s: string | null, v: string, o: string | null = null): SentenceCoreSet {
  return {
    subject: s ? at(text, s) : null,
    subjectHead: null,
    predicateCores: [{
      predicateCoreId: 'predicate-1', relation: 'main', connector: null, verb: at(text, v),
      indirectObject: null, object: o ? at(text, o) : null, complement: null, pattern: o ? 'SVO' : 'SV',
    }],
  }
}

describe('syntaxGrounding -- rejections', () => {
  it('rejects an element whose offsets are unresolved (-1), the "is used" fabrication shape', () => {
    const text = 'Adaptive spectral unmixing for automatic correction.'
    expect(checkSpanGrounding({ text, tokens: tokenize(text) }, { text: 'is used', start: -1, end: -1 })).toEqual(['out-of-bounds'])
  })

  it('rejects an element whose end falls inside a token (e.g. "is" inside "revision")', () => {
    const text = 'automatic correction and revision of maps'
    const inside = { text: 'is', start: text.indexOf('revision') + 3, end: text.indexOf('revision') + 5 }
    expect(text.slice(inside.start, inside.end)).toBe('is')
    expect(checkSpanGrounding({ text, tokens: tokenize(text) }, inside)).toContain('not-token-aligned')
    // without tokens, the Unicode word-boundary fallback catches the same shape
    expect(checkSpanGrounding({ text }, inside)).toContain('not-word-aligned')
  })

  it('rejects an element whose text does not match its own offsets', () => {
    const text = 'The model converged quickly.'
    expect(checkSpanGrounding({ text, tokens: tokenize(text) }, { text: 'diverged', start: 10, end: 19 })).toContain('text-mismatch')
  })

  it('rejects a verb that contains no VERB/AUX token, and a subject that overlaps the verb', () => {
    const text = 'Data preprocessing and feature extraction'
    const tokens = tokenize(text, { and: 'CCONJ' })
    const rejected = validateCoreSetGrounding({ text, tokens }, coreSet(text, 'Data', 'preprocessing'))
    expect(rejected.find((r) => r.slot === 'predicateCores.0.verb')?.violations).toContain('no-verbal-token')

    const text2 = 'How does cloud cover affect detection?'
    const tokens2 = tokenize(text2, { does: 'AUX', affect: 'VERB' })
    const overlapping = coreSet(text2, 'cloud cover', 'does cloud cover affect')
    expect(validateCoreSetGrounding({ text: text2, tokens: tokens2 }, overlapping)
      .find((r) => r.slot === 'predicateCores.0.verb')?.violations).toContain('subject-verb-overlap')
  })

  it('rejects predicates out of source order', () => {
    const text = 'The model trains and evaluates data.'
    const tokens = tokenize(text, { trains: 'VERB', evaluates: 'VERB' })
    const set = coreSet(text, 'The model', 'evaluates')
    set.predicateCores.push({ ...set.predicateCores[0]!, predicateCoreId: 'predicate-2', relation: 'coordinated', verb: at(text, 'trains') })
    expect(validateCoreSetGrounding({ text, tokens }, set).some((r) => r.violations.includes('predicate-order'))).toBe(true)
  })

  it('rejects an element made only of synthetic characters with no source counterpart (an appended ".")', () => {
    const projection: Projection = { text: 'Results in Table 2.', sourceIndexOf: [...Array.from('Results in Table 2', (_c, i) => i), null] }
    expect(checkSpanGrounding({ text: projection.text, projection }, { text: '.', start: 18, end: 19 })).toContain('synthetic-only')
  })
})

describe('syntaxGrounding -- legitimate structures are NOT rejected', () => {
  it('apostrophe + hyphenated compound subject', () => {
    const text = "The model's state-of-the-art performance was confirmed."
    const tokens = tokenize(text, { was: 'AUX', confirmed: 'VERB' })
    expect(validateCoreSetGrounding({ text, tokens }, coreSet(text, "The model's state-of-the-art performance", 'was confirmed'))).toEqual([])
  })

  it('Unicode scientific characters', () => {
    const text = 'The Fréchet distance between the distributions decreased by 12 %.'
    const tokens = tokenize(text, { decreased: 'VERB' })
    expect(validateCoreSetGrounding({ text, tokens }, coreSet(text, 'The Fréchet distance between the distributions', 'decreased'))).toEqual([])
  })

  it('an auxiliary group interrupted by an adverb', () => {
    const text = 'Such errors can also be reduced by ensemble averaging.'
    const tokens = tokenize(text, { can: 'AUX', also: 'ADV', be: 'AUX', reduced: 'VERB' })
    expect(validateCoreSetGrounding({ text, tokens }, coreSet(text, 'Such errors', 'can also be reduced'))).toEqual([])
  })

  it('a subject spanning removed citations (real normalization projection)', () => {
    const projection = projectSentenceForGrammarAnalysis('Random forests (Breiman, 2001) and gradient boosting [7] were compared.')
    const text = projection.text
    const tokens = tokenize(text, { were: 'AUX', compared: 'VERB' })
    const subject = text.slice(0, text.indexOf(' were'))
    expect(subject).toContain('Random forests')
    expect(subject).toContain('gradient boosting')
    expect(validateCoreSetGrounding({ text, tokens, projection }, coreSet(text, subject, 'were compared'))).toEqual([])
  })

  it('a MATH_EXPR placeholder subject that maps back to a recorded source range', () => {
    const source = 'x_i ∈ R^d denotes the vector.'
    const text = 'MATH_EXPR denotes the vector.'
    const projection: Projection = {
      text,
      sourceIndexOf: [...Array.from('MATH_EXPR', () => null), ...Array.from(text.slice(9), (_c, i) => source.indexOf(' denotes') + i)],
      syntheticRunSourceRanges: [{ analysisStart: 0, analysisEnd: 9, sourceStart: 0, sourceEnd: 9 }],
    }
    const tokens = tokenize(text, { denotes: 'VERB' })
    expect(validateCoreSetGrounding({ text, tokens, projection }, coreSet(text, 'MATH_EXPR', 'denotes', 'the vector'))).toEqual([])
  })

  it('the display-equation surrogate "the formula" (stands for a real source equation)', () => {
    // Phase 2A: the surrogate is source-backed because its source range is RECORDED (the former
    // literal search for "the formula" is gone).
    const text = 'It is defined as the formula.'
    const projection: Projection = {
      text,
      sourceIndexOf: [...Array.from('It is defined as ', (_c, i) => i), ...Array.from('the formula.', () => null)],
      syntheticRunSourceRanges: [{ analysisStart: 17, analysisEnd: 28, sourceStart: 17, sourceEnd: 24, kind: 'equation-surrogate' }],
    }
    expect(checkSpanGrounding({ text, projection, tokens: tokenize(text) }, at(text, 'the formula'))).toEqual([])
  })
})

describe('syntaxGrounding -- Structure Tree', () => {
  it('skips empty-text container nodes but checks their children', () => {
    const text = 'Slope varied and aspect varied.'
    const tokens = tokenize(text)
    const nodes: StructureTreeNode[] = [{
      text: '', role: 'clause', start: 0, end: 0,
      children: [
        { text: 'Slope', role: 'subject', start: 0, end: 5, children: [] },
        { text: 'spec', role: 'subject', start: 18, end: 22, children: [] }, // ends inside "aspect"
      ],
    }]
    const rejected = validateTreeGrounding({ text, tokens }, nodes)
    expect(rejected).toHaveLength(1)
    expect(rejected[0]!.violations).toContain('not-token-aligned')
  })

  it('accepts a node whose display text is a presentation form of a token-aligned range', () => {
    const text = 'Previous studies reported trends.'
    const nodes: StructureTreeNode[] = [{ text: 'Previous studies', role: 'subject', start: 0, end: 16, children: [] }]
    expect(validateTreeGrounding({ text, tokens: tokenize(text) }, nodes)).toEqual([])
  })
})
