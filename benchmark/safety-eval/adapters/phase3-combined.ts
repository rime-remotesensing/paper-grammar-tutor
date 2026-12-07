/**
 * Phase 3D option B — ONE LLM call for vocabulary + reference translation + reading notes +
 * expressions, built only from the Phase 3 product's own prompt builders, schemas, grounding and
 * presentation functions (passed in as `m`, loaded from the variant's src). Evaluation-only: the
 * product keeps option A (two calls) unless this one is adopted.
 *
 * The call starts after the syntax track settles (it needs the Tree targets). Its output is
 * validated PER PART: the vocabulary/translation part and the reading-guide part are checked
 * separately, the whole call is regenerated once (repair) if either part is invalid, and a part
 * that is still invalid after the repair is reported as failed while the other part is kept --
 * so the evaluation can see whether one broken part takes the other down.
 */
export async function runCombined({ m, provider, model, temperature, state, tree, sourceText }: {
  m: Record<string, any>; provider: any; model: string; temperature: number; state: any; tree: any[]; sourceText: string
}) {
  const request = m.deriveReadingGuideRequest({ session: state, tree, sourceText })
  const llmText: string = request.params.originalText
  const normalized: string = m.normalizeSentence(llmText)
  const ls = m.buildLearningSupportPrompt(normalized)
  const rg = m.buildReadingGuidePrompt(llmText, request.params.targets, request.params.parsedWords)
  const system = `${ls.system}\n\n=== Part 2: reading guide ===\n${rg.system}\n\nReturn ONE JSON object with all four fields: vocabulary, referenceTranslation, readingSteps, expressions.`
  const user = `${rg.user}\n\n${ls.user.replace(/^Sentence:\n\n[\s\S]*?\n\n/, '')}`
  const schema = {
    type: 'object',
    properties: { ...m.LEARNING_SUPPORT_JSON_SCHEMA.properties, ...m.READING_GUIDE_JSON_SCHEMA.properties },
    required: [...m.LEARNING_SUPPORT_JSON_SCHEMA.required, ...m.READING_GUIDE_JSON_SCHEMA.required],
    additionalProperties: false,
  }

  const validate = (raw: string) => {
    const parsed = m.tryParseJson(raw)
    if ('error' in parsed) return { learning: { ok: false, error: `JSON: ${parsed.error}` }, guide: { ok: false, error: `JSON: ${parsed.error}` } }
    const v = parsed.value ?? {}
    const l = m.llmLearningSupportSchema.safeParse({ vocabulary: v.vocabulary, referenceTranslation: v.referenceTranslation })
    const g = m.llmReadingGuideSchema.safeParse({ readingSteps: request.params.targets.length === 0 ? [] : v.readingSteps, expressions: v.expressions })
    return {
      learning: l.success ? { ok: true, data: l.data } : { ok: false, error: l.error.issues.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('; ') },
      guide: g.success ? { ok: true, data: g.data } : { ok: false, error: g.error.issues.map((i: any) => `${i.path.join('.')}: ${i.message}`).join('; ') },
    }
  }

  let gen = await provider.generateStructured({ model, systemPrompt: system, userPrompt: user, jsonSchema: schema, temperature, callLabel: 'combined-learning.initial' })
  let result: any = validate(gen.rawText)
  if (!result.learning.ok || !result.guide.ok) {
    const error = [result.learning.ok ? null : `learning: ${result.learning.error}`, result.guide.ok ? null : `readingGuide: ${result.guide.error}`].filter(Boolean).join(' | ')
    gen = await provider.generateStructured({
      model, systemPrompt: system, jsonSchema: schema, temperature, callLabel: 'combined-learning.repair.1',
      userPrompt: `${user}\n\nYour previous output was invalid:\n${gen.rawText}\n\nValidation error:\n${error}\n\nReturn corrected JSON only.`,
    })
    const second = validate(gen.rawText)
    // keep each part from whichever attempt produced it validly (the repair first)
    result = { learning: second.learning.ok ? second.learning : result.learning, guide: second.guide.ok ? second.guide : result.guide }
  }

  let learning: any = { status: 'error', vocabulary: [], translation: null, schemaValid: false }
  if (result.learning.ok) {
    const analysis = m.restoreEquationPlaceholdersInFreeText({ originalText: llmText, normalizedText: normalized, ...result.learning.data })
    const g = { analysis, meta: { schemaValid: true, regenerated: false, elapsedMs: 0, rawModelText: '', parseError: null } }
    const vocabulary = m.presentVocabulary({ learning: g, session: state, syntaxValue: state.syntax.status === 'ready' ? state.syntax.value : null, sourceText })
    learning = {
      status: 'ready', schemaValid: true,
      vocabulary: vocabulary.map((v: any) => ({ word: v.word, pos: v.partOfSpeechLabel, meaning: v.contextualMeaning, tokenIds: v.grammar?.tokenIds ?? null, grammar: v.grammar ?? null })),
      translation: analysis.referenceTranslation,
    }
  }
  let readingGuide: any = { status: 'error', targets: request.targets.map((t: any) => ({ targetId: t.targetId, role: t.role, displayText: t.displayText, syntax: t.syntax ?? null })), steps: [], expressions: [], error: result.guide.ok ? null : result.guide.error }
  if (result.guide.ok) {
    const grounded = m.groundReadingGuide(result.guide.data, llmText, request.params.targets)
    const restore = m.restoreEquationPlaceholdersForDisplay
    const steps = grounded.readingGuide.readingSteps.map((s: any) => ({ ...s, guidance: restore(s.guidance) }))
    const exprs = grounded.readingGuide.expressions.map((e: any) => ({ ...e, pattern: restore(e.pattern), meaning: restore(e.meaning), function: restore(e.function) }))
    readingGuide = {
      ...readingGuide, status: 'ready', error: null, steps,
      rawExpressions: exprs.map((e: any) => ({ text: e.text, pattern: e.pattern })),
      expressions: m.prepareExpressionsForDisplay(m.filterExpressionsByParse(exprs, request.projection, state.projection, state.syntax.status === 'ready' ? state.syntax.value : null), undefined, request.projection, sourceText),
      invalidTargetIds: grounded.invalidTargetIds,
    }
  }
  return { learning, readingGuide }
}
