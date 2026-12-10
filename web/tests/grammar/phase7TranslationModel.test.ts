import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildPlamoTranslationPrompt, PlamoTranslator } from '../../src/llm/providers/ollama/PlamoTranslator.ts'
import { acceptSentenceTranslation, acceptTermTranslation, applyTranslationModel, startSentenceTranslation, translationSourceLabel } from '../../src/features/grammar/domain/translationModel.ts'
import { analyzeLearningSupportTrack, learningSupportCacheKey, resetLearningSupportCache } from '../../src/features/grammar/domain/learningSupportTrack.ts'
import type { LearningSupportResult } from '../../src/features/grammar/domain/LearningSupportAnalyzer.ts'
import { LLMProviderError, TranslationModelMissingError, type GenerateStructuredRequest, type LLMProvider, type TranslationRequest, type Translator } from '../../src/llm/types.ts'

class FakeTranslator implements Translator {
  readonly model = 'fake-translate'
  readonly calls: TranslationRequest[] = []
  private readonly answer: (r: TranslationRequest) => string | Error
  constructor(answer: (r: TranslationRequest) => string | Error) {
    this.answer = answer
  }
  async translate(request: TranslationRequest): Promise<string> {
    this.calls.push(request)
    const a = this.answer(request)
    if (a instanceof Error) throw a
    return a
  }
}

function qwenResult(referenceTranslation: string, schemaValid = true): LearningSupportResult {
  return {
    analysis: {
      originalText: 's', normalizedText: 's', referenceTranslation,
      vocabulary: [
        { word: 'cumulative regret', contextualMeaning: '累積後悔', kind: 'technicalTerm' },
        { word: 'mild', contextualMeaning: '穏やかな', kind: 'general' },
      ],
    },
    meta: { schemaValid, regenerated: false, elapsedMs: 1, rawModelText: '', parseError: null },
  }
}

const SENTENCE = 'Under mild assumptions, the cumulative regret is bounded by $O(\\sqrt{T})$.'

