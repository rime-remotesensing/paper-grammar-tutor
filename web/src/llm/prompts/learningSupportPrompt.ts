import { findGlossaryHints } from '../glossary/technicalTermGlossary.ts'
import type { LearningSupportContext } from '../../features/grammar/domain/learningSupportContext.ts'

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
- Meaning in THIS sentence: give each item the sense it has here, for the part of speech the
  parse gives it (a unit marked "verb" gets a verb meaning -- e.g. "maps" used as a verb is
  「地図化する」, not 「地図」; a unit marked "noun" gets a noun meaning). A word used as a term of a
  field (statistics, machine learning, optimization, remote sensing ...) gets that field's
  established Japanese term, chosen from THIS sentence's topic -- never carry one field's term
  into a sentence about another field. When such a word names a quantity, measure, bound or
  method of the field and its everyday meaning would mislead the reader, never give the everyday
  meaning: give the field's term, or, if you do not know it confidently, a katakana
  transliteration with a short explanation of what it measures in this field.
- Never expand an abbreviation the sentence does not spell out (a method or model name such as
  "XYZ" stays as written, described only by what the sentence says about it).
- Be faithful to the level of the English: translate what the word says, not a more specific
  thing it may refer to, and add nothing (e.g. "nitrogen" is 窒素, never 窒素酸化物; "global" in
  "global emissions" is 全球の／世界全体の). If the sense cannot be decided from the sentence, give
  the general meaning and do not assert a narrower one.
- A compound is translated from the words it actually contains: never add a concept none of its
  words names (no 炭素, 発生, 森林 for a compound that does not say carbon, generation, forest);
  for an established compound use its established term, otherwise translate it word for word.
- Mathematical register: in statements about bounds, convergence, assumptions or estimates, words
  have their conventional mathematical sense, not their everyday sense, and an adjective on a
  technical noun takes its technical sense (e.g. "tight" in "a tight bound" is タイトな／厳密な, not
  きつい; "strong convexity" is 強凸性; "converges almost surely" is 概収束する).
- A term followed by its abbreviation in parentheses ("normalized burn ratio (NBR)") is ONE item:
  its meaning gives the Japanese term and says the abbreviation is its short form.
- referenceTranslation must keep the English logic exactly: who does what to what (use the
  correct particles: the object of a verb takes を), what each modifier, participle phrase and
  relative clause attaches to, coordination and lists, negation, comparison, condition,
  concession, and the strength of modal verbs (can/may/might/must/should). Never add a cause,
  purpose or evaluation that the English does not state; keep every number and unit.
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
/** 6 (Phase 7): word class / base form of each candidate, the sentence structure from the parse,
 * meaning-faithfulness and translation-logic rules. */
// 7 (Phase 7 final): compounds from their own words; mathematical register
export const LEARNING_SUPPORT_PROMPT_VERSION = 7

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

/** Phase 3B: the parse's candidate units; the model still chooses which are worth learning.
 * Phase 7: each with its word class / base form from the parse (in parentheses, never copied). */
function buildCandidateBlock(candidates: readonly string[], context?: LearningSupportContext): string {
  if (candidates.length === 0) return ''
  const line = (c: string) => {
    const note = context?.candidateNotes[c]
    return note ? `- ${c}   (${note})` : `- ${c}`
  }
  return `\n\nCandidate units from the sentence's parse (choose the ones worth learning, usually 3-8;
keep a chosen unit whole, exactly as listed; a technical term is one unit; the parenthesized
note is the parse's word class -- give the meaning for that word class, and never copy the note
into "word"):
${candidates.map(line).join('\n')}`
}

/** Phase 7: the sentence structure as the Structure Tree shows it (Japanese role names). */
function buildStructureBlock(context?: LearningSupportContext): string {
  if (!context || context.structure.length === 0) return ''
  return `\n\nSentence structure from the parser (usually right, but it can be wrong): each part with
its role and what it attaches to. Keep these relations in referenceTranslation (subject, object,
what each modifier describes). If a line clearly contradicts the meaning of the sentence, follow
the meaning instead.
${context.structure.map((l) => `- ${l}`).join('\n')}`
}

export function buildLearningSupportPrompt(sentence: string, candidates: readonly string[] = [], context?: LearningSupportContext): PromptPair {
  return {
    system: `${SYSTEM_PROMPT}\n\n${VOCABULARY_RULE}`,
    user: `Sentence:\n\n${sentence}\n\nEvery vocabulary "word" must be copied from this English sentence.\n${RESPECTIVELY_VOCABULARY_REQUIREMENT}${buildTechnicalTermHintBlock(sentence)}${buildCandidateBlock(candidates, context)}${buildStructureBlock(context)}`,
  }
}

export function buildLearningSupportRepairPrompt(sentence: string, previousRawText: string, validationError: string, candidates: readonly string[] = [], context?: LearningSupportContext): PromptPair {
  return {
    system: `${SYSTEM_PROMPT}\n\n${VOCABULARY_RULE}`,
    user: `Your previous response for the sentence below did not match the required JSON schema.

Sentence:
${sentence}

Your previous output:
${previousRawText}

Validation error:
${validationError}

${RESPECTIVELY_VOCABULARY_REQUIREMENT}${buildTechnicalTermHintBlock(sentence)}${buildCandidateBlock(candidates, context)}${buildStructureBlock(context)}

Return a corrected JSON object only, matching the schema exactly. Do not include any explanation outside the JSON.`,
  }
}
