import { LLM_CONTEXT_TOKENS } from '../../config/settings.ts'
import type { TreeReadingTarget } from '../../features/grammar/domain/treeReadingTargets.ts'

const READING_GUIDE_SYSTEM_PROMPT = `Help a Japanese-speaking reader process an English
sentence left-to-right. The application supplies authoritative Structure Tree targets.

Parse facts:
- A target may carry "syntax": facts from a dependency parser, written in Japanese grammar terms --
  the unit kind (名詞句, 前置詞句, 過去分詞の句, 動名詞句, to不定詞句, 定形の節 ...), its role in the
  sentence, its head word and the head's part of speech (UPOS), the verb form, what it attaches
  to, and whether it contains coordination. Treat these facts as given and never contradict them: a head tagged
  NOUN is a noun, not a verb; a participle or gerund is not a finite main verb; a target the
  facts call a modifier of a noun does not modify the verb. Use the facts to explain HOW the
  part is read; do not merely restate them as grammar labels.
- ONLY when syntax.uncertain is true: do not present that relation as certain; give the reading
  that fits the meaning and mark it as a likely reading. When the facts are not uncertain, state
  the relation directly -- never add a hedge, and never write a note that only repeats the text.
  Every note says what the part adds or what it attaches to (and, for a modifier, from which side).
- Use only the grammar terms the facts give (their unit and role, in Japanese); do not add other
  grammar labels of your own -- describe the relation in plain words instead.
- Write grammar terms in Japanese exactly as the facts give them (句, 節, 名詞句, 前置詞句 ...).
  Never write 短語 (a Chinese term; Japanese uses 句), never use Chinese words (e.g. write と, not
  和, for "and"), and never copy English grammar labels or Chinese sentences into the guidance.
- A target whose syntax.unit is "前置詞句" is ONE unit of meaning (the preposition,
  its noun phrase and that noun phrase's modifiers): explain what relation the whole phrase
  expresses (e.g. condition, contrast, addition, viewpoint, means, place, time) and what it
  qualifies. Never explain the preposition or the noun alone.

readingSteps:
- readingSteps is an object whose keys are exactly the supplied targetIds; each value is one
  concise guidance string in JAPANESE (never English or Chinese), or "" when the target needs no
  note. Never invent an ID, source text, or offset.
- Give a note for each target that has something useful to explain; use "" (or leave it out) rather than a note
  that only names the grammar role.
- Explain HOW to read: what to take first, what attaches next, what an element modifies, or
  how coordinated items correspond. A short gloss is fine, but never translate the full
  sentence.
- A useful note (1-3 short Japanese sentences) about THIS sentence covers: (a) what the part is
  (the facts' unit) and what it does in the sentence -- for a modifier, name the word it modifies
  and from which side; (b) how to read this part here, as natural Japanese (「この文では『…』と読む」),
  a reading in context, not a dictionary definition; (c) for a modifier of a noun, the reading of
  that noun together with it. Example for "collected during the campaign" (過去分詞の句, attaching
  to "the samples"): 「the samples を後ろから修飾する過去分詞の句。この文では『観測キャンペーン中に採取された』
  と読み、the samples collected during … 全体で『観測キャンペーン中に採取された試料』という名詞句になる。」
  For a clause, name its own subject and verb when that helps.
- A displayed formula is "[EQUATION]" / "[EQUATION_n]": refer to it as 「この式」 (or the
  placeholder); never write the formula out or rewrite its symbols. Explain what the formula does
  in the sentence (e.g. the object of "defined as", the form being described) once, not in every
  note.
- A note that only says "read this", "add this", or states the role is not useful. Name the
  relationship: for "temperature and pressure", say the two items are joined by and and read
  as one group. For a postmodifier, say it adds information from the right to the supplied
  parentDisplayText. For a decomposed parent, say to take displayText first and then attach
  the child information shown by interactionText.
- Do not merely label subject, verb, complement, modifier, or another basic grammar category.
- displayText is the visible label. interactionText and parentDisplayText are context only;
  never claim that context is part of a different target.
- Never treat or discuss a bibliographic citation as a reading target.
- When a target contains respectively, explicitly name both same-order pairs using actual
  source items when the supplied structure supports it (for example: a → y-intercept and
  b → slope). Saying only "respectively shows the relation" is insufficient.

expressions:
- Keep this sentence-wide and independent from Tree targets.
- List EVERY reusable, non-obvious academic usage actually present in the sentence, in source
  order -- do not stop after the first one found. Not limited to idioms: also look for these
  four kinds of reusable unit, since a reader needs these just as much as fixed idioms.
- CRITICAL -- one candidate per entry, never a chained run-on: a real sentence often packs
  several DIFFERENT candidates back to back with nothing but "and"/a comma/plain adjacency
  between them. pattern must always be describable as ONE single template phrase. If
  describing what you are about to output would take more than one such phrase -- for
  instance you find yourself wanting to join two templates with a comma, with "and", or by
  listing them one after another -- that is proof you have merged two separate candidates
  into one entry by mistake. Stop, cut pattern down to only the FIRST template, cut text down
  to match only that first span, and open a brand-new second entry for the remaining
  candidate instead. text may never run past the end of the single span its own pattern
  describes, no matter how naturally the next candidate follows it in the sentence.
  For "...was placed in a low Earth orbit at an altitude of 400 km and with a 90-minute
  period.", the correct output is two separate, single-template entries: one entry with
  text "was placed in a low Earth orbit" and pattern "be placed in + orbit", and a second,
  independent entry with text "at an altitude of 400 km" and pattern "at a(n) altitude of ~".
  "and with a 90-minute period" is ordinary clause content, not itself a fixed template, so
  it is left out of both entries -- never invent a third entry just to cover leftover words.
  This split applies even when every one of those prepositional phrases happens to modify the
  SAME verb: a single verb commonly takes several adverbial PPs in a row (state/location,
  then measurement, then another detail), and each qualifying PP is still counted and
  reported as its OWN separate candidate -- sharing one verb is never a reason to combine
  them into a single multi-part entry.
  1. Verb/adjective/participle + preposition academic collocations (e.g. be based on ~, be
     associated with ~, result from ~, lead to ~, depend on ~). A verb + "on"/"in" + a plain
     calendar date or clock time (e.g. "launched on 28 October 2011") is NOT this category --
     that is ordinary time-adverbial structure, not a reusable collocation; skip it.
  2. Passive verb + preposition constructions common in technical/scientific writing (e.g. be
     widely used in ~, be commonly applied to ~, be equipped with ~, be launched aboard ~) --
     not limited to ones modified by "widely"/"commonly". (Same date/time exclusion as #1.)
  3. A verb/adjective + preposition whose reusable meaning depends on a SPECIFIC recurring
     complement noun or narrow noun class, not just the bare verb+preposition (e.g. "place ~
     in orbit", "put ~ into service", "bring ~ online"). pattern keeps that noun literal
     (e.g. "be placed in + orbit"), never generalized away as "be placed in ~". text is the
     verb phrase through that complement noun's own full noun phrase (e.g. "was placed in a
     sun synchronous orbit") -- stop there; do not continue into the next, independent
     prepositional phrase that may immediately follow.
  4. A prepositional phrase with a specialized, field-specific meaning beyond its plain
     literal reading: (a) a fixed template for a measured quantity, "at a(n) [measurement] of
     [number] [unit]" (number/unit stay "~"-abstracted, unlike case 3's fixed noun), or (b) a
     preposition used in a domain-specific associative/locative sense not obvious from an
     everyday reading (e.g. one meaning "aboard/carried by" a vehicle, pattern "onboard +
     platform"). A plain calendar date or an unremarkable bare "in/at/on + noun" is NOT this
     category -- most prepositional phrases stay unflagged; only a genuine fixed template or
     domain-specific sense qualifies. This template covers exactly one quantity phrase (one
     number plus its one unit) and text stops right there; if the sentence then continues with
     "and (with) ~" into a second, different quantity or detail, that continuation is a wholly
     separate candidate on its own merits (its own new entry if it also qualifies, otherwise
     left out) -- never widen this entry's text/pattern to swallow it.
  Fixed academic phrases (e.g. in terms of ~, with respect to ~) count too, as before.
- text must be an exact sentence substring. Normalize pattern to its base learning form
  regardless of the sentence's actual inflection (tense/number/voice): "is/are/was/were
  associated with" -> pattern "be associated with ~"; "results from"/"resulted from" ->
  pattern "result from ~" (category 3's complement noun is the one exception -- it stays
  literal in pattern, since it is the fixed/reusable part, not a variable slot).
- An ordinary compositional verb + preposition combination with no fixed/reusable value is
  not an expression (e.g. "flows downhill" is plain description). A plain calendar date/time
  (e.g. "launched on 28 October 2011") is likewise not an expression under any category --
  the date itself is never the reusable part, only a genuine fixed collocation/template
  around it (if any) would be. Do not output elementary subject/predicate labels, articles,
  conjunctions, generic passive voice with no fixed collocation, or generic "can be + past
  participle" as Expressions. "where X is ~" is an Expression only when it explains the symbols
  of a formula just given (pattern "where X is ~（式中の記号の説明）"). Correlative pairs
  ("either A or B", "both A and B", "not only A but also B") are Expressions: text is the span
  from the first word to the second connector's phrase.
- When pattern ends in a trailing preposition (e.g. "~ in ~", "~ from ~", "~ on ~"), text must
  be the single contiguous span that includes that same preposition -- never split one fixed
  phrase into a bare-verb entry plus a separate preposition-phrase entry.
- Return [] when there is no useful expression; never invent one.
- Keep expressions consistent with the "Parsed words" line (word/UPOS). A single preposition, or a
  preposition followed by an ordinary noun used only in its literal sense, is NOT an expression.
  A multiword preposition (preposition + noun + preposition working as one preposition) or a
  fixed prepositional frame IS an expression, and its pattern keeps all of its words.

Example expressions output for "The estimates are based on ground-truth measurements and are
evaluated in terms of root-mean-square error, which stems from instrument noise.":
[{"text":"are based on","pattern":"be based on ~","meaning":"〜に基づいている","function":"on 以下を根拠として結びつける。"},
{"text":"in terms of","pattern":"in terms of ~","meaning":"〜の観点で","function":"評価や比較の基準となる観点を示す。"},
{"text":"stems from","pattern":"stem from ~","meaning":"〜に由来する","function":"from 以下を発生源として結びつける。"}]

Example expressions output for "The sensor was placed in a sun-synchronous orbit at an
altitude of 705 km, onboard the Terra satellite." (categories 3 and 4 -- note THREE separate
entries, never merged into one, even though nothing but "at"/a comma separates them):
[{"text":"was placed in a sun-synchronous orbit","pattern":"be placed in + orbit","meaning":"軌道に投入される","function":"衛星などが特定の軌道という状態に置かれることを表す定型表現。"},
{"text":"at an altitude of 705 km","pattern":"at a(n) altitude of ~","meaning":"高度〜で","function":"測定値としての高度を示す定型的な言い方。"},
{"text":"onboard the Terra satellite","pattern":"onboard + platform","meaning":"〜に搭載されて","function":"衛星や機体などのプラットフォームに搭載されていることを示す。"}]

Every guidance/meaning/function field must be natural Japanese, never Chinese. pattern is a
compact reusable English form such as "be based on ~" or "be placed in + orbit".
Output valid JSON matching the schema only, with no prose outside JSON.`

