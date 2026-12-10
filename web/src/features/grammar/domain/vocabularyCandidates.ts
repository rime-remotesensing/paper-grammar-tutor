import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { SyntaxTrackResult } from './syntaxTrack.ts'
import { syntheticRangeAt, type Projection } from './textProjection.ts'
import { analysisRangeToSourceRange, grammarTokensOf, type SourceRange } from './vocabularyGrammar.ts'

/**
 * Phase 3B — candidate vocabulary UNITS from the parse, offered to the learning-support LLM call.
 *
 * Without the old structure analysis in the same call, Qwen tended to list a sentence word by word
 * and to split technical compounds into single words (measured: multiword compound terms kept
 * whole dropped from 15/25 in Phase 2C to 4-6/25). Offering the parse's own units fixes this while
 * the LLM still decides WHICH units are worth learning and writes their meaning:
 *  - noun chunks: a noun with the compound / flat / adjective modifiers directly before it
 *    ("land surface temperature retrieval algorithm", "split-window coefficients");
 *  - verbs, with a particle when the parse attaches one ("carried out");
 *  - nouns, adjectives and adverbs outside such a chunk.
 * Units are taken from tags and relations only (no word lists), never include an internal stand-in
 * (math token / display-equation surrogate), and are returned as text of the LLM input, in source
 * order, so a chosen unit grounds exactly and maps to Stanza tokens.
 */

const CHUNK_DEPRELS = new Set(['compound', 'flat', 'amod'])

/** An adjective, or a participle used as one before its noun (Phase 5: "burned" of "burned area
 * mapping" -- tagged VERB, VerbForm=Part -- belongs to the term like an adjective does). */
const isAdjectival = (t: StanzaToken) => t.upos === 'ADJ' || (t.upos === 'VERB' && /(?:^|\|)VerbForm=Part(?:\||$)/.test(t.feats ?? ''))

function isSynthetic(t: StanzaToken, analysis: Projection): boolean {
  for (let i = t.start; i < t.end; i++) if (syntheticRangeAt(analysis, i) || analysis.sourceIndexOf[i] === null) return true
  return false
}

/** Token ids of the noun chunk headed by `head` (its compound / flat / ADJ amod dependents to the
 * left, recursively), or null when the head has none or the span is not contiguous. */
function chunkOf(head: StanzaToken, tokens: readonly StanzaToken[]): StanzaToken[] | null {
  const ids = new Set<number>([head.id])
  const add = (id: number) => {
    for (const t of tokens) {
      if (t.head !== id || t.id >= head.id || ids.has(t.id)) continue
      if (CHUNK_DEPRELS.has(t.deprel) && (t.deprel !== 'amod' || isAdjectival(t))) { ids.add(t.id); add(t.id) }
      else if (t.deprel === 'punct' && ids.size > 1) { ids.add(t.id) }
    }
  }
  add(head.id)
  if (ids.size < 2) return null
  const members = tokens.filter((t) => ids.has(t.id)).sort((a, b) => a.start - b.start)
  const first = members[0]!
  const last = members[members.length - 1]!
  // contiguous in the token order, and not starting / ending with punctuation
  if (tokens.some((t) => t.start >= first.start && t.end <= last.end && !ids.has(t.id))) return null
  if (first.upos === 'PUNCT' || last.upos === 'PUNCT') return null
  return members
}

/** The text of the LLM input that stands for SOURCE range `range` (null when it is not one
 * contiguous piece of the LLM text). */
export function llmTextOf(llm: Projection, range: SourceRange): string | null {
  let s = -1
  let e = -1
  for (let i = 0; i < llm.text.length; i++) {
    const src = llm.sourceIndexOf[i]
    if (src === null || src === undefined || src < range.start || src >= range.end) continue
    if (s === -1) s = i
    e = i + 1
  }
  if (s === -1) return null
  const text = llm.text.slice(s, e)
  for (let i = s; i < e; i++) if (llm.sourceIndexOf[i] === null && !/\s/.test(llm.text[i]!)) return null
  return text
}

export function vocabularyCandidates(syntax: SyntaxTrackResult | null, analysis: Projection | null, llm: Projection | null): string[] {
  return vocabularyCandidateUnits(syntax, analysis, llm).map((u) => u.text)
}

/** A candidate unit with what the parse says about it (Phase 7), for the learning-support prompt:
 * the meaning must fit the unit's part of speech in THIS sentence ("models" as a verb). */
export interface VocabularyCandidateUnit {
  text: string
  /** Short English note: word class, base form when inflected, abbreviation pairing. */
  note: string
}

