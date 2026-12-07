import { MAX_REPAIR_ATTEMPTS } from '../../../config/settings.ts'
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
import { groundReadingGuide } from './readingGuideGrounding.ts'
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
  const prompt = buildReadingGuidePrompt(sentence, targets, parsedWords, charBudget)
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
    const repairPrompt = buildReadingGuideRepairPrompt(sentence, targets, generation.rawText, attempt.error, parsedWords, charBudget)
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

  return {
    success: true,
    readingGuide: attempt.readingGuide,
    invalidTargetIds: attempt.invalidTargetIds,
    duplicateTargetIds: attempt.duplicateTargetIds,
  }
}

type ValidationOutcome =
  | { success: true; readingGuide: ReadingGuide; invalidTargetIds: string[]; duplicateTargetIds: string[] }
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
  // Phase 3C: the LLM sees "[EQUATION_n]"; every generated free-text field shows the source "[式 (n)]"
  // (expression text / offsets stay in the LLM-text coordinates they were grounded in)
  const restore = restoreEquationPlaceholdersForDisplay
  return {
    success: true,
    readingGuide: {
      readingSteps: grounded.readingGuide.readingSteps.map((s) => ({ ...s, guidance: restore(s.guidance) })),
      expressions: grounded.readingGuide.expressions.map((e) => ({ ...e, pattern: restore(e.pattern), meaning: restore(e.meaning), function: restore(e.function) })),
    },
    invalidTargetIds: grounded.invalidTargetIds,
    duplicateTargetIds: grounded.duplicateTargetIds,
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
