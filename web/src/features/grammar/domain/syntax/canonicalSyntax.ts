/**
 * Phase 2B — Canonical Syntax Representation (CSR).
 *
 * One parser-derived description of the analysed text that every syntax display (Basic
 * Skeleton, Structure Tree, Reading Guide targets) is projected from. Built deterministically
 * from the Stanza dependency parse (buildCanonicalSyntax.ts); no LLM output is ever an input.
 *
 * Three things are kept INDEPENDENT (never inferred from one another):
 *  - `status`        — did the parser produce a usable parse at all;
 *  - `unit.kind`     — what grammatical kind of input this is (clause, noun phrase, ...);
 *  - `unit.reliability` / `uncertainties` — how much the interpretation can be trusted.
 * A parse that merely returned tokens is NOT thereby a grammatically trustworthy analysis:
 * reliability is lowered by structural warning signs (a subject that starts with a preposition,
 * a selection that seems to start or end mid-constituent, several sentences parsed as one...).
 *
 * Positions: every `Element` span is in ANALYSIS-text coordinates (the text Stanza parsed) and
 * is derived mechanically from token ids; mapping back to the user's source text goes through
 * the Phase 2A Projection (`tokens[].origin` tells which tokens are analysis-only surrogates).
 *
 * Extension point: `parser.engines` lists which analyses contributed. A constituency parse can
 * later add phrase boundaries to the same units without changing the element model (every
 * element is a token-id set plus a head), which is why phrases and clauses reference tokens and
 * never carry parser-specific structure.
 */

// v2: PhraseNode.head -> headPhrase, which no longer contains the preposition
// v3 (Phase 5): primaryUnitIndex; leading figure / table labels demoted before units are split
// v4: ClauseNode.sharedArguments (an object / complement shared by coordinated predicates) and the
//     verbs coordinated with a copula ("is and remains stable") as predicates of their own
export const CSR_SCHEMA_VERSION = 4 as const

/** Grammatical kind of one unit (≈ one sentence or one selected fragment). Titles and
 * headings are NOT kinds: they cannot be recognised from grammar alone, so a verbless title is a
 * `nounPhrase` (or `prepPhrase`) and its possible title/heading role is only a display hint. */
export type InputKind =
  | 'clause'                  // finite main clause (overt or implied subject)
  | 'subordinateClauseOnly'   // finite clause introduced by a subordinator / relative word, no main clause
  | 'nonFinitePhrase'         // infinitive / participle / gerund-headed construction, no finite verb
  | 'nounPhrase'              // nominal head, no predicate (titles, headings, captions, NPs)
  | 'prepPhrase'              // nominal head introduced by a preposition
  | 'otherPhrase'             // adjective / adverb / other non-predicate head
  | 'fragment'                // clause-like, but the selection appears truncated or lacks its subject
  | 'undetermined'            // the parse gives no usable head (e.g. punctuation/symbol root)

export type InputTrait =
  | 'imperative'              // finite verb in imperative mood, subject not overt
  | 'multipleSentences'       // the input contains more than one sentence unit
  | 'startsMidConstituent'    // selection seems to begin inside a sentence
  | 'endsMidConstituent'      // selection seems to end inside a sentence
  | 'relativeClauseOnly'      // subordinateClauseOnly introduced by a relative word
  | 'containsEquation'        // a display-equation surrogate is part of the analysis text
  | 'citationRemoved'         // citation markers were removed before parsing
  | 'labelPrefix'             // a figure/table/section label precedes the head ("Fig. 3.", "2.3")

export type TokenOrigin = 'source' | 'equation-surrogate' | 'math-run' | 'synthetic'

export interface SyntaxToken {
  id: number
  text: string
  start: number
  end: number
  upos: string | null
  feats: string | null
  head: number
  deprel: string
  /** Where the token's characters come from (Phase 2A Projection). Only 'source' tokens are text
   * the user selected; the others are analysis-only stand-ins mapped back by position. */
  origin: TokenOrigin
  unitIndex: number
}

/** Every syntactic element is grounded in tokens. `text === analysisText.slice(start, end)`. */
export interface Element {
  tokenIds: number[]
  headTokenId: number
  start: number
  end: number
  text: string
  /** Citation-free rendering when citations were pruned inside the span; else null. */
  presentationText: string | null
}

export type Argument =
  | { realization: 'overt'; element: Element }
  /** Grammatically understood but not written. Has NO source position by construction. */
  | { realization: 'implied'; kind: 'imperativeYou' }
  /** Parsed as the subject, but structurally suspicious (e.g. begins with a preposition — the
   * real subject head likely lies outside the selection). Never shown as a confirmed subject. */
  | { realization: 'uncertain'; element: Element; reason: UncertaintyKind }

export type FivePattern =
  | { applicable: true; pattern: 'SV' | 'SVC' | 'SVO' | 'SVOO' | 'SVOC' }
  | {
      applicable: false
      reason: 'impliedSubject' | 'noMainClause' | 'nonFinite' | 'noPredicate' | 'noSubject' | 'uncertainSubject' | 'unclassifiable'
      /** The pattern the predicate's own O/C/IO would give, for an explicitly-labelled reference
       * display (e.g. an imperative "SVO (主語 you の省略)"); null when even that is not meaningful. */
      reference: 'SV' | 'SVC' | 'SVO' | 'SVOO' | 'SVOC' | null
    }

