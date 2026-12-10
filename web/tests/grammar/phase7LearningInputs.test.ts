import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { LLM_CONTEXT_TOKENS } from '../../src/config/settings.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { projectSentenceForLearningSupport } from '../../src/features/grammar/domain/llmInputProjection.ts'
import { buildCanonicalSyntax } from '../../src/features/grammar/domain/syntax/buildCanonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from '../../src/features/grammar/domain/syntax/legacyProjection.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import type { SyntaxTrackResult } from '../../src/features/grammar/domain/syntaxTrack.ts'
import { vocabularyCandidateUnits } from '../../src/features/grammar/domain/vocabularyCandidates.ts'
import { expressionCandidates } from '../../src/features/grammar/domain/expressionCandidates.ts'
import { learningSupportContextOf } from '../../src/features/grammar/domain/learningSupportContext.ts'
import { containsSimplifiedChineseCharacters } from '../../src/features/grammar/domain/japaneseLanguagePurity.ts'
import { isWrongLanguageNote } from '../../src/features/grammar/domain/readingGuideGrounding.ts'
import { analyzeReadingGuide } from '../../src/features/grammar/domain/ReadingGuideAnalyzer.ts'
import { deriveTreeReadingTargets } from '../../src/features/grammar/domain/treeReadingTargets.ts'
import { buildLearningSupportPrompt } from '../../src/llm/prompts/learningSupportPrompt.ts'
import { buildReadingGuidePrompt } from '../../src/llm/prompts/readingGuidePrompt.ts'
import { OllamaProvider } from '../../src/llm/providers/ollama/OllamaProvider.ts'
import type { LLMProvider } from '../../src/llm/types.ts'
import { resolveSpanAfter } from '../../src/utils/spanMatch.ts'
import { repairLatexEscapes, tryParseJson } from '../../src/utils/jsonExtract.ts'

/** Phase 7 — learning-support inputs from the parse (recorded product Stanza parses, accurate-dep). */
const FIXTURE: { cases: Array<{ source: string; analysis: string; tokens: StanzaToken[] }> } = JSON.parse(readFileSync(new URL('../fixtures/phase7Parses.json', import.meta.url), 'utf8'))

function parsed(prefix: string) {
  const c = FIXTURE.cases.find((x) => x.source.startsWith(prefix))!
  const analysis = projectSentenceForGrammarAnalysis(c.source)
  expect(analysis.text).toBe(c.analysis)
  const llm = projectSentenceForLearningSupport(c.source)
  const csr = buildCanonicalSyntax(analysis.text, c.tokens, { projection: analysis })
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  const syntax = { analysisText: analysis.text, syntaxAuthority: { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }, coreSet, core: null, stanzaTokens: c.tokens, syntax: csr } as unknown as SyntaxTrackResult
  return { source: c.source, analysis, llm, syntax }
}
const units = (prefix: string) => { const p = parsed(prefix); return vocabularyCandidateUnits(p.syntax, p.analysis, p.llm) }
const frames = (prefix: string) => { const p = parsed(prefix); return expressionCandidates(p.syntax, p.analysis, p.llm).map((c) => c.text) }

describe('vocabulary spans are whole words', () => {
  it('"form" binds to the word form, never inside "perform"', () => {
    const s = 'GPR and SparseGPR perform inference of the form'
    const r = resolveSpanAfter(s, 'form', 0)
    expect(s.slice(r.start - 4, r.end)).toBe('the form')
  })
  it('a word that only occurs inside a longer word is not resolved', () => {
    expect(resolveSpanAfter('They perform well.', 'form', 0).resolved).toBe(false)
  })
})

describe('vocabulary candidates carry the parse', () => {
  it('a verb is marked as a verb with its base form', () => {
    const models = units('The proposed framework').find((u) => u.text === 'models')!
    expect(models.note).toBe('verb, base form "model"')
  })
  it('"form" and "perform" keep their own word classes', () => {
    const u = units('GPR and SparseGPR')
    expect(u.find((x) => x.text === 'form')!.note).toBe('noun')
    expect(u.find((x) => x.text === 'perform')!.note).toBe('verb')
  })
  it('a hyphenated word is one unit, never split', () => {
    const u = units('The sensor records').map((x) => x.text)
    expect(u).toContain('near-infrared')
    expect(u).not.toContain('near')
    expect(u).not.toContain('infrared')
  })
  it('a term with its abbreviation is one unit', () => {
    expect(units('The normalized burn ratio').map((x) => x.text)).toContain('normalized burn ratio (NBR)')
  })
  it('a noun in the shape of a complex preposition keeps its place, with the frame in its note', () => {
    // never removed: the same shape is an ordinary phrase too ("in variations of")
    expect(units('This method cannot').find((x) => x.text === 'respect')!.note).toContain('inside "with respect to"')
    expect(units('We evaluate the methods').find((x) => x.text === 'terms')!.note).toContain('inside "in terms of"')
  })
})

