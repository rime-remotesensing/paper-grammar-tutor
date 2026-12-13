import type { Span } from '../schemas/grammarAnalysis.schema.ts'
import type { ClauseFunction } from './syntax/clauseForm.ts'

/**
 * Structure Tree node model (display data, built from the CSR's dependency analysis by
 * syntax/clauseTree.ts for clause-like units and syntax/phraseStructureTree.ts for phrases).
 *
 * Phase 5: the former Hybrid / core-only Tree builders of this file (driven by the removed LLM
 * PredicateStructure analysis) were deleted with their helper modules; only the node model remains.
 */
export type StructureDisplayRole =
  | 'subject'
  | 'predicate'
  | 'coordinatedPredicate'
  | 'indirectObject'
  | 'object'
  | 'complement'
  /** A modifier of a verb or clause (前置詞句・副詞) or a nominal modifier shown on its own row. */
  | 'modifier'
  /** Material before the clause's subject that modifies the clause ("In this study, ..."). */
  | 'openingModifier'
  /** A set-off aside of a noun: an appositive ("X, a measure of Y,"), a comma-delimited supplement. */
  | 'supplement'
  /** acl:relcl — a relative clause of a noun. */
  | 'relativeClause'
  /** acl — a (usually non-finite) clause modifying a noun ("collected by volunteers"). */
  | 'postmodifier'
  /** A clause-level node: subordinate / complement / non-finite / paratactic / coordinated clause, or
   * the main clause when other clauses stand beside it (see `clauseType`). */
  | 'clause'
  /** A colon-introduced list (container) and its items. */
  | 'enumeration'
  | 'enumerationMember'
  /** expl — a formal subject ("there" / "it") that fills the subject position. */
  | 'expletive'
  /** A member of a coordination that fills one slot ("rainfall, temperature, and humidity"). */
  | 'coordinationMember'
  /** Head and preposition of a non-clausal unit (title / heading / noun or prepositional phrase). */
  | 'phraseHead'
  | 'phrasePreposition'
  /** Phase 5: a figure / table / section label ("Fig. 3.", "Table 2"). */
  | 'label'
  /** Material the parse relates to the sentence in a way the Tree does not name. */
  | 'other'

export interface StructureTreeNode {
  text: string
  role: StructureDisplayRole
  /** Source-grounded span in the analysis text (token-aligned). */
  start: number
  end: number
  children: StructureTreeNode[]
  /** The part of the span shown on the node's own row when children show the rest (e.g. "The
   * samples" of "The samples that were collected"). An EMPTY presentation marks a pure container
   * (a coordination whose members are its children). The node's text/start/end stay its authority. */
  presentationSpan?: Span
  /** The coordinating conjunction before this node when it is a coordinated member / predicate /
   * clause. Shown once, by the sibling-level coordination group of StructureTreeView. */
  connector?: Span
  /** The subordinator / complementizer / infinitival "to" introducing a clause-level node. */
  marker?: Span
  /** Phase 5: set on a clause-level node — what the clause does (adverbial, relative, object ...). */
  clauseType?: ClauseFunction
  /** Phase 5: Japanese label of a clause-level node, e.g. 「副詞節（従属節）」「to不定詞句（副詞的）」. */
  clauseLabel?: string
  /** For a relative clause: the source span of the noun phrase it modifies. Absent when not grounded. */
  antecedentSpan?: Span
  /** For a coordinated predicate without its own auxiliary: the first predicate's auxiliary span it
   * shares ("were" of "were collected and converted"); reference metadata, never part of `text`. */
  sharedAuxiliarySpan?: Span
  /** For an element written after coordinated predicates and shown beside them rather than under one
   * of them (syntax/sharedDependents.ts): the verbs it is read with. With `sharedScope` 'all' it
   * belongs to every one of them (共通目的語 / 共通補語); with 'possible' it modifies all of them or only
   * the nearest one (the word order does not decide). */
  sharedBy?: Span[]
  sharedScope?: 'all' | 'possible'
  /** Phase 5: the first part of a correlative coordination ("not only" of "not only A but also B"),
   * set on the first member; the later member's `connector` holds the second part ("but also"). */
  correlativeLead?: Span
  /** Phase 5: the row label when it is more specific than the role's (「後置修飾（前置詞句）」
   * 「目的語（形式目的語）」). */
  roleLabel?: string
  /** Phase 5: whether the row starts collapsed. Set by the Tree builder on a phrase whose children
   * only show its inner structure (prepositional phrases inside it, no clause): collapsed, it reads
   * as one row like the phrase it is; expanded, it shows what modifies what. */
  collapsedByDefault?: boolean
}