describe('Phase 7 translation model (PLaMo 3 Translate)', () => {
  it('builds the official PFML3 translation input, with the sentence as context for a term', () => {
    expect(buildPlamoTranslationPrompt('Hello.')).toBe('<|plamo:tag|>dataset<|plamo:msg|>translation<|plamo:tag|>input<|plamo:msg|>Hello.<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>ja<|plamo:msg|>')
    expect(buildPlamoTranslationPrompt('regret', 'The regret is bounded.')).toBe('<|plamo:tag|>dataset<|plamo:msg|>translation<|plamo:tag|>context<|plamo:msg|>The regret is bounded.<|plamo:tag|>input<|plamo:msg|>regret<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>ja<|plamo:msg|>')
  })

  it('takes the sentence translation and the technical-term meanings from the translation model', async () => {
    const t = new FakeTranslator((r) => (r.context ? '累積リグレット' : '緩やかな仮定の下で、累積リグレットは $O(\\sqrt{T})$ で抑えられる。'))
    const sentenceTranslation = startSentenceTranslation(t, SENTENCE)
    const out = await applyTranslationModel(qwenResult('穏やかな仮定の下で累積後悔は $O(\\sqrt{T})$ で制限される。'), { translator: t, sentence: SENTENCE, sentenceTranslation })
    expect(out.analysis.referenceTranslation).toBe('緩やかな仮定の下で、累積リグレットは $O(\\sqrt{T})$ で抑えられる。')
    expect(out.analysis.vocabulary[0].contextualMeaning).toBe('累積リグレット')
    // general words keep Qwen's meaning; only technical terms are translated (with the sentence as context)
    expect(out.analysis.vocabulary[1].contextualMeaning).toBe('穏やかな')
    expect(t.calls.filter((c) => c.context === SENTENCE).map((c) => c.input)).toEqual(['cumulative regret'])
    expect(out.meta.translationSource).toBe('translation-model')
    expect(out.meta.translationModel).toBe('fake-translate')
    expect(out.meta.translatedTermCount).toBe(1)
  })

  it('names the model that actually wrote the translation, including a fallback to Qwen', () => {
    const meta = qwenResult('訳').meta
    expect(translationSourceLabel({ ...meta, translationSource: 'translation-model', translationModel: 'hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M' }, 'qwen2.5:7b-instruct'))
      .toBe('翻訳モデル: PLaMo 3 Translate（hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M、Built with PLaMo）')
    expect(translationSourceLabel({ ...meta, translationSource: 'learning-support' }, 'qwen2.5:7b-instruct'))
      .toBe('翻訳モデル: qwen2.5:7b-instruct（PLaMo 3 Translateを利用できなかったため自動で切り替えました）')
    expect(translationSourceLabel(meta, 'qwen2.5:7b-instruct')).toBe('翻訳モデル: qwen2.5:7b-instruct')
  })

  it('restores a respelled formula and keeps Qwen\'s translation when a formula or placeholder is lost', () => {
    expect(acceptSentenceTranslation(SENTENCE, '累積リグレットは $O(\\sqrt{ T })$ で抑えられる。')).toContain('$O(\\sqrt{T})$')
    expect(acceptSentenceTranslation(SENTENCE, '累積リグレットは抑えられる。')).toBeNull()
    expect(acceptSentenceTranslation('It is defined as [EQUATION_1] here.', 'ここでは次のように定義される。')).toBeNull()
    expect(acceptSentenceTranslation('It is defined as [EQUATION_1] here.', 'ここでは[EQUATION_1]と定義される。')).toBe('ここでは[EQUATION_1]と定義される。')
  })

  it('rejects term renderings that are not a short Japanese term', () => {
    expect(acceptTermTranslation('有界。')).toBe('有界')
    expect(acceptTermTranslation('weld toe')).toBeNull()
    expect(acceptTermTranslation('这是一个很长的解释')).toBeNull()
    expect(acceptTermTranslation('あ'.repeat(41))).toBeNull()
    expect(acceptTermTranslation(null)).toBeNull()
  })

  it('falls back to the Qwen result when the translation model fails', async () => {
    const t = new FakeTranslator(() => new LLMProviderError('Could not reach the translation model'))
    const qwen = qwenResult('穏やかな仮定の下で累積後悔は $O(\\sqrt{T})$ で制限される。')
    const out = await applyTranslationModel(qwen, { translator: t, sentence: SENTENCE, sentenceTranslation: startSentenceTranslation(t, SENTENCE) })
    expect(out.analysis).toEqual(qwen.analysis)
    expect(out.meta.translationSource).toBe('learning-support')
    expect(out.meta.translationModel).toBeUndefined()
    // unreachable / timed out: temporary, so the result is to be retried
    expect(out.meta.translationRetryable).toBe(true)
  })

  it('treats a translation model that is not installed (license not accepted) as final, not temporary', async () => {
    const t = new FakeTranslator(() => new TranslationModelMissingError('HTTP 404: model not found'))
    const out = await applyTranslationModel(qwenResult('訳'), { translator: t, sentence: SENTENCE, sentenceTranslation: startSentenceTranslation(t, SENTENCE) })
    expect(out.meta.translationSource).toBe('learning-support')
    expect(out.meta.translationRetryable).toBeUndefined()
  })

  it('leaves a schema-invalid Qwen result untouched', async () => {
    const t = new FakeTranslator(() => '訳')
    const qwen = qwenResult('', false)
    const out = await applyTranslationModel(qwen, { translator: t, sentence: SENTENCE, sentenceTranslation: startSentenceTranslation(t, SENTENCE) })
    expect(out.analysis).toEqual(qwen.analysis)
  })

  it('runs through the learning-support track and keys its cache on the translation model', async () => {
    resetLearningSupportCache()
    const provider: LLMProvider = {
      listModels: async () => [],
      healthCheck: async () => ({ ok: true, message: '' }),
      generateStructured: async (_r: GenerateStructuredRequest) => ({
        rawText: JSON.stringify({ vocabulary: [{ word: 'bounded', contextualMeaning: '制限される', kind: 'technicalTerm' }], referenceTranslation: '累積後悔は $O(\\sqrt{T})$ で制限される。' }),
        elapsedMs: 1,
      }),
    }
    const t = new FakeTranslator((r) => (r.context ? '有界' : '累積リグレットは $O(\\sqrt{T})$ で抑えられる。'))
    const base = { provider, model: 'qwen', sentence: SENTENCE, temperature: 0.1 }
    expect(learningSupportCacheKey({ ...base, translator: t })).not.toBe(learningSupportCacheKey(base))
    const outcome = await analyzeLearningSupportTrack({ ...base, translator: t })
    expect(outcome.success).toBe(true)
    if (!outcome.success) return
    expect(outcome.result.analysis.referenceTranslation).toBe('累積リグレットは $O(\\sqrt{T})$ で抑えられる。')
    expect(outcome.result.analysis.vocabulary[0].contextualMeaning).toBe('有界')
  })

  describe('cache after a fallback to Qwen', () => {
    const QWEN_TRANSLATION = '累積後悔は $O(\\sqrt{T})$ で制限される。'
    const PLAMO_TRANSLATION = '累積リグレットは $O(\\sqrt{T})$ で抑えられる。'
    function countingProvider() {
      const calls = { n: 0 }
      const provider: LLMProvider = {
        listModels: async () => [],
        healthCheck: async () => ({ ok: true, message: '' }),
        generateStructured: async (_r: GenerateStructuredRequest) => {
          calls.n++
          return { rawText: JSON.stringify({ vocabulary: [{ word: 'bounded', contextualMeaning: '制限される', kind: 'technicalTerm' }], referenceTranslation: QWEN_TRANSLATION }), elapsedMs: 1 }
        },
      }
      return { provider, calls }
    }

    it('does not keep a result that fell back because the translation model was temporarily unavailable', async () => {
      resetLearningSupportCache()
      const { provider, calls } = countingProvider()
      let available = false
      const t = new FakeTranslator((r) => (!available ? new LLMProviderError('Could not reach the translation model') : r.context ? '有界' : PLAMO_TRANSLATION))
      const options = { provider, model: 'qwen', sentence: SENTENCE, temperature: 0.1, translator: t }

      const first = await analyzeLearningSupportTrack(options)
      expect(first.success && first.result.analysis.referenceTranslation).toBe(QWEN_TRANSLATION)
      expect(first.success && first.result.meta.translationSource).toBe('learning-support')

      // the translation model is back: analysing the same sentence again uses it, not the cached fallback
      available = true
      const second = await analyzeLearningSupportTrack(options)
      expect(second.success && second.result.analysis.referenceTranslation).toBe(PLAMO_TRANSLATION)
      expect(second.success && second.result.meta.translationSource).toBe('translation-model')
      expect(calls.n).toBe(2)

      // a successful translation-model result is cached as before
      const third = await analyzeLearningSupportTrack(options)
      expect(third.success && third.result.analysis.referenceTranslation).toBe(PLAMO_TRANSLATION)
      expect(calls.n).toBe(2)
    })

    it('keeps the Qwen result cached when the translation model is not installed or disabled', async () => {
      resetLearningSupportCache()
      const { provider, calls } = countingProvider()
      const missing = new FakeTranslator(() => new TranslationModelMissingError('HTTP 404: model not found'))
      const withMissing = { provider, model: 'qwen', sentence: SENTENCE, temperature: 0.1, translator: missing }
      await analyzeLearningSupportTrack(withMissing)
      const again = await analyzeLearningSupportTrack(withMissing)
      expect(again.success && again.result.analysis.referenceTranslation).toBe(QWEN_TRANSLATION)
      expect(calls.n).toBe(1)

      // no translator ('off'): unchanged Qwen-only behaviour, cached
      const qwenOnly = { provider, model: 'qwen', sentence: SENTENCE, temperature: 0.1 }
      await analyzeLearningSupportTrack(qwenOnly)
      await analyzeLearningSupportTrack(qwenOnly)
      expect(calls.n).toBe(2)
    })
  })
})

