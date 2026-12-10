import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'
import { buildDisplayedStructureTree } from '../../src/features/grammar/domain/syntaxDisplay.ts'
import { validateGroundedSentenceCoreSet } from '../../src/features/grammar/domain/sentenceCoreSet.ts'
import type { SyntaxAuthorityMeta } from '../../src/features/grammar/domain/syntaxTrack.ts'
import { buildCanonicalSyntax } from '../../src/features/grammar/domain/syntax/buildCanonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from '../../src/features/grammar/domain/syntax/legacyProjection.ts'
import { primaryUnitOf } from '../../src/features/grammar/domain/syntax/canonicalSyntax.ts'
import { validateCoreSetGrounding } from '../../src/features/grammar/domain/syntaxGrounding.ts'
import { classifyVocabularyItem, sourceTokensOf } from '../../src/features/grammar/domain/vocabularyGrammar.ts'

/**
 * Phase 5 — the Structure Tree built from the CSR (syntax/clauseTree.ts) over every recorded parse of
 * the development inputs, for the product model (A) and the candidate (Bt): every content word is
 * shown once, the Tree is grounded, matches the Basic Skeleton, keeps siblings in source order; plus
 * the constructions Phase 4 found lost or mis-shown.
 */
type Tuple = [number, string, string | null, string | null, string | null, string | null, number, string, number, number]
interface FixtureCase { id: string; source: string; analysis: string; A: Tuple[]; Bt: Tuple[] }
const FIXTURE: { cases: FixtureCase[] } = JSON.parse(readFileSync(new URL('../fixtures/phase5DevParses.json', import.meta.url), 'utf8'))
const toTokens = (rows: Tuple[]): StanzaToken[] => rows.map(([id, text, lemma, upos, xpos, feats, head, deprel, start, end]) => ({ id, text, lemma, upos, xpos, feats, head, deprel, start, end }))

const OK: SyntaxAuthorityMeta = { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }

function analyse(c: FixtureCase, parser: 'A' | 'Bt') {
  const projection = projectSentenceForGrammarAnalysis(c.source)
  const tokens = toTokens(c[parser])
  const csr = buildCanonicalSyntax(projection.text, tokens, { projection })
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  const valid = coreSet.predicateCores.length > 0 && validateGroundedSentenceCoreSet(coreSet).length === 0 && validateCoreSetGrounding({ text: projection.text, tokens, projection }, coreSet).length === 0
  const status: SyntaxAuthorityMeta = coreSet.predicateCores.length === 0 ? { ...OK, status: 'no-main-predicate' } : valid ? OK : { ...OK, status: 'validation-failed' }
  const shown = buildDisplayedStructureTree(projection.text, status, tokens, projection, csr, coreSet)
  return { projection, tokens, csr, coreSet, status: status.status, shown }
}

const byId = (id: string) => FIXTURE.cases.find((c) => c.id === id)!

/** What a node shows on its own row: a clause header shows its marker; otherwise its presentation. */
function shownRanges(node: StructureTreeNode): Array<[number, number]> {
  const out: Array<[number, number]> = []
  if (node.clauseType && node.children.length > 0) { if (node.marker) out.push([node.marker.start, node.marker.end]) }
  else { const p = node.presentationSpan ?? node; if (p.end > p.start) out.push([p.start, p.end]) }
  if (node.connector) out.push([node.connector.start, node.connector.end])
  if (node.correlativeLead) out.push([node.correlativeLead.start, node.correlativeLead.end])
  return out
}

function flatten(nodes: readonly StructureTreeNode[], path = ''): Array<{ node: StructureTreeNode; path: string }> {
  return nodes.flatMap((node, i) => {
    const p = path ? `${path}.${i}` : String(i)
    return [{ node, path: p }, ...flatten(node.children, p)]
  })
}

const find = (nodes: readonly StructureTreeNode[], pred: (n: StructureTreeNode) => boolean) => flatten(nodes).map((x) => x.node).find(pred)

