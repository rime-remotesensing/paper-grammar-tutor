import { beforeEach, describe, expect, it } from 'vitest'
import { projectSentenceForLearningSupport } from '../../src/features/grammar/domain/llmInputProjection.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { renderAnalysisRangeAsSource, projectionFromSource } from '../../src/features/grammar/domain/textProjection.ts'
import { deriveTreeReadingTargets, findTreeReadingTargetForNode, treeReadingTargetSignature } from '../../src/features/grammar/domain/treeReadingTargets.ts'
import { readingTargetFacts, enrichReadingTargets, parsedWordsLine } from '../../src/features/grammar/domain/readingTargetSyntax.ts'
import { filterExpressionsByParse } from '../../src/features/grammar/domain/learningSupportPresentation.ts'
import { getReadingGuide, resetReadingGuideCache } from '../../src/features/grammar/domain/readingGuideService.ts'
import { buildReadingGuidePrompt, readingGuideCharBudget } from '../../src/llm/prompts/readingGuidePrompt.ts'
import { LLM_CONTEXT_TOKENS } from '../../src/config/settings.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'
import type { SyntaxTrackResult } from '../../src/features/grammar/domain/syntaxTrack.ts'
import type { LLMProvider } from '../../src/llm/types.ts'
import { PHASE3_RECORDED_TOKENS } from '../fixtures/phase3StanzaTokens.ts'

const node = (role: StructureTreeNode['role'], text: string, start: number, children: StructureTreeNode[] = []): StructureTreeNode =>
  ({ role, text, start, end: start + text.length, children }) as StructureTreeNode

describe('Phase 3C: the LLM input text keeps the mathematics as printed', () => {
  it('relational math stays as source text (no internal MATH_EXPR token)', () => {
    const source = 'The learning rate λ = 0.01 was chosen to stabilize training.'
    expect(projectSentenceForGrammarAnalysis(source).text).toContain('MATH_EXPR')
    expect(projectSentenceForLearningSupport(source).text).toBe(source)
  })

  it('a display equation becomes its own [EQUATION_n] placeholder, never the "the formula" stand-in', () => {
    const source = 'The update rule [式 (6)] converges for small step sizes.'
    const p = projectSentenceForLearningSupport(source)
    expect(p.text).toBe('The update rule [EQUATION_6] converges for small step sizes.')
    expect(renderAnalysisRangeAsSource(p, source, 0, p.text.length)).toBe(source)
  })

  it('a real "formula" in the source is kept', () => {
    const source = 'The formula given in [式 (3)] defines the index.'
    expect(projectSentenceForLearningSupport(source).text).toBe('The formula given in [EQUATION_3] defines the index.')
  })

  it('two values give two different LLM texts (no shared cache entry)', () => {
    expect(projectSentenceForLearningSupport('The threshold is t = 0.35.').text)
      .not.toBe(projectSentenceForLearningSupport('The threshold is t = 0.5.').text)
  })
})

describe('Phase 3C: a prepositional phrase is one Reading Guide target', () => {
  const sentence = 'In addition to the spectral bands,'
  const prep = node('phrasePreposition', 'In', 0)
  const modifier = node('modifier', 'to the spectral bands', 12)
  const head = node('phraseHead', 'addition', 3, [modifier])
  const tree = [prep, head]

  it('covers the preposition, the head and its modifiers, and is found from both Tree nodes', () => {
    const targets = deriveTreeReadingTargets(tree, sentence, projectionFromSource(sentence), sentence)
    const pp = targets.find((t) => t.unitKind === 'prepositionalPhrase')!
    expect(pp.displayText).toBe('In addition to the spectral bands')
    expect(findTreeReadingTargetForNode(prep, targets)).toBe(pp)
    expect(findTreeReadingTargetForNode(head, targets)).toBe(pp)
    // the modifier keeps its own target, attached to the phrase
    const child = findTreeReadingTargetForNode(modifier, targets)!
    expect(child.parentTargetId).toBe(pp.targetId)
  })

  it('a clause-level prepositional modifier is unchanged (already one Tree node)', () => {
    const s = 'In contrast to previous studies, we use it.'
    const targets = deriveTreeReadingTargets([node('openingModifier', 'In contrast to previous studies', 0)], s)
    expect(targets).toHaveLength(1)
    expect(targets[0]!.unitKind).toBeUndefined()
  })
})