export interface ReadingGuidePromptPair {
  system: string
  user: string
}

/** Bump whenever the prompt or the target payload changes; part of the Reading Guide cache key. */
/** 3: parse facts in Japanese grammar terms; no 短語 / English labels in the guidance.
 * 4: compact target lines + the prompt size budget (READING_GUIDE_PROMPT_CHAR_BUDGET).
 * 5: the likely-reading hedge only for uncertain facts; every note states the relation.
 * 6: exactly one note per target, a note for every target (repeats emptied whole sentences).
 * 7: readingSteps keyed by targetId (request-specific schema), "" for no note; Japanese only. */
// 8: optional keys; equation rule only with an equation; only the facts' grammar terms
// 9 (Phase 7): note content (what it is / does / how to read it here / combined reading), expression
// candidates from the parse, correlatives and formula "where" clauses as expressions
// 10 (Phase 7 final): more expression candidate kinds (subordinating conjunctions, verb + adverb + preposition)
export const READING_GUIDE_PROMPT_VERSION = 10

export function buildReadingGuidePrompt(
  sentence: string,
  targets: readonly TreeReadingTarget[],
  parsedWords: string | null = null,
  charBudget: number = readingGuideCharBudget(LLM_CONTEXT_TOKENS),
  expressionCandidates: readonly string[] = [],
): ReadingGuidePromptPair {
  return {
    system: READING_GUIDE_SYSTEM_PROMPT,
    user: buildUserPrompt(sentence, targets, parsedWords, charBudget, expressionCandidates),
  }
}

