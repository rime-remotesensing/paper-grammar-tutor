import { describe, expect, it } from 'vitest'
import { runAnalysisSession, type AnalysisSessionDeps } from '../../src/features/grammar/domain/analysisSessionController.ts'
import { reduceAnalysisSession, type AnalysisSession } from '../../src/features/grammar/domain/analysisSession.ts'
import {
  linkedCitationsForAnalysis,
  locateLinkedSuperscriptCitations,
  type LinkedCitationFragment,
  type SourceRange,
} from '../../src/features/grammar/domain/citationNormalization.ts'
import { selectGrammarAnalysisProjections } from '../../src/features/grammar/domain/equationRepresentationSelection.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { projectAnalysisSpanToSourceHighlight } from '../../src/features/grammar/domain/sourceSentenceHighlight.ts'
import { pymupdfSelectionResponseSchema } from '../../src/features/pdf/schemas/pymupdfLayout.schema.ts'
import type { LLMProvider } from '../../src/llm/types.ts'

// The superscript citations a PDF proves by its links reach the analysis as positions in the editor
// text: the layout service counts them among each fragment's superscript runs (`citationRuns`), the
// app places them in the text it puts in the editor, and uses them only while that text is unedited.

const slice = (text: string, ranges: readonly SourceRange[]) => ranges.map((r) => `${r.start}:${text.slice(r.start, r.end)}`)
const frag = (rawText: string, citationRuns: number[], filteredText = rawText.replace(/\n/g, ' ')): LinkedCitationFragment => ({ rawText, filteredText, citationRuns })

describe('linked superscript citations: placed in the editor text', () => {
  it('a linked citation and an unlinked exponent on one page', () => {
    const raw = 'Clouds mask many acquisitions⁴ and the area is 5 m² in all.'
    expect(slice(raw, locateLinkedSuperscriptCitations([frag(raw, [0])], raw))).toEqual([`${raw.indexOf('⁴')}:⁴`])
  })

  it('the same word and number several times, only one of them linked', () => {
    const raw = 'acquisitions⁴ rose,\nthe acquisitions⁴ fell and the reacquisitions⁴ stayed.'
    const text = raw.replace('\n', ' ')
    expect(slice(text, locateLinkedSuperscriptCitations([frag(raw, [1])], text))).toEqual([`${text.indexOf('acquisitions⁴ fell') + 12}:⁴`])
    // "acquisitions⁴" and "reacquisitions⁴" end alike: the linked "reacquisitions⁴" alone
    expect(slice(text, locateLinkedSuperscriptCitations([frag(raw, [2])], text))).toEqual([`${text.indexOf('reacquisitions⁴') + 14}:⁴`])
  })

  it('across pages: each fragment counts its own runs', () => {
    const a = 'the end of page one with work⁸ and'
    const b = 'page two with acquisitions⁴ and acquisitions⁴.'
    const text = `${a} ${b}`
    expect(slice(text, locateLinkedSuperscriptCitations([frag(a, []), frag(b, [0])], text))).toEqual([`${text.indexOf('⁴')}:⁴`])
    expect(slice(text, locateLinkedSuperscriptCitations([frag(a, [0]), frag(b, [1])], text))).toEqual([`${text.indexOf('⁸')}:⁸`, `${text.lastIndexOf('⁴')}:⁴`])
  })

  it('no evidence when a step adds or drops a superscript run, or a count is out of range', () => {
    const raw = 'acquisitions⁴ rose and 5 m² remained.'
    // a formula written into the editor text with a superscript of its own
    expect(locateLinkedSuperscriptCitations([frag(raw, [0])], `${raw} x²`)).toEqual([])
    // a filtered (dropped) line that held a run
    expect(locateLinkedSuperscriptCitations([frag(`Header³\n${raw}`, [1], raw)], raw)).toEqual([])
    expect(locateLinkedSuperscriptCitations([frag(raw, [5])], raw)).toEqual([])
    // the native browser text (plain digits, no runs) never receives evidence
    expect(locateLinkedSuperscriptCitations([frag('acquisitions4 rose', [])], 'acquisitions4 rose')).toEqual([])
  })
})

describe('linked superscript citations: only for the unedited selection text', () => {
  const text = '  acquisitions⁴ rose, the acquisitions⁴ fell.\n'
  const evidence = { text, ranges: [{ start: text.indexOf('⁴'), end: text.indexOf('⁴') + 1 }] }

  it('shifts to the trimmed analysis text', () => {
    const source = text.trim()
    expect(slice(source, linkedCitationsForAnalysis(evidence, text))).toEqual([`${source.indexOf('⁴')}:⁴`])
  })

  it('is dropped after any manual edit, even one that keeps the superscripts', () => {
    expect(linkedCitationsForAnalysis(evidence, text.replace('rose', 'grew'))).toEqual([])
    expect(linkedCitationsForAnalysis(evidence, 'the acquisitions⁴ fell, acquisitions⁴ rose.')).toEqual([])
    expect(linkedCitationsForAnalysis(null, text)).toEqual([])
  })
})

const SOURCE = 'Clouds mask many acquisitions⁴ in humid regions.'
const LINKED = [{ start: SOURCE.indexOf('⁴'), end: SOURCE.indexOf('⁴') + 1 }]
const NO_PROVIDER: LLMProvider = {
  listModels: async () => [],
  healthCheck: async () => ({ ok: true, message: 'ok' }),
  generateStructured: async () => { throw new Error('not called') },
}

async function projectedTexts(deps: Partial<AnalysisSessionDeps>, linkedCitations?: readonly SourceRange[]) {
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
  it('the layout fragments default to no linked runs (an older service)', () => {
    const base = { startBlockId: 'a', endBlockId: 'b', sameBlock: false, reconstructedText: 'x', fragments: [{ pageNumber: 1, text: 'x' }] }
    expect(pymupdfSelectionResponseSchema.parse(base).fragments[0]!.citationRuns).toEqual([])
    const linked = { ...base, fragments: [{ pageNumber: 1, text: 'x', citationRuns: [0, 2] }] }
    expect(pymupdfSelectionResponseSchema.parse(linked).fragments[0]!.citationRuns).toEqual([0, 2])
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

  it('keeps the source highlight exact around a removed linked run', () => {
    const p = projectSentenceForGrammarAnalysis(SOURCE, LINKED)
    const from = p.text.indexOf('many')
    expect(projectAnalysisSpanToSourceHighlight(SOURCE, p, { start: from, end: p.text.indexOf(' in') + 3 }).activeRuns)
      .toEqual([{ start: SOURCE.indexOf('many'), end: SOURCE.indexOf('⁴') }, { start: SOURCE.indexOf('⁴') + 1, end: SOURCE.indexOf(' in') + 3 }])
  })
})
