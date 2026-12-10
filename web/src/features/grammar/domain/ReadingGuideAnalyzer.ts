import { MAX_REPAIR_ATTEMPTS } from '../../../config/settings.ts'
import { patternOrText } from './expressionCandidates.ts'
import { restoreSourceFormulas } from './formulaFidelity.ts'
import { readingGuideJsonSchemaFor } from '../schemas/readingGuide.jsonSchema.ts'
import { llmReadingGuideSchema, type ReadingGuide } from '../schemas/readingGuide.schema.ts'
import type { LLMProvider } from '../../../llm/types.ts'
import {
  buildReadingGuidePrompt,
  buildReadingGuideRepairPrompt,
} from '../../../llm/prompts/readingGuidePrompt.ts'
import { tryParseJson } from '../../../utils/jsonExtract.ts'
import { readingGuideCharBudget } from '../../../llm/prompts/readingGuidePrompt.ts'
import { restoreEquationPlaceholdersForDisplay } from './equationPlaceholder.ts'
import { groundReadingGuide, isWrongLanguageNote } from './readingGuideGrounding.ts'
import type { TreeReadingTarget } from './treeReadingTargets.ts'

export interface AnalyzeReadingGuideOptions {
  provider: LLMProvider
  model: string
  /** Normalized sentence authority. Only Expressions are text-grounded; reading notes use
   * application-supplied target IDs. */
  sentence: string
  targets: readonly TreeReadingTarget[]
  temperature: number
  /** Phase 3C: "word/UPOS" line of the parse, or null. */
  parsedWords?: string | null
  /** Phase 7: expression candidates from the parse ("text" (kind) lines). */
  expressionCandidates?: readonly string[]
  /** Context length (tokens) of the request; also sizes the prompt budget. Absent: 4096 budget. */
  contextTokens?: number
  /** Phase 3E: cancels the LLM call(s). */
  signal?: AbortSignal
}

export type AnalyzeReadingGuideResult =
  | { success: true; readingGuide: ReadingGuide; invalidTargetIds: string[]; duplicateTargetIds: string[] }
  | { success: false; error: string }

/**
 * Orchestrates the single ReadingGuide call after final Tree targets exist: prompt -> LLM
 * -> JSON parse -> Zod -> target-ID validation / Expression grounding -> ReadingGuide.
 * One repair attempt remains available for malformed JSON/schema output. Unknown IDs are
 * safely reported and dropped; they do not trigger a second semantic generation.
 *
 * Never throws for LLM-quality problems; always resolves to a Result so a Reading Guide
 * failure can be shown as a narrow, retryable UI state without disturbing the
 * already-displayed GrammarAnalysis/sentenceCore or the independent structure tree.
 */
export async function analyzeReadingGuide(
  options: AnalyzeReadingGuideOptions,
): Promise<AnalyzeReadingGuideResult> {
  const { provider, model, sentence, targets, temperature } = options
  const parsedWords = options.parsedWords ?? null
  const jsonSchema = readingGuideJsonSchemaFor(targets.map((t) => t.targetId))

  const charBudget = readingGuideCharBudget(options.contextTokens)
  const expressionCandidates = options.expressionCandidates ?? []
  const prompt = buildReadingGuidePrompt(sentence, targets, parsedWords, charBudget, expressionCandidates)
  let generation = await provider.generateStructured({
    model,
    systemPrompt: prompt.system,
    userPrompt: prompt.user,
    jsonSchema,
    temperature,
    callLabel: 'reading-guide.initial',
    signal: options.signal,
    ...(options.contextTokens ? { contextTokens: options.contextTokens } : {}),
  })

  let attempt = validate(generation.rawText, sentence, targets)

  for (let repairCount = 0; repairCount < MAX_REPAIR_ATTEMPTS && !attempt.success; repairCount++) {
    const repairPrompt = buildReadingGuideRepairPrompt(sentence, targets, generation.rawText, attempt.error, parsedWords, charBudget, expressionCandidates)
    generation = await provider.generateStructured({
      model,
      systemPrompt: repairPrompt.system,
      userPrompt: repairPrompt.user,
      jsonSchema,
      temperature,
      callLabel: `reading-guide.repair.${repairCount + 1}`,
      signal: options.signal,
      ...(options.contextTokens ? { contextTokens: options.contextTokens } : {}),
    })
    attempt = validate(generation.rawText, sentence, targets)
  }

  if (!attempt.success) {
    return { success: false, error: attempt.error }
  }

  // Phase 7: Qwen sometimes writes the notes in Chinese; they are dropped by grounding and the
  // reader gets no reading for those targets. When several notes were in the wrong language, one
  // more call asks for them again in Japanese; the result with more valid notes is kept.
  if (attempt.wrongLanguage >= LANGUAGE_REPAIR_MIN_NOTES) {
    const languagePrompt = buildReadingGuidePrompt(sentence, targets, parsedWords, charBudget, expressionCandidates)
    const retry = await provider.generateStructured({
      model,
      systemPrompt: languagePrompt.system,
      userPrompt: `${languagePrompt.user}\n\n${LANGUAGE_REPAIR_INSTRUCTION}`,
      jsonSchema,
      temperature,
      callLabel: 'reading-guide.language-repair',
      signal: options.signal,
      ...(options.contextTokens ? { contextTokens: options.contextTokens } : {}),
    })
    const repaired = validate(retry.rawText, sentence, targets)
    if (repaired.success) {
      // notes and expressions are each taken from the answer with more valid ones (a Chinese
      // expression is dropped as well, so the repair may bring back expressions only)
      const first = attempt
      const steps = repaired.readingGuide.readingSteps.length > first.readingGuide.readingSteps.length ? repaired : first
      const exprs = repaired.readingGuide.expressions.length > first.readingGuide.expressions.length ? repaired : first
      attempt = { ...steps, readingGuide: { readingSteps: steps.readingGuide.readingSteps, expressions: exprs.readingGuide.expressions } }
    }
  }

  return {
    success: true,
    readingGuide: attempt.readingGuide,
    invalidTargetIds: attempt.invalidTargetIds,
    duplicateTargetIds: attempt.duplicateTargetIds,
  }
}