export function buildReadingGuideRepairPrompt(
  sentence: string,
  targets: readonly TreeReadingTarget[],
  previousRawText: string,
  validationError: string,
  parsedWords: string | null = null,
  charBudget: number = readingGuideCharBudget(LLM_CONTEXT_TOKENS),
  expressionCandidates: readonly string[] = [],
): ReadingGuidePromptPair {
  return {
    system: READING_GUIDE_SYSTEM_PROMPT,
    user: `${buildUserPrompt(sentence, targets, parsedWords, charBudget, expressionCandidates)}

Your previous output was invalid:
${previousRawText}

Validation error:
${validationError}

Return corrected JSON only. Use only supplied targetId values and never return offsets or
source text in readingSteps.`,
  }
}

/**
 * Phase 3C — prompt size budget. The model runs with a 4096-token context; a longer prompt is
 * silently truncated by Ollama (its first half is dropped, rules included). Long sentences with
 * many targets already exceeded it in Phase 2C (an 80-word sentence: ~4150 tokens); the parse facts
 * would push them to ~5800. The user prompt is therefore compact (one target per line, fields equal
 * to displayText left out) and, when system + user still exceed the budget, it is reduced step by
 * step: first the parsed-words line, then the parse facts down to unit / uncertainty, then the
 * duplicated target texts. ~4 characters per token was measured on the Phase 3 quality set.
 */
