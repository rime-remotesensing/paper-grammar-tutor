import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { projectPrimaryCore } from '../../src/features/grammar/domain/sentenceCoreSet.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'
import { buildDisplayedStructureTree } from '../../src/features/grammar/domain/syntaxDisplay.ts'
import type { SyntaxAuthorityMeta } from '../../src/features/grammar/domain/syntaxTrack.ts'
import { buildCanonicalSyntax } from '../../src/features/grammar/domain/syntax/buildCanonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from '../../src/features/grammar/domain/syntax/legacyProjection.ts'
import { buildSyntaxView } from '../../src/features/grammar/domain/syntax/syntaxView.ts'
import { layoutSiblingsWithCoordinationGroups } from '../../src/features/grammar/domain/coordinationGroupPresentation.ts'
import { structureNodeLabel } from '../../src/features/grammar/domain/structureNodePresentation.ts'
import { classifyVocabularyItem, sourceTokensOf } from '../../src/features/grammar/domain/vocabularyGrammar.ts'

/**
 * Phase 5 final check — the inner structure of phrases is kept from the parse to the Structure Tree:
 * a relative clause inside an appositive list or inside a prepositional phrase, coordination and
 * prepositional phrases inside a noun phrase, a participle clause inside a subject, a gerund after a
 * preposition, a formal object with its real (infinitive) object, and a correlative coordination of
 * predicates (also in the Basic Skeleton). Parses: Stanza 1.14.0 accurate-dep, recorded from the
 * product service (tests/fixtures/phase5InnerStructureParses.json): the six sentences reported in the
 * browser check (c1-c6) and sentences of similar structure (g1-g12), including negative controls.
 */
type Tuple = [number, string, string | null, string | null, string | null, string | null, number, string, number, number]
interface FixtureCase { id: string; source: string; analysis: string; tokens: Tuple[] }
const FIXTURE: { cases: FixtureCase[] } = JSON.parse(readFileSync(new URL('../fixtures/phase5InnerStructureParses.json', import.meta.url), 'utf8'))
const OK: SyntaxAuthorityMeta = { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }

function analyse(id: string) {
  const c = FIXTURE.cases.find((x) => x.id === id)!
  const projection = projectSentenceForGrammarAnalysis(c.source)
  expect(projection.text).toBe(c.analysis)
  const tokens: StanzaToken[] = c.tokens.map(([tid, text, lemma, upos, xpos, feats, head, deprel, start, end]) => ({ id: tid, text, lemma, upos, xpos, feats, head, deprel, start, end }))
  const csr = buildCanonicalSyntax(projection.text, tokens, { projection })
  const coreSet = projectCanonicalSyntaxToCoreSet(csr)
  const shown = buildDisplayedStructureTree(projection.text, OK, tokens, projection, csr, coreSet)
  const view = buildSyntaxView({ syntaxAuthority: OK, syntax: csr, core: projectPrimaryCore(coreSet), coreSet, coreUncertain: false, projection, sourceText: c.source })
  const vocab = (word: string) => {
    const at = c.source.indexOf(word)
    return classifyVocabularyItem({ start: at, end: at + word.length }, sourceTokensOf(tokens, projection), tokens)
  }
  return { text: projection.text, tokens, nodes: shown.nodes, shown, view, vocab }
}

const flat = (ns: readonly StructureTreeNode[]): StructureTreeNode[] => ns.flatMap((n) => [n, ...flat(n.children)])
const row = (n: StructureTreeNode) => (n.presentationSpan ?? n).text
const byRow = (ns: readonly StructureTreeNode[], text: string) => flat(ns).find((n) => row(n) === text)
const childRows = (n: StructureTreeNode | undefined) => (n?.children ?? []).map(row)

/** Every content word is shown on exactly one row (or its ancestors / descendants), nothing twice. */
function expectSingleCoverage(nodes: readonly StructureTreeNode[], tokens: readonly StanzaToken[]) {
  const rows: Array<{ path: string; ranges: Array<[number, number]> }> = []
  const visit = (n: StructureTreeNode, path: string) => {
    const ranges: Array<[number, number]> = []
    const s = n.clauseType && n.children.length > 0 ? n.marker : (n.presentationSpan ?? n)
    if (s && s.end > s.start) ranges.push([s.start, s.end])
    for (const b of [n.connector, n.correlativeLead]) if (b) ranges.push([b.start, b.end])
    rows.push({ path, ranges })
    n.children.forEach((c, i) => visit(c, `${path}.${i}`))
  }
  nodes.forEach((n, i) => visit(n, String(i)))
  for (const t of tokens.filter((x) => x.upos !== 'PUNCT')) {
    const showing = rows.filter((r) => r.ranges.some(([s, e]) => s <= t.start && t.end <= e)).map((r) => r.path)
    expect(showing.length, `"${t.text}" shown`).toBeGreaterThan(0)
    for (const a of showing) for (const b of showing) if (a !== b) expect(a.startsWith(`${b}.`) || b.startsWith(`${a}.`), `"${t.text}" shown twice`).toBe(true)
  }
}

