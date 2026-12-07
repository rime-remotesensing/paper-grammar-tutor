import { MAX_REPAIR_ATTEMPTS } from '../../../config/settings.ts'
import { LEARNING_SUPPORT_JSON_SCHEMA } from '../schemas/learningSupport.jsonSchema.ts'
import { llmLearningSupportSchema, type LearningSupportAnalysis, type LlmLearningSupport } from '../schemas/learningSupport.schema.ts'
import type { LLMProvider } from '../../../llm/types.ts'
import { buildLearningSupportPrompt, buildLearningSupportRepairPrompt } from '../../../llm/prompts/learningSupportPrompt.ts'
import { recordStageTiming } from '../../../llm/timing.ts'
import { normalizeSentence } from '../../../utils/textNormalize.ts'
import { tryParseJson } from '../../../utils/jsonExtract.ts'

export interface AnalyzeLearningSupportOptions {
  provider: LLMProvider
  model: string
  sentence: string
  temperature: number
  /** Phase 3E: cancels the LLM call(s). */
  signal?: AbortSignal
  /** Phase 3B: candidate vocabulary units from the parse (vocabularyCandidates.ts). */
  candidates?: readonly string[]
}

export interface LearningSupportMeta {
  schemaValid: boolean
  regenerated: boolean
  elapsedMs: number
  rawModelText: string
  parseError: string | null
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
  const prompt = buildLearningSupportPrompt(normalizedText, candidates)
  let generation = await provider.generateStructured({
    model,
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    jsonSchema: LEARNING_SUPPORT_JSON_SCHEMA,
    temperature,
    callLabel: 'learning-support.initial',
    signal: options.signal,
  })
  totalElapsedMs += generation.elapsedMs
  let attempt = validate(generation.rawText)
  // Phase 3C: a translation that drops a display-equation placeholder is repaired once; if the
  // repair still drops it, the (otherwise valid) result is kept -- the vocabulary is never lost
  // over the translation's mathematics.
  let lastValid: LlmLearningSupport | null = attempt.success ? attempt.data : null
  let missing = attempt.success ? missingPlaceholders(normalizedText, attempt.data) : []

  for (let repairCount = 0; repairCount < MAX_REPAIR_ATTEMPTS && (!attempt.success || missing.length > 0); repairCount++) {
    regenerated = true
    const error = attempt.success
      ? `referenceTranslation: keep ${missing.join(', ')} exactly as written in the translation (it stands for a displayed equation)`
      : attempt.error
    const repairPrompt = buildLearningSupportRepairPrompt(normalizedText, generation.rawText, error, candidates)
    generation = await provider.generateStructured({
      model,
      systemPrompt: repairPrompt.system,
      userPrompt: repairPrompt.user,
      jsonSchema: LEARNING_SUPPORT_JSON_SCHEMA,
      temperature,
      callLabel: `learning-support.repair.${repairCount + 1}`,
      signal: options.signal,
    })
    totalElapsedMs += generation.elapsedMs
    attempt = validate(generation.rawText)
    if (attempt.success) {
      lastValid = attempt.data
      missing = missingPlaceholders(normalizedText, attempt.data)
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

type ValidationOutcome = { success: true; data: LlmLearningSupport } | { success: false; error: string }

function validate(rawText: string): ValidationOutcome {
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
  return { success: true, data: result.data }
}
