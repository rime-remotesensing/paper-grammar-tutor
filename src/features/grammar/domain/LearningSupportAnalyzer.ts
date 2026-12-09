import { LLM_CONTEXT_TOKENS, MAX_REPAIR_ATTEMPTS } from '../../../config/settings.ts'
import { restoreInventedPlaceholders, restoreSourceFormulas } from './formulaFidelity.ts'
import { containsSimplifiedChineseCharacters } from './japaneseLanguagePurity.ts'
import { LEARNING_SUPPORT_JSON_SCHEMA } from '../schemas/learningSupport.jsonSchema.ts'
import { llmLearningSupportSchema, type LearningSupportAnalysis, type LlmLearningSupport } from '../schemas/learningSupport.schema.ts'
import type { LLMProvider } from '../../../llm/types.ts'
import { buildLearningSupportPrompt, buildLearningSupportRepairPrompt } from '../../../llm/prompts/learningSupportPrompt.ts'
import { recordStageTiming } from '../../../llm/timing.ts'
import { normalizeSentence } from '../../../utils/textNormalize.ts'
import { tryParseJson } from '../../../utils/jsonExtract.ts'
import type { LearningSupportContext } from './learningSupportContext.ts'

export interface AnalyzeLearningSupportOptions {
  provider: LLMProvider
  model: string
  sentence: string
  temperature: number
  /** Phase 3E: cancels the LLM call(s). */
  signal?: AbortSignal
  /** Phase 3B: candidate vocabulary units from the parse (vocabularyCandidates.ts). */
  candidates?: readonly string[]
  /** Phase 7: word classes of the candidates and the sentence structure (learningSupportContext.ts). */
  context?: LearningSupportContext
}

export interface LearningSupportMeta {
  schemaValid: boolean
  regenerated: boolean
  elapsedMs: number
  rawModelText: string
  parseError: string | null
  /** Phase 7: who wrote referenceTranslation -- the translation model (PLaMo) or this call. */
  translationSource?: 'translation-model' | 'learning-support'
  /** Phase 7: the translation model that wrote referenceTranslation (when translationSource is
   * 'translation-model'). */
  translationModel?: string
  /** Phase 7: technical-term meanings taken from the translation model. */
  translatedTermCount?: number
  /** Phase 7: part of the translation fell back to this call only because the translation model was
   * temporarily unavailable; such a result is not cached (learningSupportTrack.ts). */
  translationRetryable?: boolean
}

export interface LearningSupportResult {
  analysis: LearningSupportAnalysis
  meta: LearningSupportMeta
}

/**
 * Phase 3A — one learning-support request: prompt -> LLM -> JSON parse -> Zod -> (one repair
 * attempt if needed) -> LearningSupportResult (vocabulary + reference translation).
 *
 * Like the GrammarAnalyzer it replaces, it never throws for LLM-quality problems: an output
 * that is still invalid after the repair resolves to an empty result with `meta.schemaValid`
 * false (the panel shows that the vocabulary / translation could not be obtained). Provider
 * errors (network, timeout, HTTP) propagate; learningSupportTrack.ts turns them into an outcome.
 */
export async function analyzeLearningSupport(options: AnalyzeLearningSupportOptions): Promise<LearningSupportResult> {
  const { provider, model, temperature } = options
  const originalText = options.sentence
  const normalizedText = normalizeSentence(originalText)

  let totalElapsedMs = 0
  let regenerated = false
  const candidates = options.candidates ?? []
  const prompt = buildLearningSupportPrompt(normalizedText, candidates, options.context)
  let generation = await provider.generateStructured({
    model,
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    jsonSchema: LEARNING_SUPPORT_JSON_SCHEMA,
    temperature,
    contextTokens: LLM_CONTEXT_TOKENS,
    callLabel: 'learning-support.initial',
    signal: options.signal,
  })
  totalElapsedMs += generation.elapsedMs
  let attempt = validate(generation.rawText, normalizedText)
  // Phase 3C: a translation that drops a display-equation placeholder is repaired once; if the
  // repair still drops it, the (otherwise valid) result is kept -- the vocabulary is never lost
  // over the translation's mathematics.
  // Phase 7: the same single repair for an inline formula left out or rewritten, and for Chinese
  // characters in the translation; of two valid results the one with fewer problems is kept.
  let lastValid: LlmLearningSupport | null = attempt.success ? attempt.data : null
  let problems = attempt.success ? translationProblems(normalizedText, attempt.data) : []

  for (let repairCount = 0; repairCount < MAX_REPAIR_ATTEMPTS && (!attempt.success || problems.length > 0); repairCount++) {
    regenerated = true
    const error = attempt.success ? problems.join('\n') : attempt.error
    const repairPrompt = buildLearningSupportRepairPrompt(normalizedText, generation.rawText, error, candidates, options.context)
    generation = await provider.generateStructured({
      model,
      systemPrompt: repairPrompt.system,
      userPrompt: repairPrompt.user,
      jsonSchema: LEARNING_SUPPORT_JSON_SCHEMA,
      temperature,
      contextTokens: LLM_CONTEXT_TOKENS,
      callLabel: `learning-support.repair.${repairCount + 1}`,
      signal: options.signal,
    })
    totalElapsedMs += generation.elapsedMs
    attempt = validate(generation.rawText, normalizedText)
    if (attempt.success) {
      const repairedProblems = translationProblems(normalizedText, attempt.data)
      if (!lastValid || repairedProblems.length <= problems.length) {
        lastValid = attempt.data
        problems = repairedProblems
      } else {
        attempt = { success: true, data: lastValid }
      }
    }
  }
  if (!attempt.success && lastValid) attempt = { success: true, data: lastValid }
  recordStageTiming('learning support LLM (+ repairs)', totalElapsedMs)

  const meta = { regenerated, elapsedMs: totalElapsedMs, rawModelText: generation.rawText }
  if (!attempt.success) {
    return {
      analysis: { originalText, normalizedText, vocabulary: [], referenceTranslation: null },
      meta: { ...meta, schemaValid: false, parseError: attempt.error },
    }
  }
  return {
    analysis: { originalText, normalizedText, ...attempt.data },
    meta: { ...meta, schemaValid: true, parseError: null },
  }
}