describe('Phase 5: inner structure of phrases in the Structure Tree', () => {
  it('every case: grounded, matches the skeleton, every content word once', () => {
    for (const { id } of FIXTURE.cases) {
      const { nodes, tokens, shown } = analyse(id)
      expect(shown.rejected, id).toEqual([])
      expect(shown.skeletonMismatches, id).toEqual([])
      expectSingleCoverage(nodes, tokens)
    }
  })

  it('Case 1: a colon list attached inside the object keeps its coordination, relative clause and abbreviations', () => {
    const { nodes } = analyse('c1')
    const object = flat(nodes).find((n) => n.role === 'object')!
    expect(row(object)).toBe('2 methods')
    const list = object.children.find((n) => n.role === 'enumeration')!
    expect(list.children.map(row)).toEqual(['spectral angle matching (SAM)', 'a temporal variant'])
    expect(list.children[1]!.connector?.text).toBe('and')
    const relative = list.children[1]!.children.find((n) => n.role === 'relativeClause')!
    expect(relative.text).toBe('that explicitly models seasonal changes')
    expect(relative.antecedentSpan?.text).toBe('a temporal variant')
    expect(childRows(list.children[1])).toContain('(TSAM)')
    // "correction or adjustment" stays a coordination inside the prepositional phrase
    const pp = object.children.find((n) => n.text.startsWith('for '))!
    expect(pp.children.filter((n) => n.role === 'coordinationMember').map(row)).toEqual(['automatic correction', 'adjustment'])
    expect(pp.children.find((n) => row(n) === 'adjustment')?.connector?.text).toBe('or')
    expect(childRows(pp)).toContain('of an existing land cover map')
  })

  it('Case 2: noun-phrase-internal prepositional phrases and coordination, collapsed until opened', () => {
    const { nodes } = analyse('c2')
    const object = flat(nodes).find((n) => n.role === 'object')!
    expect(object.text).toBe('the accuracy of SAM and TSAM')
    expect(row(object)).toBe('the accuracy')
    expect(object.collapsedByDefault).toBe(true)
    const of = object.children[0]!
    expect(of.children.map(row)).toEqual(['SAM', 'TSAM'])
    const modifier = flat(nodes).find((n) => n.role === 'modifier' && n.text.startsWith('in '))!
    expect(row(modifier)).toBe('in 3 field campaigns')
    expect(childRows(modifier)).toEqual(['with increasingly diverse land cover types'])
    expect(structureNodeLabel(modifier.children[0]!)).toBe('後置修飾（前置詞句）')
  })

  it('Case 3 (control): the three list items and the relative clause of the third stay as they were', () => {
    const { nodes } = analyse('c3')
    const list = flat(nodes).find((n) => n.role === 'enumeration')!
    expect(list.children.map((n) => n.text)).toEqual([
      'uniform and temporally stable (UTS) cover after an initial land conversion (Initial Change)',
      'seasonal variation (Seasonal)',
      'repeated disturbance events that lead to gradual canopy loss of the original forest (Loss)',
    ])
    expect(list.children[2]!.children.find((n) => n.role === 'relativeClause')?.antecedentSpan?.text).toBe('repeated disturbance events')
  })

  it('Case 4: the participle clause inside the subject of the noun clause is shown under the noun it modifies', () => {
    const { nodes } = analyse('c4')
    const subject = flat(nodes).find((n) => n.role === 'subject' && n.text.startsWith('the integration'))!
    expect(row(subject)).toBe('the integration')
    const of = subject.children.find((n) => row(n) === 'of observations')!
    const participle = of.children[0]!
    expect(participle.text).toBe('obtained from multiple satellite sensors')
    expect(participle.clauseLabel).toBe('過去分詞句（名詞を修飾）')
  })

  it('Case 5: relative clause inside the object, gerund after "of", formal object with its real object', () => {
    const { nodes, vocab } = analyse('c5')
    const of = byRow(nodes, 'of cloud-free observations')!
    expect(of.collapsedByDefault).toBe(false)
    const relative = of.children.find((n) => n.role === 'relativeClause')!
    expect(relative.text).toBe('that can be acquired during the fire season')
    expect(relative.antecedentSpan?.text).toBe('cloud-free observations')
    const gerund = flat(nodes).find((n) => n.marker?.text === 'of')!
    expect(gerund.clauseLabel).toBe('動名詞句（前置詞の目的語）')
    expect(vocab('detecting')).toMatchObject({ label: '動名詞', usage: '前置詞の目的語' })
    expect(structureNodeLabel(flat(nodes).find((n) => n.role === 'object' && n.text === 'it')!)).toBe('目的語（形式目的語）')
    expect(flat(nodes).find((n) => n.marker?.text === 'to')?.clauseLabel).toBe('to不定詞句（真の目的語）')
  })

  it('Case 6: "not only ... but also" is one correlative connector, and the skeleton shows both predicates', () => {
    const { nodes, view, vocab } = analyse('c6')
    const subject = flat(nodes).find((n) => n.role === 'subject')!
    const items = layoutSiblingsWithCoordinationGroups(subject.children)
    const group = items.find((i) => i.kind === 'group')
    expect(group?.kind === 'group' && group.group.boundaryConnectors).toEqual(['not only', 'but also'])
    expect(flat(nodes).some((n) => n.role === 'modifier' && ['not', 'only', 'also'].includes(n.text))).toBe(false)
    expect(view.clause?.correlativeLead).toBe('not only')
    expect(view.clause?.coordinated).toEqual([{ connector: 'but also', verb: 'reduces', indirectObject: null, object: 'the uncertainty associated with burned area estimation', complement: null, shared: [] }])
    expect(vocab('only').role).toBe('相関語句「not only … but also」の一部')
  })

  it('similar structures generalise (other words, same constructions)', () => {
    const g1 = analyse('g1').nodes
    expect(flat(g1).find((n) => n.role === 'relativeClause')?.antecedentSpan?.text).toBe('a convolutional network')
    const g3 = analyse('g3').nodes
    expect(byRow(g3, 'of false alarms')?.children.map((n) => n.role)).toEqual(['relativeClause'])
    expect(analyse('g5').vocab('reducing')).toMatchObject({ label: '動名詞', usage: '前置詞の目的語' })
    // the parse labels this "it" expl: still the formal object of an SVOC predicate
    const g6 = analyse('g6')
    expect(g6.view.clause?.patternText).toBe('SVOC')
    expect(structureNodeLabel(flat(g6.nodes).find((n) => n.text === 'it')!)).toBe('目的語（形式目的語）')
    const g12 = analyse('g12')
    expect(g12.view.clause?.correlativeLead).toBe('either')
    expect(g12.view.clause?.patternText).toBe('SV / SVO')
  })

  it('negative controls: no formal object with an object gap, a subject keeps its plain phrase, "while" + -ing stays a participle clause', () => {
    const g7 = flat(analyse('g7').nodes)
    expect(g7.some((n) => n.roleLabel?.includes('形式目的語'))).toBe(false)
    expect(g7.find((n) => n.marker?.text === 'to')?.clauseLabel).toBe('to不定詞句（形容詞を補う）')
    const g10 = flat(analyse('g10').nodes).find((n) => n.role === 'subject')!
    expect(row(g10)).toBe('The performance of the proposed model')
    expect(flat(analyse('g11').nodes).find((n) => n.marker?.text === 'While')?.clauseLabel).toBe('現在分詞句（副詞的）')
  })

  it('the skeleton lists shared-subject predicates only; a coordinated clause with its own subject is not one', () => {
    const DEV: { cases: Array<{ id: string; source: string; Bt: Tuple[] }> } = JSON.parse(readFileSync(new URL('../fixtures/phase5DevParses.json', import.meta.url), 'utf8'))
    const viewOf = (id: string) => {
      const c = DEV.cases.find((x) => x.id === id)!
      const projection = projectSentenceForGrammarAnalysis(c.source)
      const tokens: StanzaToken[] = c.Bt.map(([tid, text, lemma, upos, xpos, feats, head, deprel, start, end]) => ({ id: tid, text, lemma, upos, xpos, feats, head, deprel, start, end }))
      const csr = buildCanonicalSyntax(projection.text, tokens, { projection })
      const coreSet = projectCanonicalSyntaxToCoreSet(csr)
      return buildSyntaxView({ syntaxAuthority: OK, syntax: csr, core: projectPrimaryCore(coreSet), coreSet, coreUncertain: false, projection, sourceText: c.source }).clause!
    }
    const shared = viewOf('d16-svc-passive-coordination')
    expect(shared.coordinated.map((p) => [p.connector, p.verb])).toEqual([['and', 'is controlled']])
    expect(shared.patternText).toBe('SVC / SV')
    const ownSubject = viewOf('d43-coordinated-clauses')
    expect(ownSubject.coordinated).toEqual([])
    expect(ownSubject.patternText).toBe('SV')
  })
})