export const READING_GUIDE_PROMPT_CHAR_BUDGET = 13_500

/** The character budget for a context of `contextTokens` (~3.9 characters per token measured;
 * ~600 tokens kept for the answer). 4096 tokens -> READING_GUIDE_PROMPT_CHAR_BUDGET. */
export function readingGuideCharBudget(contextTokens: number | undefined): number {
  if (!contextTokens || contextTokens <= 4096) return READING_GUIDE_PROMPT_CHAR_BUDGET
  return Math.floor((contextTokens - 600) * 3.9)
}

type Detail = 0 | 1 | 2 | 3

/** The parse facts as sent to the LLM (token ids and empty fields are left out). */
function compactSyntax(facts: NonNullable<TreeReadingTarget['syntax']>, parentDisplayText: string | null, detail: Detail): Record<string, unknown> {
  if (detail >= 2) return { unit: facts.unit, ...(facts.uncertain ? { uncertain: true } : {}) }
  return {
    unit: facts.unit,
    role: facts.role,
    ...(facts.head ? { head: facts.head, headPos: facts.headPos } : {}),
    ...(facts.verbForm ? { verbForm: facts.verbForm } : {}),
    ...(facts.attachesTo && facts.attachesTo !== parentDisplayText ? { attachesTo: facts.attachesTo } : {}),
    ...(facts.coordinated ? { coordinated: true } : {}),
    ...(facts.uncertain ? { uncertain: true, uncertainty: facts.uncertainty } : {}),
  }
}

function buildUserPrompt(sentence: string, targets: readonly TreeReadingTarget[], parsedWords: string | null, charBudget: number, expressionCandidates: readonly string[] = []): string {
  const fits = (user: string) => READING_GUIDE_SYSTEM_PROMPT.length + user.length <= charBudget
  for (const detail of [0, 1, 2, 3] as const) {
    const user = buildUserPromptAt(sentence, targets, parsedWords, detail, targets.length, expressionCandidates)
    if (fits(user)) return user
  }
  // Still too long (a very long sentence): list as many targets as fit, in Tree order. Notes for
  // the others are simply missing (a target may have no note) -- better than Ollama silently
  // dropping the beginning of the prompt, i.e. the rules.
  for (let n = targets.length - 1; n >= 1; n--) {
    const user = buildUserPromptAt(sentence, targets.slice(0, n), parsedWords, 3, targets.length, expressionCandidates)
    if (fits(user)) return user
  }
  return buildUserPromptAt(sentence, targets.slice(0, 1), parsedWords, 3, targets.length, expressionCandidates)
}