const WORD_CLASS: Record<string, string> = { VERB: 'verb', NOUN: 'noun', PROPN: 'proper noun', ADJ: 'adjective', ADV: 'adverb' }

/** Words written as one with hyphens ("near-infrared", "5-10x", "wall-clock"): the parser splits
 * them into tokens with no space between; they are one vocabulary unit. Token id -> its group. */
function hyphenGroups(tokens: readonly StanzaToken[]): Map<number, StanzaToken[]> {
  const groups = new Map<number, StanzaToken[]>()
  const sorted = [...tokens].sort((a, b) => a.start - b.start)
  let run: StanzaToken[] = []
  const flush = () => {
    if (run.length >= 3 && run.some((t) => /^[-‐‑–]$/.test(t.text))) for (const t of run) groups.set(t.id, run)
    run = []
  }
  for (const t of sorted) {
    const prev = run[run.length - 1]
    if (prev && prev.end === t.start && (/^[-‐‑–]$/.test(t.text) || /^[-‐‑–]$/.test(prev.text))) run.push(t)
    else { flush(); run = [t] }
  }
  flush()
  return groups
}

/** A noun between two prepositions, preposition (+ article) + NOUN + the preposition of its nmod
 * directly after it: the shape of a complex preposition ("with respect to", "in terms of", "as a
 * function of") -- but also of an ordinary phrase ("in variations of"), which the parse cannot tell
 * apart. Returns the frame's words ("with respect to"), or null. */
export function complexPrepositionFrame(t: StanzaToken, tokens: readonly StanzaToken[], text: string): string | null {
  if (t.upos !== 'NOUN') return null
  const children = tokens.filter((c) => c.head === t.id)
  const lead = children.find((c) => c.deprel === 'case' && c.upos === 'ADP' && c.id < t.id)
  if (!lead || tokens.some((x) => x.id > lead.id && x.id < t.id && x.upos !== 'DET')) return null
  const tail = children.filter((c) => /^nmod/.test(c.deprel)).map((n) => tokens.find((p) => p.head === n.id && p.deprel === 'case' && p.upos === 'ADP' && p.start >= t.end && /^\s*$/.test(text.slice(t.end, p.start)))).find((p) => p !== undefined)
  return tail ? text.slice(lead.start, tail.end) : null
}

/** "(NBR)" right after a noun chunk: the abbreviation of that term (an all-capital token in
 * parentheses, adjacent to the chunk). */
function abbreviationAfter(chunkEnd: StanzaToken, tokens: readonly StanzaToken[]): StanzaToken[] | null {
  const i = tokens.findIndex((t) => t.id === chunkEnd.id)
  const [open, abbr, close] = [tokens[i + 1], tokens[i + 2], tokens[i + 3]]
  if (!open || !abbr || !close || open.text !== '(' || close.text !== ')') return null
  return /^[A-Z][A-Za-z0-9-]{1,9}$/.test(abbr.text) && /[A-Z].*[A-Z]/.test(abbr.text) ? [open, abbr, close] : null
}

function noteOf(unit: StanzaToken[], kind: 'chunk' | 'word' | 'hyphen' | 'abbreviation' | 'particle', all: readonly StanzaToken[] = []): string {
  if (kind === 'hyphen') {
    // Phase 7: a hyphenated word modifying a noun -- directly or coordinated with such a modifier
    // ("small and short-lived fires") -- is a compound adjective, whatever its last part is
    const top = unit.find((t) => !unit.some((o) => o.id === t.head))
    let first = top
    for (let guard = 0; first && first.deprel.startsWith('conj') && guard < 32; guard++) first = all.find((x) => x.id === first!.head)
    if (top && (top.deprel === 'amod' || first?.deprel === 'amod')) return 'compound adjective (one hyphenated word)'
  }
  if (kind === 'abbreviation') return 'technical term with its abbreviation in parentheses -- one item'
  if (kind === 'chunk') return 'noun phrase'
  if (kind === 'particle') return 'phrasal verb'
  const head = kind === 'hyphen' ? unit.find((t) => !/^[-‐‑–]$/.test(t.text) && !unit.some((o) => o.id !== t.id && t.head === o.id)) ?? unit[unit.length - 1]! : unit[0]!
  const cls = WORD_CLASS[head.upos ?? ''] ?? 'word'
  const base = head.lemma && head.lemma.toLowerCase() !== head.text.toLowerCase() && kind === 'word' ? `, base form "${head.lemma}"` : ''
  const participle = head.upos === 'VERB' && /VerbForm=(?:Part|Ger)/.test(head.feats ?? '') ? ' (participle / -ing form)' : ''
  return `${kind === 'hyphen' ? 'hyphenated ' : ''}${cls}${participle}${base}`
}

