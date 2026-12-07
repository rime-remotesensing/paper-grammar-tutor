export interface AdapterContext {
  text: string
  provider: any
  model: string
  temperature: number
  /** Dynamically imports `<srcRoot>/<relPath>` modules and merges their exports. */
  load: (relPaths: string[]) => Promise<Record<string, any>>
}

export type SkeletonState =
  | 'skeleton'            // S/V/(O/C)/pattern rendered
  | 'core-failure'        // baseline "文の骨格を確定できませんでした" (and phase1 when Stanza ok but S/V missing)
  | 'no-main-predicate'   // phase1: Stanza parsed fine, no main-clause predicate -> explanatory note
  | 'syntax-unavailable'  // phase1: syntax service failure -> explicit notice
  | 'validation-failed'   // phase1: grounding invariants rejected the syntax -> undetermined
  | 'analysis-error'      // whole analysis failed (error banner)

export interface DisplayedSkeleton {
  state: SkeletonState
  message?: string
  subject?: string | null
  subjectHead?: string | null
  verb?: string | null
  indirectObject?: string | null
  object?: string | null
  complement?: string | null
  pattern?: string | null
  spans?: Record<string, { text: string; start: number; end: number } | null>
}

export interface PipelineRecord {
  input: { trimmed: string; analysisText: string; readingGuideText: string; projection: any; equationRepresentation?: string }
  analysisMs: number
  readingSupportMs: number
  pipeline: Record<string, unknown> | null
  display: {
    skeleton: DisplayedSkeleton
    tree: { shown: boolean; nodes: unknown[] }
    vocabularyShown: boolean
    expressionsStatus: 'not-started' | 'success' | 'error'
    readingGuide?: unknown
    vocabulary?: unknown
    referenceTranslation: string | null
  } | null
  error: string | null
}