export type Finiteness = 'finite' | 'nonFinite' | 'unknown'

export interface PredicateNode {
  id: string
  verb: Element
  finiteness: Finiteness
  mood: 'indicative' | 'imperative' | 'unknown'
  subject: Argument | null
  object: Element | null
  indirectObject: Element | null
  complement: Element | null
  /** Coordinating conjunction before a coordinated predicate. */
  connector: Element | null
  fivePattern: FivePattern
}

export type ClauseRelation = 'main' | 'coordinate' | 'subordinate' | 'relative' | 'complement' | 'nonFiniteModifier' | 'parataxis' | 'other'

export interface ClauseNode {
  id: string
  relation: ClauseRelation
  finiteness: Finiteness
  parentId: string | null
  /** Subordinator / complementizer / infinitival "to" introducing the clause. */
  marker: Element | null
  predicates: PredicateNode[]
  /** Arguments shared by coordinated predicates of this clause (each sharing predicate also carries
   * the element in its own slot). */
  sharedArguments: SharedArgument[]
}

/** An argument shared by coordinated predicates of one clause ("We collected and analyzed THE DATA"):
 * the parse attaches it to the first of them, written after the last (syntax/sharedDependents.ts). */
export interface SharedArgument {
  slot: 'object' | 'indirectObject' | 'complement'
  element: Element
  /** Ids (PredicateNode.id) of the predicates sharing it, in source order. */
  predicateIds: string[]
}

export type PhraseRelation = 'modifier' | 'postmodifier' | 'relativeClause' | 'appositive' | 'coordinate' | 'label' | 'other'

export interface PhraseDependent {
  relation: PhraseRelation
  /** Raw dependency label, kept so a later phrase-structure source can be compared. */
  deprel: string
  element: Element
  connector: Element | null
}

/** A non-clausal unit: its head and the head's DIRECT dependents. Deeper attachment inside a
 * dependent is deliberately not decided here.
 *
 * Three distinct things, never conflated:
 *  - headWord   : the grammatical head -- ONE token (the parse root), e.g. "quantification";
 *  - headPhrase : the central nominal expression -- the head word with its own premodifiers
 *                 (determiner, adjectives, compounds, numerals, ...), e.g. "robust uncertainty
 *                 quantification". It NEVER contains the preposition of a prepositional phrase;
 *  - preposition: the preposition before the head ("Toward"), or null. */
export interface PhraseNode {
  category: 'nominal' | 'prepositional' | 'other'
  headPhrase: Element
  headWord: Element
  preposition: Element | null
  dependents: PhraseDependent[]
}

export type UncertaintyKind =
  | 'subjectStartsWithPreposition'
  | 'possiblePartialSelection'
  | 'sentenceSplitNotParsed'
  | 'skeletonTreeMismatch'
  | 'unclassifiableRoot'
  /** A subject attached to a token that does not head a clause (e.g. a main verb mis-tagged as an
   * adjectival modifier): the parse contradicts itself, so neither kind nor skeleton is trusted. */
  | 'inconsistentParse'

export interface Uncertainty {
  kind: UncertaintyKind
  /** Human-readable detail for debugging/evaluation (not shown verbatim to users). */
  detail: string
  tokenIds: number[]
}

export interface SyntaxUnit {
  index: number
  tokenIds: number[]
  start: number
  end: number
  kind: InputKind
  traits: InputTrait[]
  /** Root token of this unit's dependency tree. */
  rootTokenId: number
  clauses: ClauseNode[]
  /** The unit's top-level clause: the main clause of a sentence, or -- for subordinateClauseOnly /
   * nonFinitePhrase -- that clause itself. Null for phrase units. */
  topClauseId: string | null
  phrase: PhraseNode | null
  uncertainties: Uncertainty[]
  reliability: { level: 'normal' | 'low'; reasons: UncertaintyKind[] }
}

export interface CanonicalSyntax {
  schemaVersion: typeof CSR_SCHEMA_VERSION
  parser: { engines: Array<'stanza-dependency'>; authorityVersion: string }
  /** Parser outcome only. 'parsed' says nothing about grammatical correctness. */
  status: 'parsed' | 'empty'
  text: string
  tokens: SyntaxToken[]
  units: SyntaxUnit[]
  /** Phase 5: the unit the Basic Skeleton describes -- the first unit that is not only a figure /
   * table label ("Table 3." before the sentence it labels); 0 otherwise. */
  primaryUnitIndex: number
}

/** Phase 5: the unit the Basic Skeleton (and the legacy core set) describes. */
export function primaryUnitOf(csr: CanonicalSyntax | null | undefined): SyntaxUnit | undefined {
  if (!csr) return undefined
  return csr.units[csr.primaryUnitIndex] ?? csr.units[0]
}

export function topClauseOf(unit: SyntaxUnit): ClauseNode | null {
  return unit.clauses.find((c) => c.id === unit.topClauseId) ?? null
}

export function topPredicateOf(unit: SyntaxUnit): PredicateNode | null {
  return topClauseOf(unit)?.predicates[0] ?? null
}
