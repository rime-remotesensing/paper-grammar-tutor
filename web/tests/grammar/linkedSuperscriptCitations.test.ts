import { describe, expect, it } from 'vitest'
import { runAnalysisSession, type AnalysisSessionDeps } from '../../src/features/grammar/domain/analysisSessionController.ts'
import { reduceAnalysisSession, type AnalysisSession } from '../../src/features/grammar/domain/analysisSession.ts'
import { selectGrammarAnalysisProjections } from '../../src/features/grammar/domain/equationRepresentationSelection.ts'
import { pymupdfSelectionResponseSchema } from '../../src/features/pdf/schemas/pymupdfLayout.schema.ts'
import type { LLMProvider } from '../../src/llm/types.ts'

// The superscript citations a PDF proves by its links reach every analysis input (Stanza / Tree,
// Reading Guide, Qwen / PLaMo); without them a single superscript number is kept.
const SOURCE = 'Clouds mask many acquisitions⁴ in humid regions.'
const LINKED = ['acquisitions⁴']
const NO_PROVIDER: LLMProvider = {
  listModels: async () => [],
  healthCheck: async () => ({ ok: true, message: 'ok' }),
  generateStructured: async () => { throw new Error('not called') },
}

async function projectedTexts(deps: Partial<AnalysisSessionDeps>, linkedCitations?: readonly string[]) {
  let state: AnalysisSession | null = null
  await runAnalysisSession({
    requestId: 1, sourceText: SOURCE, linkedCitations, provider: NO_PROVIDER, model: 'm', temperature: 0.1,
    dispatch: (a) => { state = reduceAnalysisSession(state, a) }, isCurrent: () => true,
    deps: {
      selectProjections: selectGrammarAnalysisProjections,
      analyzeSyntax: async () => { throw new Error('offline') },
      analyzeGrammar: async () => ({ success: false, error: 'offline' }) as never,
      now: () => 0,
      ...deps,
    },
  })
  const s = state as AnalysisSession | null
  return [s?.projection?.text, s?.llmProjection?.text]
}

describe('linked superscript citations: from the layout response to the analysis inputs', () => {
  it('the layout response defaults to no linked citations (an older service)', () => {
    const base = { startBlockId: 'a', endBlockId: 'b', sameBlock: false, reconstructedText: 'x', fragments: [] }
    expect(pymupdfSelectionResponseSchema.parse(base).citationSuperscripts).toEqual([])
    expect(pymupdfSelectionResponseSchema.parse({ ...base, citationSuperscripts: LINKED }).citationSuperscripts).toEqual(LINKED)
  })

  it('removes a linked citation from the Stanza and LLM texts', async () => {
    expect(await projectedTexts({}, LINKED)).toEqual(['Clouds mask many acquisitions in humid regions.', 'Clouds mask many acquisitions in humid regions.'])
  })

  it('keeps it without link evidence', async () => {
    expect(await projectedTexts({})).toEqual([SOURCE, SOURCE])
  })

  it('the fallback projections use the link evidence as well', async () => {
    expect(await projectedTexts({ selectProjections: async () => { throw new Error('unavailable') } }, LINKED))
      .toEqual(['Clouds mask many acquisitions in humid regions.', 'Clouds mask many acquisitions in humid regions.'])
  })
})