describe('Phase 5 Structure Tree over every recorded development parse', () => {
  for (const parser of ['A', 'Bt'] as const) {
    it(`${parser}: every content word is shown exactly once, grounded, in order, consistent with the skeleton`, () => {
      const problems: string[] = []
      for (const c of FIXTURE.cases) {
        const { projection, tokens, status, shown } = analyse(c, parser)
        expect(projection.text).toBe(c.analysis)
        if (status === 'validation-failed') continue
        if (shown.rejected.length > 0) problems.push(`${c.id}: grounding ${JSON.stringify(shown.rejected)}`)
        if (shown.skeletonMismatches.length > 0) problems.push(`${c.id}: skeleton ${JSON.stringify(shown.skeletonMismatches)}`)
        if (shown.nodes.length === 0) continue
        const flat = flatten(shown.nodes)
        for (const t of tokens.filter((x) => x.upos !== 'PUNCT')) {
          const showing = flat.filter(({ node }) => shownRanges(node).some(([s, e]) => s <= t.start && t.end <= e))
          if (showing.length === 0) problems.push(`${c.id}: "${t.text}" not shown`)
          for (let i = 0; i < showing.length; i++) for (let j = i + 1; j < showing.length; j++) {
            const a = showing[i]!.path, b = showing[j]!.path
            if (!b.startsWith(`${a}.`) && !a.startsWith(`${b}.`)) problems.push(`${c.id}: "${t.text}" shown by ${a} and ${b}`)
          }
        }
        for (const { node } of flat) {
          const kids = node.children
          for (let i = 1; i < kids.length; i++) if (kids[i]!.start < kids[i - 1]!.start) problems.push(`${c.id}: children out of order under "${node.text}"`)
        }
      }
      expect(problems).toEqual([])
    })
  }
})