describe('expression candidates from the parse', () => {
  it.each([
    ['However, the uncertainty', 'associated with'],
    ['This method cannot', 'with respect to'],
    ['We evaluate the methods', 'in terms of'],
    ['For the classifier', 'either Gaussian or Laplacian'],
    ['This is not only', 'not only cheap in practice but also'],
    ['Finally, cloud masking', 'makes it possible to'],
    ['Cloud contamination', 'accounts for'],
    ['The model is capable', 'is capable of'],
    ['Consider a sensor', 'where $x$ is the incoming radiance'],
  ])('%s… -> "%s"', (prefix, expected) => {
    expect(frames(prefix)).toContain(expected)
  })
  it('a pattern copied from a candidate label is replaced by the expression itself', async () => {
    const { patternOrText } = await import('../../src/features/grammar/domain/expressionCandidates.ts')
    expect(patternOrText('past participle + preposition', 'increased by')).toBe('increased by ~')
    expect(patternOrText('be based on ~', 'is based on')).toBe('be based on ~')
  })
  it('plain sentences get no invented frame', () => {
    expect(frames('The proposed framework')).toEqual([])
  })
})

describe('learning-support context and prompt', () => {
  it('the structure lines name each part and what it attaches to', () => {
    const p = parsed('However, the uncertainty')
    const ctx = learningSupportContextOf(p.syntax, p.analysis, p.llm, p.source)
    expect(ctx.structure).toContain('"associated with burned area estimation": 過去分詞句（名詞を修飾） -> attaches to "the uncertainty"')
    expect(ctx.candidateNotes.remains).toBe('verb, base form "remain"')
  })
  it('the prompt shows each candidate with its word class and the structure, and the rules', () => {
    const p = parsed('The proposed framework')
    const ctx = learningSupportContextOf(p.syntax, p.analysis, p.llm, p.source)
    const prompt = buildLearningSupportPrompt(p.llm.text, Object.keys(ctx.candidateNotes), ctx)
    expect(prompt.user).toContain('- models   (verb, base form "model")')
    expect(prompt.user).toContain('Sentence structure from the parser')
    expect(prompt.system).toContain('Never expand an abbreviation')
  })
  it('the Reading Guide prompt lists the expression candidates', () => {
    const prompt = buildReadingGuidePrompt('Cloud contamination accounts for most errors.', [], null, undefined, ['"accounts for" (verb + preposition)'])
    expect(prompt.user).toContain('Expression candidates found by the parser')
    expect(prompt.user).toContain('- "accounts for" (verb + preposition)')
  })
})

