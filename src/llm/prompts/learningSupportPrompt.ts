import { findGlossaryHints } from '../glossary/technicalTermGlossary.ts'

/**
 * Phase 3A — the learning-support prompt: vocabulary + reference translation ONLY.
 *
 * It replaces the GrammarAnalysis prompt (grammarAnalysisPrompt.ts, removed), which also asked the
 * model for the sentence structure (sentenceCoreSet, modifiers, clauses, phrases, confidence...).
 * Since Phase 2B/2C those structural fields were never displayed (Stanza + CSR are the only
 * syntax authority) and only fed debug views and Qwen-core repair calls. The vocabulary,
 * Japanese-language and technical-term rules below are carried over unchanged from that prompt,
 * so the vocabulary and translation are requested exactly as before.
 */
const SYSTEM_PROMPT = `You are an English reading tutor for Japanese-speaking readers of academic papers.
For the given sentence, return (1) the useful vocabulary and (2) a reference translation.
Do not analyze or output the sentence structure.

Rules:
- "[EQUATION]" or "[EQUATION_n]" represents one opaque displayed mathematical expression.
  Treat it as one indivisible unit and do not analyze its internal mathematics. Keep it exactly
  as written ("[EQUATION_n]") in the translation, and never put it in vocabulary.
- Inline mathematics (symbols, variables, numbers, relations such as an assignment or a
  comparison) must be copied into the translation exactly as printed -- same symbols, same
  values. Never replace it with a description such as 「数式」 or 「式」.
- All explanations (contextualMeaning) and "referenceTranslation" must be in natural, standard
  modern Japanese -- never English, and never Chinese hanzi forms even when a kanji looks
  similar (e.g. write 同期, never 同步; write 軌道, 高度 as normal Japanese, not
  simplified/traditional Chinese variants). If unsure whether a character is the correct
  Japanese form, prefer the more common, ordinary Japanese word over a rarer look-alike.
- When naming a specific point in time rather than a span/duration (an acquisition time, a
  measurement time, an equator-crossing time, a timestamp), use 時刻, not 時間 (時間 means a
  duration/period). Example: "equatorial crossing times" -> 赤道通過時刻, not 赤道通過時間.
- Interpret a multi-word technical/scientific compound (an instrument, method, or mechanism
  name) as ONE whole noun phrase first, not word-by-word. When its everyday-English sense and
  its field-specific sense differ, let the surrounding academic context and the noun phrase's
  own structure decide the field-specific sense, never the more common everyday meaning of one
  word inside it (e.g. "whiskbroom scanning radiometer" is a satellite-instrument type, not
  related to sweeping/cleaning). For an established technical or scientific term (a
  field-specific concept with a conventional Japanese name), use that standard term rather
  than a literal word-by-word translation. Example: "sun synchronous orbit" -> 太陽同期軌道
  (the standard term used in satellite/remote-sensing literature), not a literal rendering
  like 太陽同步軌道. If no standard Japanese term is confidently known, prefer a plain
  katakana transliteration plus a short explanatory gloss over inventing a meaningless or
  misleading literal translation.
- "referenceTranslation" is a secondary, optional natural Japanese translation of the whole
  sentence; the reader only sees it if they expand it.
- Output valid JSON matching the schema only, no prose outside the JSON.`

const VOCABULARY_RULE = `Vocabulary: include exact-source useful technical terms AND reusable academic content words
(important nouns, verbs, adjectives, adverbs, and meaningful technical phrases) in source order;
exclude basic function words, variables/symbols, mathematical expressions, whole clauses, and
Expression-like verb + preposition items. Use a multiword item only for a meaningful multiword
unit. Do NOT give a part of speech -- the application determines it from the sentence's parse.
For each item give kind: "technicalTerm" (a field-specific term or an established technical
compound), "idiom" (a fixed multiword expression whose meaning is not the sum of its words), or
"general" (an ordinary academic word).
Also include academically important adverbs or relational words when they materially affect
interpretation (correspondence, degree, sequence, or logical relation), as their own lexical item
rather than burying them inside a surrounding phrase.
A domain-specific technical compound noun (e.g. a named instrument/method/mechanism type made of
several words) is ONE lexical item, not several: keep it together as a single entry
with one contextualMeaning for the whole compound, rather than splitting it into separate
single-word entries each translated independently and losing the compound's real, field-specific
sense. Do not also list the compound's parts.
How to choose (usually 3-8 items): first find every multiword technical term (words that together
name one concept, method, instrument, quantity or data product) and list it ONCE as a whole; then
add the important content words not already inside such a term. Never list function words
(articles, prepositions, conjunctions, auxiliaries, pronouns) as items.
Field roles -- never swap them: "word" is copied EXACTLY from the English sentence (same English
spelling and letter case, contiguous words of the sentence); "contextualMeaning" is the Japanese
meaning. A Japanese "word" is invalid.
Example: for "The snow cover fraction is retrieved from the surface reflectance product.", the
vocabulary is
[{"word":"snow cover fraction","contextualMeaning":"積雪被覆率","kind":"technicalTerm"},
 {"word":"retrieved","contextualMeaning":"推定される（観測値から導出される）","kind":"general"},
 {"word":"surface reflectance product","contextualMeaning":"地表面反射率プロダクト","kind":"technicalTerm"}]
— whole terms, no function words, never the whole clause.`

