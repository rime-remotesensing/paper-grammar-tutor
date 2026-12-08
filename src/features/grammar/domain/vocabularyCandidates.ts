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
function llmTextOf(llm: Projection, range: SourceRange): string | null {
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
  const tokens = grammarTokensOf(syntax)
  if (!tokens || !analysis || !llm || tokens.length === 0) return []
  const units: Array<{ start: number; tokens: StanzaToken[] }> = []
  const used = new Set<number>()
  // noun chunks, longest first, so a chunk inside a longer one is not offered separately
  const chunks = tokens
    .filter((t) => t.upos === 'NOUN' || t.upos === 'PROPN')
    .map((h) => chunkOf(h, tokens))
    .filter((c): c is StanzaToken[] => c !== null)
    .sort((a, b) => b.length - a.length)
  for (const chunk of chunks) {
    if (chunk.some((t) => used.has(t.id) || isSynthetic(t, analysis))) continue
    chunk.forEach((t) => used.add(t.id))
    units.push({ start: chunk[0]!.start, tokens: chunk })
  }
  for (const t of tokens) {
    if (used.has(t.id) || isSynthetic(t, analysis)) continue
    if (t.upos === 'VERB') {
      const particle = tokens.find((x) => x.head === t.id && x.deprel === 'compound:prt' && x.id > t.id)
      if (particle && !used.has(particle.id) && !tokens.some((x) => x.id > t.id && x.id < particle.id && x.upos !== 'ADV')) {
        used.add(particle.id)
        units.push({ start: t.start, tokens: [t, particle] })
      } else units.push({ start: t.start, tokens: [t] })
    } else if (t.upos === 'NOUN' || t.upos === 'PROPN' || t.upos === 'ADJ' || t.upos === 'ADV') {
      units.push({ start: t.start, tokens: [t] })
    }
  }
  const out: string[] = []
  for (const u of units.sort((a, b) => a.start - b.start)) {
    const first = u.tokens.reduce((m, t) => Math.min(m, t.start), Infinity)
    const last = u.tokens.reduce((m, t) => Math.max(m, t.end), -Infinity)
    const range = analysisRangeToSourceRange(analysis, first, last)
    const text = range ? llmTextOf(llm, range) : null
    if (text && !out.includes(text)) out.push(text)
  }
  return out
}