describe('LLM output repair', () => {
  it('LaTeX written without escaped backslashes is restored inside formulas only', () => {
    const parsedJson = tryParseJson('{"a":"$\\rho_{\\text{NIR}}$ と \\frac 以外の改行\\nはそのまま"}')
    expect('value' in parsedJson && (parsedJson.value as { a: string }).a).toBe('$\\rho_{\\text{NIR}}$ と \frac 以外の改行\nはそのまま')
    // TAB + "heta" inside a formula was "\theta"; a TAB outside a formula stays a TAB
    expect(repairLatexEscapes('$x + \theta$ と\tタブ')).toBe('$x + \\theta$ と\tタブ')
  })
  it('Chinese notes are recognised (simplified-only characters, not shared kanji)', () => {
    expect(containsSimplifiedChineseCharacters('被烧区域の時間的動態')).toBe(true)
    expect(containsSimplifiedChineseCharacters('焼失域の区域と写真')).toBe(false)
    expect(isWrongLanguageNote('analyze は谓语动词，表示动作。')).toBe(true)
    expect(isWrongLanguageNote('analyze は述語です。')).toBe(false)
  })
  it('notes written in Chinese are asked for once more in Japanese', async () => {
    const S = 'The images show strong signals.'
    const targets = deriveTreeReadingTargets([
      { role: 'subject', text: 'The images', start: 0, end: 10, children: [] },
      { role: 'object', text: 'strong signals', start: 16, end: 30, children: [] },
    ] as never, S)
    const [a, b] = targets.map((t) => t.targetId)
    expect(b).toBeDefined()
    const answers = [
      JSON.stringify({ readingSteps: { [a!]: 'The images 是主语。', [b!]: 'strong signals 是宾语，表示信号。' }, expressions: [] }),
      JSON.stringify({ readingSteps: { [a!]: 'The images が主語です。', [b!]: 'strong signals が目的語です。' }, expressions: [] }),
    ]
    const labels: string[] = []
    const provider: LLMProvider = {
      async listModels() { return [] },
      async healthCheck() { return { ok: true, message: 'ok' } },
      async generateStructured(req) { labels.push(req.callLabel ?? ''); return { rawText: answers[labels.length - 1]!, elapsedMs: 1 } },
    }
    const out = await analyzeReadingGuide({ provider, model: 'm', sentence: S, targets, temperature: 0.1 })
    expect(labels).toEqual(['reading-guide.initial', 'reading-guide.language-repair'])
    expect(out.success && out.readingGuide.readingSteps.map((s) => s.guidance)).toEqual(['The images が主語です。', 'strong signals が目的語です。'])
  })
})

describe('translation repair', () => {
  it('a formula the model respelled (\\text for \\mathrm, spacing) is restored to the source without another call', async () => {
    const { analyzeLearningSupport } = await import('../../src/features/grammar/domain/LearningSupportAnalyzer.ts')
    const S = 'where $\\rho_{\\mathrm{NIR}}$ is the reflectance.'
    let calls = 0
    const provider: LLMProvider = {
      async listModels() { return [] },
      async healthCheck() { return { ok: true, message: 'ok' } },
      async generateStructured() { calls++; return { rawText: JSON.stringify({ vocabulary: [{ word: 'reflectance', contextualMeaning: '反射率', kind: 'technicalTerm' }], referenceTranslation: 'ここで$\\rho_{ \\text{NIR}}$は反射率である。' }), elapsedMs: 1 } },
    }
    const out = await analyzeLearningSupport({ provider, model: 'm', sentence: S, temperature: 0.1 })
    expect(calls).toBe(1)
    expect(out.analysis.referenceTranslation).toBe('ここで$\\rho_{\\mathrm{NIR}}$は反射率である。')
  })
  it('an inline formula left out of the translation is asked for once more, character for character', async () => {
    const { analyzeLearningSupport } = await import('../../src/features/grammar/domain/LearningSupportAnalyzer.ts')
    const S = 'where $\\rho_{\\mathrm{NIR}}$ is the reflectance.'
    const answers = [
      JSON.stringify({ vocabulary: [{ word: 'reflectance', contextualMeaning: '反射率', kind: 'technicalTerm' }], referenceTranslation: 'ここで近赤外の値は反射率である。' }),
      JSON.stringify({ vocabulary: [{ word: 'reflectance', contextualMeaning: '反射率', kind: 'technicalTerm' }], referenceTranslation: 'ここで$\\rho_{\\mathrm{NIR}}$は反射率である。' }),
    ]
    const prompts: string[] = []
    const provider: LLMProvider = {
      async listModels() { return [] },
      async healthCheck() { return { ok: true, message: 'ok' } },
      async generateStructured(req) { prompts.push(req.userPrompt); return { rawText: answers[prompts.length - 1]!, elapsedMs: 1 } },
    }
    const out = await analyzeLearningSupport({ provider, model: 'm', sentence: S, temperature: 0.1 })
    expect(prompts).toHaveLength(2)
    expect(prompts[1]).toContain('copy these inline formulas character for character')
    expect(out.analysis.referenceTranslation).toBe('ここで$\\rho_{\\mathrm{NIR}}$は反射率である。')
  })
})