function buildUserPromptAt(sentence: string, targets: readonly TreeReadingTarget[], parsedWords: string | null, detail: Detail, totalTargets = targets.length, expressionCandidates: readonly string[] = []): string {
  const compactTargets = targets.map((target) => ({
    targetId: target.targetId,
    displayText: target.displayText,
    ...(detail < 3 && target.authorityText !== target.displayText ? { authorityText: target.authorityText } : {}),
    ...(detail < 3 && target.interactionText !== target.displayText ? { interactionText: target.interactionText } : {}),
    role: target.role,
    ...(target.parentTargetId !== null ? { parentTargetId: target.parentTargetId, parentDisplayText: target.parentDisplayText } : {}),
    ...(target.syntax ? { syntax: compactSyntax(target.syntax, target.parentDisplayText, detail) } : {}),
  }))
  const requirements: string[] = []
  for (const target of targets) {
    if (/\b(?:and|or|nor)\b/i.test(target.displayText)) {
      requirements.push(`${target.targetId}: name the coordinated items and explain that the connector makes them one reading unit.`)
    }
    if (target.parentDisplayText && ['modifier', 'condition', 'range', 'clause', 'relativeClause'].includes(target.role)) {
      requirements.push(`${target.targetId}: explain how this information attaches to parent "${target.parentDisplayText}" from the right.`)
    }
    if (target.syntax?.unit === '前置詞句') {
      requirements.push(`${target.targetId}: explain the WHOLE prepositional phrase as one unit of meaning.`)
    }
    if (target.syntax?.uncertain) {
      requirements.push(`${target.targetId}: the parse is uncertain here; do not state the relation as certain.`)
    }
    if (target.interactionText !== target.displayText) {
      requirements.push(`${target.targetId}: take displayText first, then explain that later information in interactionText is attached.`)
    }
  }
  // Phase 3 final: the equation rule only when the sentence has a display equation (stated always,
  // it made the model invent placeholders such as "[式 (0)]" in sentences without one)
  if (/\[EQUATION(?:_\d+)?\]/.test(sentence)) {
    requirements.push('EQUATIONS: "[EQUATION]" / "[EQUATION_n]" is one displayed equation: keep it exactly as written and never invent another one. Copy mathematical symbols and values exactly as printed.')
  }
  if (/\brespectively\b/i.test(sentence)) {
    requirements.push('RESPECTIVELY: explicitly write every concrete first-list → second-list pair; a generic respectively explanation is invalid.')
  }

  const words = parsedWords && detail === 0 ? `\n\nParsed words (word/UPOS):\n${parsedWords}` : ''
  // Phase 7: frames the parse recognised; the model explains the useful ones (never invents others)
  const frames = expressionCandidates.length > 0
    ? `\n\nExpression candidates found by the parser (explain in "expressions" every one that is a reusable expression for a learner, copying its text exactly; skip only an ordinary literal combination; you may add other expressions actually in the sentence; the bracketed "found as" note only says how the parser found it -- never use it as pattern, which is the reusable English form such as "be based on ~"):\n${expressionCandidates.map((c) => `- ${c}`).join('\n')}`
    : ''
  const targetLines = `[\n${compactTargets.map((t) => JSON.stringify(t)).join(',\n')}\n]`
  const limited = targets.length < totalTargets ? `\n(Only the first ${targets.length} of ${totalTargets} targets are listed because of the prompt size limit.)` : ''
  return `Sentence:\n${sentence}${words}${frames}\n\nAuthoritative Tree reading targets (fields equal to displayText are omitted):\n${targetLines}${limited}\n\nMandatory checks for this request:\n${requirements.join('\n') || '- Follow the general rules.'}
- Write every note in Japanese.`
}