describe('Phase 3C: parse facts per target', () => {
  const S = 'The method, offering improved accuracy, is limited by noise.'
  const tokens = PHASE3_RECORDED_TOKENS[S]!
  const at = (text: string) => S.indexOf(text)
  const tree = [node('subject', 'The method', 0, [node('postmodifier', 'offering improved accuracy', at('offering')), node('predicate', 'is limited', at('is limited'), [node('modifier', 'by noise', at('by noise'))])])]
  const targets = enrichReadingTargets(deriveTreeReadingTargets(tree, S), tokens)
  const byText = (t: string) => targets.find((x) => x.displayText === t)!

  it('participle phrase, finite passive predicate and prepositional modifier', () => {
    expect(byText('offering improved accuracy').syntax).toMatchObject({ unit: '現在分詞の句（名詞を後ろから修飾）', head: 'offering', headPos: 'VERB', uncertain: false })
    expect(byText('by noise').syntax).toMatchObject({ unit: '前置詞句', role: '動詞・節を修飾', attachesTo: 'is limited' })
    expect(byText('is limited').syntax).toMatchObject({ unit: '定形の動詞句（受動態）', verbForm: '定形（受動態）', head: 'limited' })
    expect(byText('The method').syntax).toMatchObject({ unit: '名詞句', headPos: 'NOUN' })
  })

  it('a target that is not one connected unit in the parse is uncertain', () => {
    const odd = readingTargetFacts({ ...byText('by noise'), authoritativeStart: at('accuracy'), authoritativeEnd: at('accuracy') + 'accuracy, is'.length }, tokens)
    expect(odd.uncertain).toBe(true)
  })

  it('the prompt carries the facts and the parsed-words line', () => {
    const prompt = buildReadingGuidePrompt(S, targets, parsedWordsLine(tokens, null))
    expect(prompt.user).toContain('"unit":"現在分詞の句（名詞を後ろから修飾）"')
    expect(prompt.user).toContain('Parsed words (word/UPOS):')
    expect(prompt.user).toContain('offering/VERB')
    expect(prompt.system).toContain('never contradict them')
  })
})

describe('Phase 3C: expressions made only of function words are dropped by the parse', () => {
  it('keeps "is limited by", drops "by"-only and "is"-only spans', () => {
    const S = 'The method, offering improved accuracy, is limited by noise.'
    const p = projectionFromSource(S)
    const syntax = { stanzaTokens: PHASE3_RECORDED_TOKENS[S]! } as unknown as SyntaxTrackResult
    const span = (t: string) => ({ start: S.indexOf(t), end: S.indexOf(t) + t.length, text: t })
    const kept = filterExpressionsByParse([span('is limited by'), span('by'), span('is')], p, p, syntax)
    expect(kept.map((e) => e.text)).toEqual(['is limited by'])
  })
})

describe('Phase 3C: Reading Guide cache key', () => {
  beforeEach(() => resetReadingGuideCache())
  it('a different parsed-words line or parse facts is a different request', async () => {
    let calls = 0
    const provider: LLMProvider = {
      async listModels() { return [] },
      async healthCheck() { return { ok: true, message: 'ok' } },
      async generateStructured() { calls++; return { rawText: '{"readingSteps":[],"expressions":[]}', elapsedMs: 1 } },
    }
    const core = { subject: null, subjectHead: null, verb: null, indirectObject: null, object: null, complement: null, pattern: 'other' as const }
    const base = { provider, model: 'm', originalText: 'It works.', sentenceCore: core, targets: [], temperature: 0.1 }
    await getReadingGuide({ ...base, parsedWords: 'It/PRON works/VERB' })
    await getReadingGuide({ ...base, parsedWords: 'It/PRON works/VERB' })
    expect(calls).toBe(1)
    await getReadingGuide({ ...base, parsedWords: 'It/PRON works/NOUN' })
    expect(calls).toBe(2)
  })

  it('the target signature includes the parse facts', () => {
    const S = 'The method, offering improved accuracy, is limited by noise.'
    const plain = deriveTreeReadingTargets([node('subject', 'The method', 0)], S)
    expect(treeReadingTargetSignature(plain)).not.toBe(treeReadingTargetSignature(enrichReadingTargets(plain, PHASE3_RECORDED_TOKENS[S]!)))
  })
})

describe('Phase 3C: Reading Guide prompt size budget', () => {
  it('a very long target list is reduced to fit the budget instead of being truncated by Ollama', () => {
    const S = 'The method, offering improved accuracy, is limited by noise.'
    const base = enrichReadingTargets(deriveTreeReadingTargets([node('subject', 'The method', 0)], S), PHASE3_RECORDED_TOKENS[S]!)[0]!
    const many = Array.from({ length: 260 }, (_, i) => ({ ...base, targetId: `tree-${i}`, displayText: `${base.displayText} ${'x'.repeat(120)} ${i}` }))
    const prompt = buildReadingGuidePrompt(S, many, 'The/DET method/NOUN')
    // Phase 7: the product budget (LLM_CONTEXT_TOKENS)
    expect(prompt.system.length + prompt.user.length).toBeLessThanOrEqual(readingGuideCharBudget(LLM_CONTEXT_TOKENS))
    expect(prompt.user).toContain('targets are listed because of the prompt size limit')
    expect(prompt.user).not.toContain('Parsed words')
  })
})