const EQUATION_PLACEHOLDER = /\[EQUATION(?:_\d{1,3})?\]/g

/** Display-equation placeholders of the sentence that the reference translation does not keep. */
function missingPlaceholders(sentence: string, data: LlmLearningSupport): string[] {
  if (data.referenceTranslation === null) return []
  const needed = [...new Set(sentence.match(EQUATION_PLACEHOLDER) ?? [])]
  return needed.filter((p) => !data.referenceTranslation!.includes(p))
}

const INLINE_FORMULA = /(?<!\$)\$(?!\$)[^$]+\$(?!\$)/g

/** Phase 7: what the reference translation must be repaired for (each a line of the repair
 * request): a dropped display-equation placeholder, an inline formula left out or rewritten (the
 * model writes \\text for \\mathrm, or replaces the formula with words), Chinese characters. */
export function translationProblems(sentence: string, data: LlmLearningSupport): string[] {
  if (data.referenceTranslation === null) return []
  const out: string[] = []
  const placeholders = missingPlaceholders(sentence, data)
  if (placeholders.length > 0) out.push(`referenceTranslation: keep ${placeholders.join(', ')} exactly as written in the translation (it stands for a displayed equation)`)
  // Phase 7: a displayed-equation placeholder the sentence does not contain (written for an inline formula)
  const invented = [...new Set(data.referenceTranslation.match(EQUATION_PLACEHOLDER) ?? [])].filter((p) => !sentence.includes(p))
  if (invented.length > 0) out.push(`referenceTranslation: ${invented.join(', ')} is not in the sentence -- never write it; copy the sentence's inline formula ($...$) instead`)
  const formulas = [...new Set(sentence.match(INLINE_FORMULA) ?? [])].filter((f) => !data.referenceTranslation!.includes(f))
  if (formulas.length > 0) out.push(`referenceTranslation: copy these inline formulas character for character, with the same LaTeX commands: ${formulas.join('  ')}`)
  if (containsSimplifiedChineseCharacters(data.referenceTranslation)) out.push('referenceTranslation: it contains Chinese characters or words; write natural Japanese only')
  return out
}

type ValidationOutcome = { success: true; data: LlmLearningSupport } | { success: false; error: string }

function validate(rawText: string, sentence: string): ValidationOutcome {
  const parsed = tryParseJson(rawText)
  if ('error' in parsed) return { success: false, error: `JSONとして解析できませんでした: ${parsed.error}` }
  const result = llmLearningSupportSchema.safeParse(parsed.value)
  if (!result.success) {
    return {
      success: false,
      error: result.error.issues.map((issue) => {
        const path = issue.path.join('.')
        return path ? `${path}: ${issue.message}` : issue.message
      }).join('; '),
    }
  }
  // Phase 7: formulas of the sentence that the model respelled are restored to the source text
  const data = result.data
  return {
    success: true,
    data: {
      ...data,
      referenceTranslation: data.referenceTranslation === null ? null : restoreSourceFormulas(restoreInventedPlaceholders(data.referenceTranslation, sentence), sentence),
      vocabulary: data.vocabulary.map((v) => ({ ...v, contextualMeaning: restoreSourceFormulas(v.contextualMeaning, sentence) })),
    },
  }
}
