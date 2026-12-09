import type { StanzaToken } from './stanzaSyntaxAuthority.ts'
import type { SyntaxTrackResult } from './syntaxTrack.ts'
import { syntheticRangeAt, type Projection } from './textProjection.ts'
import { analysisRangeToSourceRange, grammarTokensOf } from './vocabularyGrammar.ts'
import { llmTextOf } from './vocabularyCandidates.ts'

/**
 * Phase 7 — candidate EXPRESSIONS (表現・語法) found in the parse, offered to the Reading Guide call.
 *
 * The model alone often answered "none" for sentences built on a reusable frame ("is based on",
 * "with respect to", "either ... or", "makes it possible to"). These candidates are recognised from
 * dependency relations and parts of speech only -- never from a list of phrases:
 *  - complex prepositions: preposition + noun + preposition working as one ("in terms of",
 *    "with respect to", "as a function of", "in conjunction with") and fixed multiword expressions
 *    (UD `fixed`: "due to", "such as");
 *  - a participle / adjective with the preposition that introduces its complement ("is based on",
 *    "associated with", "capable of", "defined as", "compared to");
 *  - a verb directly followed by the preposition of its complement ("accounts for");
 *  - correlative pairs ("either ... or", "both ... and", "neither ... nor", "not only ... but also");
 *  - "make it + adjective (+ to)" ("makes it possible to");
 *  - "where" + a clause about a mathematical symbol (the variables of a formula explained).
 * The model decides which are worth teaching and explains them; its expressions are grounded in the
 * sentence as before (readingGuideGrounding.ts), so nothing outside the sentence can appear.
 */
export interface ExpressionCandidate {
  /** Exact text of the LLM input. */
  text: string
  /** What kind of frame the parse shows (English, for the prompt). */
  kind: string
}

const PREP_DEPRELS = new Set(['case', 'mark'])
const COMPLEMENT_DEPRELS = /^(?:obl|nmod|advcl|xcomp|ccomp|acl)/
const isPastParticiple = (t: StanzaToken) => t.xpos === 'VBN' || (t.upos === 'VERB' && /VerbForm=Part/.test(t.feats ?? '') && /(?:Tense=Past|Voice=Pass)/.test(t.feats ?? ''))
const adjacent = (a: StanzaToken, b: StanzaToken, text: string) => b.start >= a.end && /^\s*$/.test(text.slice(a.end, b.start))

/** The kind labels of the candidates (never an expression's pattern). */
const KIND_LABEL = /^(?:fixed multiword expression|complex preposition|past participle \+ preposition|adjective \+ preposition|verb \+ preposition|verb \+ it \+ adjective|correlative pair|where \+ explanation|subordinating conjunction)/i

/** Phase 7: a pattern the model copied from a candidate's kind label ("past participle +
 * preposition"), or wrote with Japanese / Chinese words ("because of + 限定詞 + 名詞 + 和") -- a
 * pattern is the reusable ENGLISH form -- is replaced by the expression's own words. */
export function patternOrText(pattern: string, text: string): string {
  return KIND_LABEL.test(pattern.trim()) || /[぀-ヿ㐀-鿿]/.test(pattern) ? `${text.trim()} ~` : pattern
}