describe('Phase 3C: wrong-language reading notes are dropped', () => {
  it('a note with no Japanese (an English sentence) is dropped; a Japanese note with English words is kept', async () => {
    const { groundReadingGuide } = await import('../../src/features/grammar/domain/readingGuideGrounding.ts')
    const S = 'The images show strong signals.'
    const targets = deriveTreeReadingTargets([node('subject', 'The images', 0)], S)
    const r = groundReadingGuide({ readingSteps: [{ targetId: targets[0]!.targetId, guidance: 'The images show strong signals.' }], expressions: [] }, S, targets)
    expect(r.readingGuide.readingSteps).toEqual([])
    const ok = groundReadingGuide({ readingSteps: [{ targetId: targets[0]!.targetId, guidance: '「The images」が主語です。' }], expressions: [] }, S, targets)
    expect(ok.readingGuide.readingSteps).toHaveLength(1)
  })
})

describe('Phase 3 final: target-keyed readingSteps', () => {
  it('the request schema has one optional key per target and no other key', async () => {
    const { readingGuideJsonSchemaFor } = await import('../../src/features/grammar/schemas/readingGuide.jsonSchema.ts')
    const schema = readingGuideJsonSchemaFor(['tree-0', 'tree-0-1']) as any
    expect(Object.keys(schema.properties.readingSteps.properties)).toEqual(['tree-0', 'tree-0-1'])
    expect(schema.properties.readingSteps.required).toBeUndefined()
    expect(schema.properties.readingSteps.additionalProperties).toBe(false)
  })
  it('a keyed answer is accepted; "" means no note; an unknown key is reported, never shown', async () => {
    const { analyzeReadingGuide } = await import('../../src/features/grammar/domain/ReadingGuideAnalyzer.ts')
    const S = 'The images show strong signals.'
    const targets = deriveTreeReadingTargets([node('subject', 'The images', 0, [node('predicate', 'show', 11, [node('object', 'strong signals', 16)])])], S)
    const raw = JSON.stringify({ readingSteps: { [targets[0]!.targetId]: '「The images」が主語で、何が示すかを先に受け取る。', [targets[1]!.targetId]: '', 'tree-99': '架空。' }, expressions: [] })
    const provider: LLMProvider = { async listModels() { return [] }, async healthCheck() { return { ok: true, message: 'ok' } }, async generateStructured() { return { rawText: raw, elapsedMs: 1 } } }
    const r = await analyzeReadingGuide({ provider, model: 'm', sentence: S, targets, temperature: 0.1 })
    expect(r.success && r.readingGuide.readingSteps.map((x) => x.targetId)).toEqual([targets[0]!.targetId])
    expect(r.success && r.invalidTargetIds).toEqual(['tree-99'])
  })
})

describe('Phase 3 final: a note citing an equation the sentence does not contain is dropped', () => {
  it('drops "[式 (0)]" / "[EQUATION_0_n]" in a sentence without equations, keeps a real one', async () => {
    const { groundReadingGuide } = await import('../../src/features/grammar/domain/readingGuideGrounding.ts')
    const S = 'The images show strong signals.'
    const targets = deriveTreeReadingTargets([node('subject', 'The images', 0)], S)
    const id = targets[0]!.targetId
    expect(groundReadingGuide({ readingSteps: [{ targetId: id, guidance: '[式 (0)]は主語を修飾する。' }], expressions: [] }, S, targets).readingGuide.readingSteps).toEqual([])
    expect(groundReadingGuide({ readingSteps: [{ targetId: id, guidance: '[EQUATION_0_n]に係る。' }], expressions: [] }, S, targets).readingGuide.readingSteps).toEqual([])
    const S2 = 'The solver minimizes [EQUATION_4] quickly.'
    const t2 = deriveTreeReadingTargets([node('subject', 'The solver', 0)], S2)
    expect(groundReadingGuide({ readingSteps: [{ targetId: t2[0]!.targetId, guidance: '[EQUATION_4]を最小化する主体です。' }], expressions: [] }, S2, t2).readingGuide.readingSteps).toHaveLength(1)
  })
})
