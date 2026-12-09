import { SYNTAX_AUTHORITY_VERSION } from './analyzeSyntaxAuthority.ts'
import { LLM_CONTEXT_TOKENS } from '../../../config/settings.ts'
import { READING_GUIDE_PROMPT_VERSION } from '../../../llm/prompts/readingGuidePrompt.ts'
import { AbortableCache, isCancellation } from '../../../llm/abortableCache.ts'
import { recordStageTiming } from '../../../llm/timing.ts'
import type { LLMProvider } from '../../../llm/types.ts'
import type { SentenceCore, Span } from '../schemas/grammarAnalysis.schema.ts'
import type { ReadingGuide } from '../schemas/readingGuide.schema.ts'
import { analyzeReadingGuide } from './ReadingGuideAnalyzer.ts'
import type { TreeReadingTarget } from './treeReadingTargets.ts'
import { treeReadingTargetSignature } from './treeReadingTargets.ts'

export type ReadingGuideOutcome =
  | { success: true; readingGuide: ReadingGuide; invalidTargetIds: string[]; duplicateTargetIds: string[] }
  | { success: false; error: string }

export interface ReadingGuideCacheKey {
  /** Normalized sentence used for prompt context and Expression grounding. */
  originalText: string
  model: string
  /** Effective core remains a defensive invalidation trigger alongside the authoritative
   * Tree-target signature. */
  sentenceCore: SentenceCore
  targets: readonly TreeReadingTarget[]
  /** Phase 3C: the parsed-words line (word/UPOS) given to the LLM; part of the cache key. */
  parsedWords?: string | null
  /** Phase 7: expression candidates from the parse; part of the cache key. */
  expressionCandidates?: readonly string[]
}

export interface GetReadingGuideParams extends ReadingGuideCacheKey {
  provider: LLMProvider
  temperature: number
  /** Phase 3E: the caller's cancellation; the LLM request is aborted when no caller needs it. */
  signal?: AbortSignal
}

/**
 * In-memory Reading Guide cache, entirely separate from the OCR page caches
 * (paddleOcrService.ts / highResPageCache.ts / ocrService.ts) and from the independent
 * PredicateStructure cache (predicateStructureService.ts, Prototype 2.3C item 26) — a
 * different module-level Map. Values are promises so concurrent requests for the same key
 * share one LLM call instead of firing it twice.
 */
const cache = new AbortableCache<ReadingGuideOutcome>()

export function resetReadingGuideCache(): void {
  cache.clear()
}

/** Phase 3E: started / shared / cancelled counts (evaluation). */
export function readingGuideCacheStats() {
  return cache.stats
}

function spanKey(span: Span | null): string {
  return span ? `${span.start}:${span.end}:${span.text}` : 'null'
}

/** Field-by-field, not JSON.stringify — deterministic regardless of object key order,
 * and changes whenever any constituent of the core (including its resolved offsets)
 * changes, which is exactly what should invalidate a cached Reading Guide. */
function cacheKeyOf({ originalText, model, sentenceCore, targets, parsedWords, expressionCandidates }: ReadingGuideCacheKey): string {
  return [
    `rg-v${READING_GUIDE_PROMPT_VERSION}`,
    // Phase 5: the targets / facts come from this parser's analysis
    SYNTAX_AUTHORITY_VERSION,
    originalText,
    model,
    sentenceCore.pattern,
    spanKey(sentenceCore.subject),
    spanKey(sentenceCore.subjectHead),
    spanKey(sentenceCore.verb),
    spanKey(sentenceCore.indirectObject),
    spanKey(sentenceCore.object),
    spanKey(sentenceCore.complement),
    treeReadingTargetSignature(targets),
    parsedWords ?? '',
    (expressionCandidates ?? []).join('␞'),
  ].join('|')
}

/**
 * Runs (or reuses) ReadingGuide for text/model/effective-core/final-target identity.
 */
export async function getReadingGuide(params: GetReadingGuideParams): Promise<ReadingGuideOutcome> {
  const key = cacheKeyOf(params)
  const startedAt = performance.now()
  try {
    // A failed generation is not remembered -- the next 再試行 gets a clean retry.
    return await cache.run(key, async (signal) => {
      const outcome = await analyzeReadingGuide({
        provider: params.provider,
        model: params.model,
        sentence: params.originalText,
        targets: params.targets,
        temperature: params.temperature,
        parsedWords: params.parsedWords ?? null,
        expressionCandidates: params.expressionCandidates ?? [],
        contextTokens: LLM_CONTEXT_TOKENS,
        signal,
      })
      recordStageTiming('reading guide + expressions LLM', performance.now() - startedAt)
      return outcome
    }, params.signal, (outcome) => outcome.success)
  } catch (error) {
    return { success: false, error: isCancellation(error) ? 'cancelled' : 'ReadingGuide failed' }
  }
}