describe('PlamoTranslator reachability check', () => {
  const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  afterEach(() => vi.unstubAllGlobals())

  it('falls back at once, without a translation request, when the service is not reachable', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/version')) throw new TypeError('fetch failed')
      return ok({ response: '訳' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const t = new PlamoTranslator('http://translator.test', 'plamo')
    const attempt = await startSentenceTranslation(t, SENTENCE)
    expect(attempt).toEqual({ text: null, temporaryFailure: true })
    expect(fetchMock.mock.calls.map((c) => String(c[0]))).toEqual(['http://translator.test/api/version'])
  })

  it('checks once for the calls of one analysis and again after a failure (service back without reload)', async () => {
    let up = false
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/api/version')) { if (!up) throw new TypeError('fetch failed'); return ok({ version: '0.40.21' }) }
      return ok({ response: '有界' })
    })
    vi.stubGlobal('fetch', fetchMock)
    const t = new PlamoTranslator('http://translator.test', 'plamo')
    await expect(t.translate({ input: 'bounded' })).rejects.toThrow('Could not reach the translation model')

    up = true
    expect(await t.translate({ input: 'bounded', context: SENTENCE })).toBe('有界')
    expect(await t.translate({ input: 'regret', context: SENTENCE })).toBe('有界')
    const versions = fetchMock.mock.calls.filter((c) => String(c[0]).endsWith('/api/version')).length
    // one failed check, then one successful check shared by the two translations
    expect(versions).toBe(2)
  })
})