describe('formula fidelity', () => {
  it('LaTeX delimiters \\( \\) are written as the $...$ the app renders, and restored to the source', async () => {
    const { restoreSourceFormulas } = await import('../../src/features/grammar/domain/formulaFidelity.ts')
    const S = 'Here $\\mathbf{x}$ and $\\mathbf{y}$ are the input and output vectors.'
    expect(restoreSourceFormulas('ここで、\\( \\mathbf{x} \\)と\\(\\mathbf{y}\\)は入力と出力である。', S)).toBe('ここで、$\\mathbf{x}$と$\\mathbf{y}$は入力と出力である。')
    // a formula with other content stays as written
    expect(restoreSourceFormulas('$\\text{N}(0, 1)$', 'from $\\mathcal{N}(0, 1)$')).toBe('$\\text{N}(0, 1)$')
  })
})

describe('formulas in LLM text are rendered', () => {
  it('a reading note quoting a formula shows it with KaTeX, never as LaTeX source', async () => {
    const React = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { TreeContextualReadingPanel } = await import('../../src/features/grammar/components/TreeContextualReadingPanel.tsx')
    const target = { targetId: 't1', displayText: 'where $u$ is the input' }
    const html = renderToStaticMarkup(React.createElement(TreeContextualReadingPanel, {
      hasActiveNode: true, activeTarget: target as never, readingGuideStatus: 'success', onRetry: () => {},
      readingSteps: [{ targetId: 't1', guidance: '$\\rho_{\\mathrm{NIR}}$ の説明を加える関係節。' }],
    } as never))
    expect(html).toContain('class="katex"')
    expect(html.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '')).not.toContain('\\mathrm')
  })
})

describe('vocabulary role text never shows an analysis stand-in', () => {
  it('the clause after a display formula is said to modify 数式, not "formula"', async () => {
    const { classifyVocabularyItem, sourceTokensOf } = await import('../../src/features/grammar/domain/vocabularyGrammar.ts')
    const ndvi: { source: string; tokens: StanzaToken[] } = JSON.parse(readFileSync(new URL('../fixtures/phase6NdviParse.json', import.meta.url), 'utf8'))
    const projection = projectSentenceForGrammarAnalysis(ndvi.source)
    const at = ndvi.source.indexOf('represent')
    const g = classifyVocabularyItem({ start: at, end: at + 'represent'.length }, sourceTokensOf(ndvi.tokens, projection), ndvi.tokens)
    expect(g.clauseRole).toContain('数式')
    expect(g.clauseRole).not.toContain('formula')
  })
})