/** Phase 7: notes in the wrong language that trigger one language repair call. */
const LANGUAGE_REPAIR_MIN_NOTES = 2
const LANGUAGE_REPAIR_INSTRUCTION = `LANGUAGE: your previous answer wrote notes in Chinese. Write EVERY readingSteps note in
natural Japanese (日本語), the language of a Japanese textbook: Japanese grammar terms
(主語, 述語, 目的語, 修飾する, 〜を表す), hiragana particles, never Chinese words or characters
(谓语, 目的语, 修饰, 表示…的, 这, 个) and never an English sentence.`

type ValidationOutcome =
  | { success: true; readingGuide: ReadingGuide; invalidTargetIds: string[]; duplicateTargetIds: string[]; wrongLanguage: number }
  | { success: false; error: string }

function validate(rawText: string, sentence: string, targets: readonly TreeReadingTarget[]): ValidationOutcome {
  const parsed = tryParseJson(rawText)
  if ('error' in parsed) {
    return { success: false, error: `JSONとして解析できませんでした: ${parsed.error}` }
  }
  // Phase 1: with no Tree targets (no displayable syntax structure, e.g. a paper title), every
  // reading note would be unanchored by definition -- the model then tends to invent empty
  // targetIds, which used to fail schema validation and take the (still useful, sentence-wide)
  // expressions down with them. Reading notes are discarded before validation in that case.
  let value = targets.length === 0 && parsed.value && typeof parsed.value === 'object' && !Array.isArray(parsed.value)
    ? { ...(parsed.value as Record<string, unknown>), readingSteps: [] }
    : parsed.value
  // Phase 3 final: readingSteps keyed by targetId ({"tree-0": "...", ...}); an empty note means
  // "no note for this target". Converted to the array form validated below.
  const steps = value && typeof value === 'object' ? (value as Record<string, unknown>).readingSteps : undefined
  if (steps && typeof steps === 'object' && !Array.isArray(steps)) {
    value = {
      ...(value as Record<string, unknown>),
      readingSteps: Object.entries(steps as Record<string, unknown>)
        .filter(([, guidance]) => typeof guidance === 'string' && guidance.trim() !== '')
        .map(([targetId, guidance]) => ({ targetId, guidance })),
    }
  }
  const result = llmReadingGuideSchema.safeParse(value)
  if (!result.success) {
    return { success: false, error: formatZodIssues(result.error.issues) }
  }
  const grounded = groundReadingGuide(result.data, sentence, targets)
  // notes and expressions in the wrong language (an expression whose meaning / function is Chinese
  // is dropped by grounding just like a note)
  const wrongLanguage = result.data.readingSteps.filter((s) => isWrongLanguageNote(s.guidance)).length
    + result.data.expressions.filter((e) => isWrongLanguageNote(e.meaning) || isWrongLanguageNote(e.function)).length
  // Phase 3C: the LLM sees "[EQUATION_n]"; every generated free-text field shows the source "[式 (n)]"
  // (expression text / offsets stay in the LLM-text coordinates they were grounded in)
  const restore = restoreEquationPlaceholdersForDisplay
  return {
    success: true,
    readingGuide: {
      // Phase 7: formulas respelled by the model are restored to the sentence's own text
      readingSteps: grounded.readingGuide.readingSteps.map((s) => ({ ...s, guidance: restore(restoreSourceFormulas(s.guidance, sentence)) })),
      expressions: grounded.readingGuide.expressions.map((e) => ({ ...e, pattern: restore(patternOrText(e.pattern, e.text)), meaning: restore(restoreSourceFormulas(e.meaning, sentence)), function: restore(restoreSourceFormulas(e.function, sentence)) })),
    },
    invalidTargetIds: grounded.invalidTargetIds,
    duplicateTargetIds: grounded.duplicateTargetIds,
    wrongLanguage,
  }
}

function formatZodIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .map((issue) => {
      const path = issue.path.join('.')
      return path ? `${path}: ${issue.message}` : issue.message
    })
    .join('; ')
}