const RESPECTIVELY_VOCABULARY_REQUIREMENT = `If the exact word "respectively" occurs, always
include it separately as "respectively" with the concise contextual meaning
「それぞれ」「各々その順に」.`

/** Bump whenever the prompt or the JSON schema changes in a way that must invalidate cached
 * learning-support results (learningSupportTrack.ts cache key). */
/** 2 (Phase 3B): no part of speech; `kind` instead. 3 (Phase 3C): source-faithful mathematics.
 * 4: explicit field roles + an output example. Without the former structure analysis, Qwen often
 * swapped "word" and "contextualMeaning": Japanese "words" failed grounding and were dropped, so
 * multiword technical terms were lost (measured on the Phase 3 quality set).
 * 5: candidate units from the parse (vocabularyCandidates.ts) -- without them Qwen still listed some
 * sentences word by word and split compounds; with them the compounds stay whole. */
export const LEARNING_SUPPORT_PROMPT_VERSION = 5

export interface PromptPair {
  system: string
  user: string
}

/** Sentence-specific background hints only -- the model still decides the final wording and
 * may ignore a hint that doesn't fit; see technicalTermGlossary.ts's own doc comment. */
function buildTechnicalTermHintBlock(sentence: string): string {
  const hints = findGlossaryHints(sentence)
  if (hints.length === 0) return ''
  const lines = hints.map(
    (hint) => `- "${sentence.slice(hint.start, hint.end)}" -- reference reading: ${hint.suggestedJapanese}`,
  )
  return `\n\nReference technical-term hints for this sentence (background knowledge only --
adapt wording/inflection as needed, and ignore any hint that does not actually fit this
context; never invent a hint that is not listed here):
${lines.join('\n')}`
}

/** Phase 3B: the parse's candidate units; the model still chooses which are worth learning. */
function buildCandidateBlock(candidates: readonly string[]): string {
  if (candidates.length === 0) return ''
  return `\n\nCandidate units from the sentence's parse (choose the ones worth learning, usually 3-8;
keep a chosen unit whole, exactly as listed; a technical term is one unit):
${candidates.map((c) => `- ${c}`).join('\n')}`
}

export function buildLearningSupportPrompt(sentence: string, candidates: readonly string[] = []): PromptPair {
  return {
    system: `${SYSTEM_PROMPT}\n\n${VOCABULARY_RULE}`,
    user: `Sentence:\n\n${sentence}\n\nEvery vocabulary "word" must be copied from this English sentence.\n${RESPECTIVELY_VOCABULARY_REQUIREMENT}${buildTechnicalTermHintBlock(sentence)}${buildCandidateBlock(candidates)}`,
  }
}

export function buildLearningSupportRepairPrompt(sentence: string, previousRawText: string, validationError: string, candidates: readonly string[] = []): PromptPair {
  return {
    system: `${SYSTEM_PROMPT}\n\n${VOCABULARY_RULE}`,
    user: `Your previous response for the sentence below did not match the required JSON schema.

Sentence:
${sentence}

Your previous output:
${previousRawText}

Validation error:
${validationError}

${RESPECTIVELY_VOCABULARY_REQUIREMENT}${buildTechnicalTermHintBlock(sentence)}${buildCandidateBlock(candidates)}

Return a corrected JSON object only, matching the schema exactly. Do not include any explanation outside the JSON.`,
  }
}