describe('Phase 7 final fixes', () => {
  const S = 'Although biomass burning contributes substantially to global carbon emissions, small and short-lived fires are often overlooked because of the limited spatial and temporal resolution of satellite observations.'
  it('a compound adjective coordinated with an adjective is no clause predicate', async () => {
    const { classifyVocabularyItem, sourceTokensOf } = await import('../../src/features/grammar/domain/vocabularyGrammar.ts')
    const p = parsed('Although biomass burning')
    const at = S.indexOf('short-lived')
    const tokens = p.syntax.stanzaTokens!
    const g = classifyVocabularyItem({ start: at, end: at + 'short-lived'.length }, sourceTokensOf(tokens, p.analysis), tokens)
    expect(g.label).toBe('複合形容詞')
    expect(g.role).toBe('名詞を前から修飾（「small」と並列）')
    expect(g.clauseRole).toBeNull()
    expect(units('Although biomass burning').find((u) => u.text === 'short-lived')!.note).toBe('compound adjective (one hyphenated word)')
  })
  it('expression candidates: the adverbial-clause conjunction, verb + adverb + preposition, never a word of a fixed expression', () => {
    const f = frames('Although biomass burning')
    expect(f).toContain('Although')
    expect(f).toContain('contributes substantially to')
    expect(f).toContain('because of')
    expect(f).not.toContain('overlooked because')
  })
  it('overlapping expressions are both grounded; a subordinating conjunction survives the parse filter', async () => {
    const { groundReadingGuide } = await import('../../src/features/grammar/domain/readingGuideGrounding.ts')
    const exprs = [
      { text: 'overlooked because', pattern: 'be overlooked because of ~', meaning: '〜のために見落とされる', function: '原因を示す。' },
      { text: 'because of', pattern: 'because of ~', meaning: '〜のために', function: '原因を示す。' },
    ]
    const g = groundReadingGuide({ readingSteps: [], expressions: exprs }, S, [])
    expect(g.readingGuide.expressions.map((e) => e.text)).toEqual(['overlooked because', 'because of'])
    const { filterExpressionsByParse } = await import('../../src/features/grammar/domain/learningSupportPresentation.ts')
    const p = parsed('Although biomass burning')
    const kept = filterExpressionsByParse([{ start: 0, end: 'Although'.length }], p.llm, p.analysis, p.syntax)
    expect(kept).toHaveLength(1)
  })
  it('expressions dropped for Chinese are taken from the language repair; the better notes are kept', async () => {
    const targets = deriveTreeReadingTargets([
      { role: 'subject', text: 'Cloud contamination', start: 0, end: 19, children: [] },
      { role: 'object', text: 'most of the errors', start: 33, end: 51, children: [] },
    ] as never, 'Cloud contamination accounts for most of the errors.')
    const [a, b] = targets.map((t) => t.targetId)
    const expr = (meaning: string, fn: string) => ({ text: 'accounts for', pattern: 'account for ~', meaning, function: fn })
    const answers = [
      JSON.stringify({ readingSteps: { [a!]: 'Cloud contamination が主語。', [b!]: 'most of the errors が目的語。' }, expressions: [expr('〜を説明する', '说明原因。'), { ...expr('〜の', '表示关系。'), text: 'most of' }] }),
      JSON.stringify({ readingSteps: { [a!]: 'Cloud contamination が主語。' }, expressions: [expr('〜の原因となる', '原因を示す。')] }),
    ]
    let n = 0
    const provider: LLMProvider = {
      async listModels() { return [] },
      async healthCheck() { return { ok: true, message: 'ok' } },
      async generateStructured() { return { rawText: answers[n++]!, elapsedMs: 1 } },
    }
    const out = await analyzeReadingGuide({ provider, model: 'm', sentence: 'Cloud contamination accounts for most of the errors.', targets, temperature: 0.1 })
    expect(n).toBe(2)
    expect(out.success && out.readingGuide.readingSteps).toHaveLength(2)
    expect(out.success && out.readingGuide.expressions.map((e) => e.meaning)).toEqual(['〜の原因となる'])
  })
  it('a fixed expression of prepositions and a single-word clause frame reach the display', async () => {
    const { filterExpressionsByParse } = await import('../../src/features/grammar/domain/learningSupportPresentation.ts')
    const { prepareExpressionsForDisplay } = await import('../../src/features/grammar/domain/expressionPresentation.ts')
    const p = parsed('Although biomass burning')
    const at = S.indexOf('because of')
    expect(filterExpressionsByParse([{ start: at, end: at + 'because of'.length }], p.llm, p.analysis, p.syntax)).toHaveLength(1)
    const e = (text: string, pattern: string, start: number) => ({ text, pattern, meaning: 'm', function: 'f', start, end: start + text.length })
    const shown = prepareExpressionsForDisplay([e('Although', 'although ~', 0), e('often', 'often', S.indexOf('often'))])
    expect(shown.map((g) => g.pattern)).toEqual(['although ~'])
  })
  it('a pattern written with Japanese words is replaced by the expression itself', async () => {
    const { patternOrText } = await import('../../src/features/grammar/domain/expressionCandidates.ts')
    expect(patternOrText('because of + 限定詞 + 名詞 + 和', 'because of')).toBe('because of ~')
  })
  it('a displayed-equation placeholder invented for an inline formula is the formula again', async () => {
    const { restoreInventedPlaceholders } = await import('../../src/features/grammar/domain/formulaFidelity.ts')
    const s = 'the cumulative regret is bounded by $O(\\sqrt{T})$.'
    expect(restoreInventedPlaceholders('累積リグレットは [EQUATION_1] で抑えられる。', s)).toBe('累積リグレットは $O(\\sqrt{T})$ で抑えられる。')
    // not when the counts differ: left to the translation repair
    expect(restoreInventedPlaceholders('[EQUATION_1] と [EQUATION_2]', s)).toBe('[EQUATION_1] と [EQUATION_2]')
  })
})

describe('Ollama request', () => {
  it('sends the shared context size and no thinking pass', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ message: { content: '{}' }, done: true }), { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    try {
      await new OllamaProvider('http://127.0.0.1:11434').generateStructured({ model: 'm', systemPrompt: 's', userPrompt: 'u', jsonSchema: {}, temperature: 0.1, contextTokens: LLM_CONTEXT_TOKENS })
      const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body)
      expect(body.think).toBe(false)
      expect(body.options.num_ctx).toBe(8192)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