export function vocabularyCandidateUnits(syntax: SyntaxTrackResult | null, analysis: Projection | null, llm: Projection | null): VocabularyCandidateUnit[] {
  const tokens = grammarTokensOf(syntax)
  if (!tokens || !analysis || !llm || tokens.length === 0) return []
  const hyphen = hyphenGroups(tokens)
  const units: Array<{ start: number; tokens: StanzaToken[]; kind: 'chunk' | 'word' | 'hyphen' | 'abbreviation' | 'particle'; frame?: string }> = []
  const used = new Set<number>()
  // a chunk takes the whole of every hyphenated word it touches ("near-infrared bands")
  const withHyphenGroups = (members: StanzaToken[]): StanzaToken[] => {
    const ids = new Set(members.map((t) => t.id))
    for (const t of members) for (const g of hyphen.get(t.id) ?? []) ids.add(g.id)
    return tokens.filter((t) => ids.has(t.id)).sort((a, b) => a.start - b.start)
  }
  // noun chunks, longest first, so a chunk inside a longer one is not offered separately
  const chunks = tokens
    .filter((t) => t.upos === 'NOUN' || t.upos === 'PROPN')
    .map((h) => chunkOf(h, tokens))
    .filter((c): c is StanzaToken[] => c !== null)
    .map(withHyphenGroups)
    .sort((a, b) => b.length - a.length)
  for (const chunk of chunks) {
    if (chunk.some((t) => used.has(t.id) || isSynthetic(t, analysis))) continue
    const abbreviation = abbreviationAfter(chunk[chunk.length - 1]!, tokens)
    const members = abbreviation && !abbreviation.some((t) => used.has(t.id)) ? [...chunk, ...abbreviation] : chunk
    members.forEach((t) => used.add(t.id))
    units.push({ start: chunk[0]!.start, tokens: members, kind: members === chunk ? 'chunk' : 'abbreviation' })
  }
  for (const t of tokens) {
    if (used.has(t.id) || isSynthetic(t, analysis)) continue
    // a noun in the shape of a complex preposition keeps its place (it may be an ordinary content
    // noun, "in variations of"); its note asks for the meaning of the whole frame when it is one
    const frame = complexPrepositionFrame(t, tokens, syntax!.analysisText)
    if (frame) {
      units.push({ start: t.start, tokens: [t], kind: 'word', frame })
      continue
    }
    const group = hyphen.get(t.id)
    if (group) {
      if (group.some((g) => used.has(g.id) || isSynthetic(g, analysis))) continue
      group.forEach((g) => used.add(g.id))
      if (group.some((g) => g.upos === 'NOUN' || g.upos === 'PROPN' || g.upos === 'ADJ' || g.upos === 'VERB' || g.upos === 'ADV')) units.push({ start: group[0]!.start, tokens: group, kind: 'hyphen' })
      continue
    }
    if (t.upos === 'VERB') {
      const particle = tokens.find((x) => x.head === t.id && x.deprel === 'compound:prt' && x.id > t.id)
      if (particle && !used.has(particle.id) && !tokens.some((x) => x.id > t.id && x.id < particle.id && x.upos !== 'ADV')) {
        used.add(particle.id)
        units.push({ start: t.start, tokens: [t, particle], kind: 'particle' })
      } else units.push({ start: t.start, tokens: [t], kind: 'word' })
    } else if (t.upos === 'NOUN' || t.upos === 'PROPN' || t.upos === 'ADJ' || t.upos === 'ADV') {
      units.push({ start: t.start, tokens: [t], kind: 'word' })
    }
  }
  const out: VocabularyCandidateUnit[] = []
  for (const u of units.sort((a, b) => a.start - b.start)) {
    const first = u.tokens.reduce((m, t) => Math.min(m, t.start), Infinity)
    const last = u.tokens.reduce((m, t) => Math.max(m, t.end), -Infinity)
    const range = analysisRangeToSourceRange(analysis, first, last)
    const text = range ? llmTextOf(llm, range) : null
    if (!text || out.some((o) => o.text === text)) continue
    const note = noteOf(u.tokens, u.kind, tokens)
    out.push({ text, note: u.frame ? `${note}; inside "${u.frame}" -- if that is one complex preposition, give the meaning of the whole phrase` : note })
  }
  return out
}