describe('Phase 5 conversion fixes (Phase 4 findings)', () => {
  it('d34: a nested coordination of predicates (third conjunct attached to the second) is collected in source order and shown', () => {
    const { status, coreSet, shown } = analyse(byId('d34-long-80'), 'Bt')
    expect(status).toBe('ok')
    expect(coreSet.predicateCores.map((p) => p.verb?.text)).toEqual(['produces', 'compares', 'quantifies', 'publishes'])
    const preds = flatten(shown.nodes).map((x) => x.node).filter((n) => n.role === 'predicate' || n.role === 'coordinatedPredicate')
    expect(preds.map((n) => n.text)).toEqual(expect.arrayContaining(['produces', 'compares', 'quantifies', 'publishes']))
  })

  it('bh22: semicolon-separated clauses of a colon list are list items, and an item never swallows the next one', () => {
    const { shown } = analyse(byId('bh22-semicolon-enumeration'), 'Bt')
    const list = find(shown.nodes, (n) => n.role === 'enumeration')!
    expect(list.children.map((m) => m.text)).toEqual(['funding was adequate', 'staffing was insufficient', 'oversight required revision'])
    expect(list.children[2]!.connector?.text).toBe('and')
    expect(find(list.children[0]!.children, (n) => n.role === 'complement')!.text).toBe('adequate')
  })

  it('p2a-eq-colon-final: the formula after "as follows:" is shown (it was dropped)', () => {
    const { shown } = analyse(byId('p2a-eq-colon-final'), 'Bt')
    const follows = find(shown.nodes, (n) => n.clauseType === 'adverbial')!
    expect(follows.marker?.text).toBe('as')
    expect(find(follows.children, (n) => n.role === 'supplement')).toBeTruthy()
  })

  it('p2a-eq-unicode: a tight appositive symbol belongs to the subject ("reflectance ρ_NIR")', () => {
    const { coreSet } = analyse(byId('p2a-eq-unicode'), 'Bt')
    expect(coreSet.subject?.text).toBe('The near-infrared reflectance ρ_NIR')
  })

  it('k1: the to-infinitive clause keeps its object and modifier (A and Bt)', () => {
    for (const parser of ['A', 'Bt'] as const) {
      const { shown } = analyse(byId('k1'), parser)
      const clause = find(shown.nodes, (n) => n.marker?.text === 'to')!
      expect(clause.clauseLabel).toBe('to不定詞句（副詞的）')
      const texts = flatten(clause.children).map((x) => x.node.text)
      expect(texts).toEqual(expect.arrayContaining(['prevent', 'overfitting', 'during model training']))
    }
  })

  it('a clause marker is never shown as a clause by itself: the clause node carries a label and its content', () => {
    for (const parser of ['A', 'Bt'] as const) {
      for (const c of FIXTURE.cases) {
        const { shown } = analyse(c, parser)
        for (const { node } of flatten(shown.nodes)) {
          if (node.role !== 'clause') continue
          expect(node.clauseLabel, `${c.id}: ${node.text}`).toBeTruthy()
          expect(node.children.length, `${c.id}: ${node.text}`).toBeGreaterThan(0)
          if (node.marker) expect(node.text.length).toBeGreaterThan(node.marker.text.length)
        }
      }
    }
  })

  it('k3: the main clause and the subordinate clause are labelled; the subordinate predicate is the predicate of its clause', () => {
    const c = byId('k3')
    const { projection, tokens, shown, csr } = analyse(c, 'A')
    expect(shown.nodes.map((n) => n.clauseLabel)).toEqual(['副詞節（従属節）', '主節'])
    const at = c.source.indexOf('increases')
    const g = classifyVocabularyItem({ start: at, end: at + 'increases'.length }, sourceTokensOf(tokens, projection), tokens)
    expect(g.role).toBe('述語')
    expect(g.clauseRole).toBe('副詞節（従属節）の述語。節全体で「approaches」を修飾')
    expect(primaryUnitOf(csr)?.kind).toBe('clause')
  })

  it('a leading figure label is a label, not the head: "Figure 5. The model was trained ..." is one clause', () => {
    const { status, coreSet, shown, csr } = analyse(byId('caption-clause'), 'Bt')
    expect(status).toBe('ok')
    expect(csr.units).toHaveLength(1)
    expect(coreSet.subject?.text).toBe('The model')
    expect(shown.nodes[0]!.role).toBe('label')
    for (const id of ['caption-np-derived', 'n46']) {
      const r = analyse(byId(id), 'Bt')
      expect(primaryUnitOf(r.csr)?.phrase?.headWord.text, id).not.toMatch(/^Fig/)
    }
  })

  it('a narrative citation that is part of the sentence ("reported by Smith et al. (2019)") is shown', () => {
    const { shown } = analyse(byId('n57'), 'A')
    expect(find(shown.nodes, (n) => /^by Smith et al/.test(n.text))).toBeTruthy()
  })

  it('a phrasal verb keeps its particle in the verb ("carried out")', () => {
    const { coreSet } = analyse(byId('p3-phrasal-carry-out'), 'A')
    expect(coreSet.predicateCores[0]!.verb?.text).toBe('carried out')
  })
})

describe('buildDisplayedStructureTree: no Tree without a usable parse', () => {
  it('shows no Tree for service-unavailable / validation-failed, nor for an undetermined primary unit', () => {
    const c = byId('h10-three-predicates')
    const { projection, tokens, csr, coreSet } = analyse(c, 'A')
    for (const status of ['service-unavailable', 'validation-failed'] as const) {
      const shown = buildDisplayedStructureTree(projection.text, { ...OK, status }, tokens, projection, csr, coreSet)
      expect(shown.nodes).toEqual([])
    }
    expect(buildDisplayedStructureTree(projection.text, OK, null, projection, csr, coreSet).nodes).toEqual([])
    const undetermined = analyse(byId('d23-whereas'), 'A')
    expect(primaryUnitOf(undetermined.csr)?.kind).toBe('undetermined')
    expect(undetermined.shown.nodes).toEqual([])
  })
})
