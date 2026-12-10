import { describe, expect, it } from 'vitest'
import { shieldDisplayEquationsForAnalysis } from '../../src/features/grammar/domain/scientificTextShielding.ts'

describe('shieldDisplayEquationsForAnalysis', () => {
  it('is a no-op when no equation placeholder is present', () => {
    const text = 'The results indicate that the method is effective.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe(text)
  })

  it('(dangling preposition, nothing follows) inserts the neutral surrogate and closes the sentence', () => {
    const text = 'The value of k can then be used as a regulator for the linear equation, as [EQUATION_5]'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe(
      'The value of k can then be used as a regulator for the linear equation, as the formula.',
    )
  })

  it('preserves an immediately-adjacent closing period instead of adding a second one', () => {
    const text = 'as shown below, as [EQUATION_5].'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe('as shown below, as the formula.')
  })

  it('(Prototype 2.6G2.8B Case C -- different-sentence boundary) drops a genuinely new sentence that follows the equation, capital-letter signalled', () => {
    const text = 'The value of k can then be used as a regulator for the linear equation, as [EQUATION_5] For somewhat lower k values, the divisor is enlarged.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe(
      'The value of k can then be used as a regulator for the linear equation, as the formula.',
    )
  })

  it('(Prototype 2.6G2.8B Case A -- same-sentence continuation) preserves BOTH predicate structures across two display equations', () => {
    // Phase 2A spec change: every display equation now becomes the analysis surrogate (never
    // dropped), with its source range recorded for positional restoration -- see
    // scientificTextShielding.ts, Phase 2A item A.
    const text =
      'The factor C is a function of the fitted gain (b) and offset (a) [EQUATION_8] and is added to the linear correction model as a constant term [EQUATION_9]'
    const result = shieldDisplayEquationsForAnalysis(text)
    expect(result).toBe(
      'The factor C is a function of the fitted gain (b) and offset (a) the formula and is added to the linear correction model as a constant term the formula.',
    )
    expect(result).not.toContain('EQUATION')
  })

  it('a standalone equation placeholder ("[EQUATION]", no number) is also shielded', () => {
    const text = 'the relationship is given below, as [EQUATION] and follows from the derivation above.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe(
      'the relationship is given below, as the formula and follows from the derivation above.',
    )
  })

  it('an equation following a complete noun phrase becomes the surrogate too (apposition)', () => {
    // Phase 2A spec change: every display equation now becomes the analysis surrogate (never
    // dropped), with its source range recorded for positional restoration -- see
    // scientificTextShielding.ts, Phase 2A item A.
    // Known limitation (measured, see the Phase 2A report): in this appositive position Stanza
    // keeps the preceding noun's role in only part of the probe templates.
    const text = 'The additive term [EQUATION_9] captures the correction.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe('The additive term the formula captures the correction.')
  })

  it('an equation opening the string keeps its place as the subject (H3: formerly dropped, leaving a subjectless clause)', () => {
    // Phase 2A spec change: every display equation now becomes the analysis surrogate (never
    // dropped), with its source range recorded for positional restoration -- see
    // scientificTextShielding.ts, Phase 2A item A.
    const text = '[EQUATION_1] shows the base case, followed by further discussion.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe('the formula shows the base case, followed by further discussion.')
  })

  it('an equation opening the string followed by a capitalized sentence ends there (the next sentence is not merged in)', () => {
    // Phase 2A spec change: every display equation now becomes the analysis surrogate (never
    // dropped), with its source range recorded for positional restoration -- see
    // scientificTextShielding.ts, Phase 2A item A.
    // The analysis text is now the equation alone (formerly empty); either way no clause exists.
    const text = '[EQUATION_1] Table 3 summarizes the results.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe('the formula.')
  })

  it('the neutral surrogate never appears as literal English content when no equation is present (no false positive)', () => {
    const text = 'The formula for the coefficient was derived independently.'
    expect(shieldDisplayEquationsForAnalysis(text)).toBe(text)
  })

  it('continuation signal never matches a specific word -- any lowercase-starting continuation works, not just "and"', () => {
    // Phase 2A spec change: every display equation now becomes the analysis surrogate (never
    // dropped), with its source range recorded for positional restoration -- see
    // scientificTextShielding.ts, Phase 2A item A.
    const text = 'as derived above [EQUATION_2] therefore reduces to the simplified case.'
    const result = shieldDisplayEquationsForAnalysis(text)
    expect(result).toBe('as derived above the formula therefore reduces to the simplified case.')
  })

  it('a boundary signal never matches a specific phrase -- any capital-starting sentence is treated as separate, not just "In the case"', () => {
    // Phase 2A spec change: every display equation now becomes the analysis surrogate (never
    // dropped), with its source range recorded for positional restoration -- see
    // scientificTextShielding.ts, Phase 2A item A.
    const text = 'as derived above [EQUATION_2] Table 3 summarizes the results.'
    const result = shieldDisplayEquationsForAnalysis(text)
    expect(result).toBe('as derived above the formula.')
  })
})
