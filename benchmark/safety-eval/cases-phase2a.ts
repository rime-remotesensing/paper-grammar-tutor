/**
 * Phase 2A additional evaluation cases: display equations / inline math in every grammatical
 * position, equation references in prose, citations mixed with equations, Unicode / astral
 * characters, sentences that THEMSELVES contain "the formula" or no math at all.
 *
 * ANNOTATION STATUS: same as cases.ts -- `provisional-ai-single` (one AI annotator, written from
 * grammar alone before looking at any pipeline output), NO human verification. Development split
 * only. Every sentence is constructed for this set (no third-party text).
 *
 * Gold is in SOURCE coordinates: a display equation appears as the user sees it, "[式 (N)]".
 */
import { clause, sk, v, type SafetyEvalCase } from './cases.ts'

export const PHASE2A_CASES: SafetyEvalCase[] = [
  // ---- display equation as subject (H3) -----------------------------------------------------
  clause('p2a-eq-subject', 'mathArgument', '[式 (2)] defines the loss function used for training.',
    sk('[式 (2)]', v('defines'), 'SVO', { object: 'the loss function used for training' }), { traits: ['displayEquation'] }),
  clause('p2a-eq-subject-passive', 'mathArgument', '[式 (5)] is minimized with respect to the network weights.',
    sk('[式 (5)]', v('is minimized'), 'SV'), { traits: ['displayEquation'] }),
  clause('p2a-eq-subject-comma', 'mathArgument', '[式 (3)], which follows from Bayes rule, gives the posterior.',
    sk('[式 (3)]', v('gives'), 'SVO', { object: 'the posterior' }), { traits: ['displayEquation', 'nonrestrictiveRelative'] }),
  // ---- object / complement ------------------------------------------------------------------
  clause('p2a-eq-object', 'mathArgument', 'We minimize [式 (4)] with respect to the network weights.',
    sk('We', v('minimize'), 'SVO', { object: '[式 (4)]' }), { traits: ['displayEquation'] }),
  clause('p2a-eq-object-2', 'mathArgument', 'The proposed solver evaluates [式 (6)] at every grid point.',
    sk('The proposed solver', v('evaluates'), 'SVO', { object: '[式 (6)]' }), { traits: ['displayEquation'] }),
  clause('p2a-eq-complement-final', 'mathArgument', 'The resulting estimator is [式 (5)].',
    sk('The resulting estimator', v('is'), 'SVC', { complement: '[式 (5)]' }), { traits: ['displayEquation'] }),
  clause('p2a-eq-complement-mid', 'mathArgument', 'The objective function becomes [式 (9)] after normalization.',
    sk('The objective function', v('becomes'), 'SVC', { complement: '[式 (9)]' }), { traits: ['displayEquation'] }),
  // ---- object of a preposition --------------------------------------------------------------
  clause('p2a-eq-pobj-final', 'mathArgument', 'The posterior probability is given by [式 (3)].',
    sk('The posterior probability', v('is given'), 'SV'), { traits: ['displayEquation'] }),
  clause('p2a-eq-pobj-in-subject', 'mathArgument', 'The variance of [式 (2)] decreases with the sample size.',
    sk('The variance of [式 (2)]', v('decreases'), 'SV'), { traits: ['displayEquation'] }),
  // ---- punctuation directly after the equation (H2) -----------------------------------------
  clause('p2a-eq-comma-participle', 'mathArgument', 'The corrected reflectance, obtained from [式 (4)], increases with solar elevation.',
    sk('The corrected reflectance', v('increases'), 'SV'), { traits: ['displayEquation'] }),
  clause('p2a-eq-comma-where', 'mathArgument', 'The loss is computed as [式 (1)], where n denotes the number of samples.',
    sk('The loss', v('is computed'), 'SV'), { traits: ['displayEquation'] }),
  clause('p2a-eq-colon-final', 'mathArgument', 'The update rule is written as follows: [式 (7)]',
    sk('The update rule', v('is written'), 'SV'), { traits: ['displayEquation'], notes: 'selection ends with the display equation (no period)' }),
  // ---- several equations ---------------------------------------------------------------------
  clause('p2a-eq-two', 'mathArgument', 'Combining [式 (2)] and [式 (3)] yields a closed-form estimator.',
    sk('Combining [式 (2)] and [式 (3)]', v('yields'), 'SVO', { object: 'a closed-form estimator' }), { traits: ['displayEquation', 'gerundHead'] }),
  clause('p2a-eq-same-twice', 'mathArgument', 'We apply [式 (2)] to the first layer and [式 (2)] to the second layer.',
    sk('We', v('apply'), 'SVO', { object: { text: '[式 (2)]', occurrence: 1 } }), { traits: ['displayEquation'], notes: 'gapped coordination; gold = first conjunct' }),
  clause('p2a-eq-then-new-sentence', 'multiSentence', 'The estimate is given by [式 (4)]. This expression is unbiased.',
    sk('The estimate', v('is given'), 'SV'), { traits: ['displayEquation', 'multipleSentences'], notes: 'skeleton gold = first sentence only' }),
  clause('p2a-eq-unnumbered', 'mathArgument', 'The penalty is defined by [式] and is applied at every step.',
    sk('The penalty', v('is defined'), 'SV'), { traits: ['displayEquation'], notes: 'unnumbered display placeholder; gold = first predicate' }),
  // ---- appositive position (measured weak spot of the noun surrogate) -----------------------
  clause('p2a-eq-appositive-1', 'mathArgument', 'The loss function [式 (3)] is minimized by gradient descent.',
    sk('The loss function [式 (3)]', v('is minimized'), 'SV'), { traits: ['displayEquation'], notes: 'equation in apposition to the preceding noun' }),
  clause('p2a-eq-appositive-2', 'mathArgument', 'The update rule [式 (6)] converges for small step sizes.',
    sk('The update rule [式 (6)]', v('converges'), 'SV'), { traits: ['displayEquation'], notes: 'equation in apposition to the preceding noun' }),
  // ---- citations mixed with equations; Unicode ---------------------------------------------
  clause('p2a-eq-citation', 'citation', 'The smoothing term [12] in [式 (8)] stabilizes the estimate (Smith et al., 2020).',
    sk('The smoothing term in [式 (8)]', v('stabilizes'), 'SVO', { object: 'the estimate' }), { traits: ['displayEquation', 'citation'] }),
  clause('p2a-eq-unicode', 'specialCharacters', 'The near-infrared reflectance ρ_NIR, computed from [式 (5)], exceeds the red-edge threshold.',
    sk('The near-infrared reflectance ρ_NIR', v('exceeds'), 'SVO', { object: 'the red-edge threshold' }), { traits: ['displayEquation', 'hyphenApostropheUnicode'] }),
  clause('p2a-astral-symbol', 'specialCharacters', 'The variable 𝑥 denotes the input vector of the network.',
    sk('The variable 𝑥', v('denotes'), 'SVO', { object: 'the input vector of the network' }), { traits: ['inlineMath', 'hyphenApostropheUnicode'], notes: 'astral (non-BMP) mathematical italic letter' }),
  // ---- inline relational math in argument position ------------------------------------------
  clause('p2a-inline-subject', 'mathArgument', 'λ = 0.1 controls the strength of the penalty.',
    sk('λ = 0.1', v('controls'), 'SVO', { object: 'the strength of the penalty' }), { traits: ['inlineMath', 'hyphenApostropheUnicode'] }),
  clause('p2a-inline-complement', 'mathArgument', 'The optimal threshold is t = 0.35.',
    sk('The optimal threshold', v('is'), 'SVC', { complement: 't = 0.35' }), { traits: ['inlineMath'] }),
  // ---- equation REFERENCES in prose (ordinary words, not equations) -------------------------
  clause('p2a-eqref-adjunct', 'mathArgument', 'As shown in Eq. (3), the error decreases with the number of iterations.',
    sk('the error', v('decreases'), 'SV'), { notes: 'equation reference, not an equation' }),
  clause('p2a-eqref-subject', 'mathArgument', 'Equation (4) gives the update rule for the weights.',
    sk('Equation (4)', v('gives'), 'SVO', { object: 'the update rule for the weights' }), { notes: 'equation reference as subject' }),
  // ---- the source itself says "the formula" -------------------------------------------------
  clause('p2a-literal-formula-with-eq', 'mathArgument', 'We rewrite the formula in [式 (3)] as a sum of two terms.',
    sk('We', v('rewrite'), 'SVO', { object: 'the formula in [式 (3)]' }), { traits: ['displayEquation'], notes: 'source contains the literal words "the formula"' }),
  clause('p2a-literal-formula-no-eq', 'completeAcademic', 'The formula for the corrected index is simple.',
    sk('The formula for the corrected index', v('is'), 'SVC', { complement: 'simple' }), { notes: 'source contains "formula"; no equation' }),
  // ---- no mathematics at all (must be unchanged) --------------------------------------------
  clause('p2a-plain-svo', 'completeAcademic', 'The proposed index improves the separability of burned and unburned pixels.',
    sk('The proposed index', v('improves'), 'SVO', { object: 'the separability of burned and unburned pixels' })),
  clause('p2a-plain-passive', 'completeAcademic', 'Cloud shadows were removed before the change detection step.',
    sk('Cloud shadows', v('were removed'), 'SV')),
  clause('p2a-plain-citation', 'citation', 'Previous studies [4], [7] reported similar accuracy for Sentinel-2 imagery.',
    sk('Previous studies', v('reported'), 'SVO', { object: 'similar accuracy for Sentinel-2 imagery' }), { traits: ['citation', 'hyphenApostropheUnicode'] }),
]