export function expressionCandidates(syntax: SyntaxTrackResult | null, analysis: Projection | null, llm: Projection | null): ExpressionCandidate[] {
  const tokens = grammarTokensOf(syntax)
  if (!tokens || !syntax || !analysis || !llm || tokens.length === 0) return []
  const text = syntax.analysisText
  const byId = new Map(tokens.map((t) => [t.id, t]))
  const children = (t: StanzaToken) => tokens.filter((c) => c.head === t.id)
  const synthetic = (t: StanzaToken) => { for (let i = t.start; i < t.end; i++) if (syntheticRangeAt(analysis, i)) return true; return false }
  const found: Array<{ start: number; end: number; kind: string }> = []
  const base = (deprel: string) => deprel.split(':')[0] ?? deprel
  /** `p` begins a fixed multiword expression ("because" of "because of"). */
  const startsFixed = (p: StanzaToken) => children(p).some((c) => c.deprel === 'fixed')
  /** `p` follows verb `v` directly, or with only `v`'s own adverbs between them. */
  const afterOwnAdverbs = (v: StanzaToken, p: StanzaToken) => p.id > v.id && tokens.filter((x) => x.id > v.id && x.id < p.id).every((x) => x.upos === 'ADV' && x.head === v.id)
  const add = (first: StanzaToken, last: StanzaToken, kind: string) => {
    if (last.end > first.start) found.push({ start: first.start, end: last.end, kind })
  }

  for (const t of tokens) {
    // fixed multiword expressions ("due to", "such as", "as well as")
    const fixed = children(t).filter((c) => c.deprel === 'fixed')
    if (fixed.length > 0) add(t, fixed[fixed.length - 1]!, 'fixed multiword expression')

    // complex preposition: ADP (det)? NOUN ADP, the noun's nmod introduced by the second ADP
    if (t.upos === 'NOUN') {
      const lead = children(t).find((c) => c.deprel === 'case' && c.upos === 'ADP' && c.id < t.id)
      const tail = children(t).filter((c) => /^nmod/.test(c.deprel)).map((n) => children(n).find((c) => c.deprel === 'case' && c.upos === 'ADP')).find((p) => p && adjacent(t, p, text))
      const between = lead ? tokens.filter((x) => x.id > lead.id && x.id < t.id) : []
      if (lead && tail && between.every((x) => x.upos === 'DET')) add(lead, tail, 'complex preposition (preposition + noun + preposition)')
    }

    // participle / adjective + the preposition of its complement ("is based on", "capable of")
    if (isPastParticiple(t) || t.upos === 'ADJ') {
      // never the first word of a fixed expression ("overlooked because" of "because of")
      const prep = children(t).filter((c) => COMPLEMENT_DEPRELS.test(c.deprel)).map((n) => children(n).find((c) => PREP_DEPRELS.has(c.deprel) && c.upos !== 'PART')).find((p) => p && adjacent(t, p, text) && !startsFixed(p))
      if (prep) {
        const aux = children(t).find((c) => (c.deprel === 'aux:pass' || c.deprel === 'cop') && adjacent(c, t, text))
        add(aux ?? t, prep, isPastParticiple(t) ? 'past participle + preposition' : 'adjective + preposition')
      }
    }

    // verb + the preposition of its complement, directly after it or after the verb's own adverbs
    // ("accounts for", "contributes substantially to")
    if (t.upos === 'VERB' && !isPastParticiple(t)) {
      const prep = children(t).filter((c) => /^obl/.test(c.deprel)).map((n) => children(n).find((c) => c.deprel === 'case' && c.upos === 'ADP')).find((p) => p && !startsFixed(p) && afterOwnAdverbs(t, p))
      if (prep) add(t, prep, prep.id === t.id + 1 ? 'verb + preposition' : 'verb + preposition (an adverb between them)')
    }

    // the subordinating conjunction of an adverbial clause ("Although", "because", "whereas")
    if (t.upos === 'SCONJ' && t.deprel === 'mark') {
      const clause = byId.get(t.head)
      if (clause && base(clause.deprel) === 'advcl') {
        const fixedTail = children(t).filter((c) => c.deprel === 'fixed')
        add(t, fixedTail[fixedTail.length - 1] ?? t, 'subordinating conjunction of an adverbial clause -- a clause frame worth teaching, e.g. "although ~" (譲歩), "because ~" (理由)')
      }
    }

    // make it + ADJ (+ to): an expletive "it" object and an adjectival complement
    const expl = children(t).find((c) => c.deprel === 'expl' || (c.deprel === 'obj' && /^it$/i.test(c.text)))
    const adj = children(t).find((c) => c.deprel === 'xcomp' && c.upos === 'ADJ')
    if (t.upos === 'VERB' && expl && adj && expl.id < adj.id) {
      const to = tokens.find((x) => x.id === adj.id + 1 && /^(?:to|for)$/i.test(x.text))
      add(t, to ?? adj, 'verb + it + adjective (+ to)')
    }

    // correlatives: both / either / neither ... and / or / nor
    if (t.deprel === 'cc:preconj') {
      const first = byId.get(t.head)
      const second = first ? tokens.find((c) => c.head === first.id && c.deprel === 'conj') : undefined
      const cc = second ? children(second).find((c) => c.deprel === 'cc') : undefined
      if (cc && second) add(t, second, 'correlative pair')
    }

    // not only ... but (also)
    if (/^only$/i.test(t.text)) {
      const not = tokens.find((x) => x.id === t.id - 1 && /^not$/i.test(x.text))
      const but = not ? tokens.find((x) => x.id > t.id && /^but$/i.test(x.text) && x.upos === 'CCONJ') : undefined
      if (not && but) {
        const also = tokens.find((x) => x.id === but.id + 1 && /^also$/i.test(x.text))
        add(not, also ?? but, 'correlative pair')
      }
    }

    // where + a clause about a mathematical symbol (the variables of a formula)
    if (/^where$/i.test(t.text)) {
      const clause = byId.get(t.head)
      const subject = clause ? children(clause).find((c) => /^nsubj/.test(c.deprel)) : undefined
      if (clause && subject && synthetic(subject) && clause.id > t.id) add(t, clause, 'where + explanation of a symbol')
    }
  }

  const out: ExpressionCandidate[] = []
  for (const f of found.sort((a, b) => a.start - b.start || b.end - a.end)) {
    const range = analysisRangeToSourceRange(analysis, f.start, f.end)
    const span = range ? llmTextOf(llm, range) : null
    if (span && !out.some((o) => o.text === span)) out.push({ text: span, kind: f.kind })
  }
  return out
}
