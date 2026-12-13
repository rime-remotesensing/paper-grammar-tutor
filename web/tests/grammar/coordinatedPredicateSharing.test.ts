import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StructureTreeView } from '../../src/features/grammar/components/StructureTreeView.tsx'
import { layoutSiblingsWithCoordinationGroups } from '../../src/features/grammar/domain/coordinationGroupPresentation.ts'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import { enrichReadingTargets } from '../../src/features/grammar/domain/readingTargetSyntax.ts'
import { projectPrimaryCore, validateGroundedSentenceCoreSet } from '../../src/features/grammar/domain/sentenceCoreSet.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import { structureNodeLabel } from '../../src/features/grammar/domain/structureNodePresentation.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'
import { buildDisplayedStructureTree } from '../../src/features/grammar/domain/syntaxDisplay.ts'
import { validateCoreSetGrounding } from '../../src/features/grammar/domain/syntaxGrounding.ts'
import type { SyntaxAuthorityMeta } from '../../src/features/grammar/domain/syntaxTrack.ts'
import { deriveTreeReadingTargets } from '../../src/features/grammar/domain/treeReadingTargets.ts'
import { buildCanonicalSyntax } from '../../src/features/grammar/domain/syntax/buildCanonicalSyntax.ts'
import { primaryUnitOf, topClauseOf } from '../../src/features/grammar/domain/syntax/canonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from '../../src/features/grammar/domain/syntax/legacyProjection.ts'
import { sharedDependentsOfChain } from '../../src/features/grammar/domain/syntax/sharedDependents.ts'
import { buildSyntaxView } from '../../src/features/grammar/domain/syntax/syntaxView.ts'

/**
 * Coordinated predicates and the dependents written after them (syntax/sharedDependents.ts). The
 * parse attaches a shared object to the FIRST predicate (Universal Dependencies); the Basic Skeleton
 * and the Structure Tree must still show it as belonging to every predicate it is read with, and keep
 * an object written before the next predicate as that predicate's own. Parses: the product Stanza
 * service (1.14.0, accurate-dep), recorded in tests/fixtures/coordinatedPredicateSharingParses.json;
 * the sentences were written for this test.
 */
type Tuple = [number, string, string | null, string | null, string | null, string | null, number, string, number, number]
interface FixtureCase { id: string; source: string; analysis: string; tokens: Tuple[] }
const FIXTURE: { cases: FixtureCase[] } = JSON.parse(readFileSync(new URL('../fixtures/coordinatedPredicateSharingParses.json', import.meta.url), 'utf8'))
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
  const targets = enrichReadingTargets(deriveTreeReadingTargets(shown.nodes, projection.text), tokens)
  return { text: projection.text, tokens, csr, coreSet, nodes: shown.nodes, shown, view, targets, projection }
}

const flat = (ns: readonly StructureTreeNode[]): StructureTreeNode[] => ns.flatMap((n) => [n, ...flat(n.children)])
const row = (n: StructureTreeNode) => (n.presentationSpan ?? n).text
const byRow = (ns: readonly StructureTreeNode[], text: string) => flat(ns).find((n) => row(n) === text)
const childRows = (n: StructureTreeNode | undefined) => (n?.children ?? []).map(row)
/** The level holding the predicates: the subject's children, or the top level without a subject. */
const predicateLevel = (ns: readonly StructureTreeNode[]) => ns.find((n) => n.role === 'subject')?.children ?? ns
const skeleton = (id: string) => {
  const { view } = analyse(id)
  const c = view.clause!
  return { verb: c.verb, object: c.object, complement: c.complement, pattern: c.patternText, coordinated: c.coordinated }
}

describe('shared objects and complements of coordinated predicates', () => {
  it('a gerund phrase: "Deriving and Combining" share their object; "(Step 1)" is an aside of the whole', () => {
    const { nodes, view, shown, targets } = analyse('c1')
    expect(view.kindLabel).toBe('動名詞句（定形動詞なし・主節なし）')
    expect(skeleton('c1')).toEqual({ verb: 'Deriving and Combining', object: 'Time Series of Conditional NF Probabilities', complement: null, pattern: '該当なし（定形動詞がないため）', coordinated: [] })
    // the object is no longer under "Deriving" alone: it stands after the two predicates
    expect(nodes.map(row)).toEqual(['Deriving', 'Combining', 'Time Series', '(Step 1)'])
    expect(nodes.map((n) => n.role)).toEqual(['predicate', 'coordinatedPredicate', 'object', 'supplement'])
    expect(byRow(nodes, 'Deriving')!.children).toEqual([])
    const object = byRow(nodes, 'Time Series')!
    expect(structureNodeLabel(object)).toBe('共通目的語（Deriving・Combining）')
    expect(object.sharedScope).toBe('all')
    expect(object.sharedBy!.map((s) => s.text)).toEqual(['Deriving', 'Combining'])
    expect(object.text).toBe('Time Series of Conditional NF Probabilities')
    expect(childRows(object)).toEqual(['of Conditional NF Probabilities'])
    expect(structureNodeLabel(object.children[0]!)).toBe('後置修飾（前置詞句）')
    expect(byRow(nodes, '(Step 1)')!.sharedBy).toBeUndefined()
    // the predicates are still one coordination box; the shared object is not a member of it
    const items = layoutSiblingsWithCoordinationGroups(nodes)
    expect(items[0]).toMatchObject({ kind: 'group', group: { boundaryConnectors: [null, 'and'] } })
    expect(items.slice(1).map((i) => i.kind)).toEqual(['node', 'node'])
    expect(shown.skeletonMismatches).toEqual([])
    // the reading guide is told which predicates the object belongs to
    const target = targets.find((t) => t.displayText === 'Time Series')!
    expect(target.syntax!.role).toBe('目的語（並列する述語「Deriving」「Combining」に共通）')
  })

  it('a shared object: one V row in the skeleton, the object beside both predicates in the Tree', () => {
    expect(skeleton('c2')).toEqual({ verb: 'collected and analyzed', object: 'the data', complement: null, pattern: 'SVO', coordinated: [] })
    const { nodes, csr, coreSet, text, tokens, projection } = analyse('c2')
    expect(predicateLevel(nodes).map(row)).toEqual(['collected', 'analyzed', 'the data'])
    expect(structureNodeLabel(byRow(nodes, 'the data')!)).toBe('共通目的語（collected・analyzed）')
    // CSR: each predicate carries the one shared element, recorded once as shared
    const clause = topClauseOf(primaryUnitOf(csr)!)!
    expect(clause.predicates.map((p) => p.object?.text)).toEqual(['the data', 'the data'])
    expect(clause.predicates.map((p) => (p.fivePattern.applicable ? p.fivePattern.pattern : null))).toEqual(['SVO', 'SVO'])
    expect(clause.sharedArguments.map((a) => [a.slot, a.element.text, a.predicateIds.length])).toEqual([['object', 'the data', 2]])
    expect(validateGroundedSentenceCoreSet(coreSet)).toEqual([])
    expect(validateCoreSetGrounding({ text, tokens, projection }, coreSet)).toEqual([])
  })

  it('a shared coordinated object and a three-predicate coordination', () => {
    expect(skeleton('c4')).toMatchObject({ verb: 'collected and analyzed', object: 'the data and images', pattern: 'SVO' })
    const four = analyse('c4').nodes
    expect(predicateLevel(four).map((n) => n.role)).toEqual(['predicate', 'coordinatedPredicate', 'object'])
    expect(childRows(predicateLevel(four)[2])).toEqual(['the data', 'images'])
    expect(skeleton('c6')).toMatchObject({ verb: 'collected, processed, and analyzed', object: 'the data', pattern: 'SVO', coordinated: [] })
    expect(structureNodeLabel(byRow(analyse('c6').nodes, 'the data')!)).toBe('共通目的語（collected・processed・analyzed）')
  })

  it('coordinated copulas share the complement: "is and remains stable"', () => {
    expect(skeleton('c5')).toEqual({ verb: 'is and remains', object: null, complement: 'stable', pattern: 'SVC', coordinated: [] })
    const { nodes, coreSet } = analyse('c5')
    expect(predicateLevel(nodes).map((n) => [row(n), n.role])).toEqual([['is', 'predicate'], ['remains', 'coordinatedPredicate'], ['stable', 'complement']])
    expect(byRow(nodes, 'remains')!.connector?.text).toBe('and')
    expect(structureNodeLabel(byRow(nodes, 'stable')!)).toBe('共通補語（is・remains）')
    expect(coreSet.predicateCores.map((p) => [p.verb?.text, p.complement?.text])).toEqual([['is', 'stable'], ['remains', 'stable']])
    expect(validateGroundedSentenceCoreSet(coreSet)).toEqual([])
  })

  it('only some predicates share: the shared row follows the last of them', () => {
    const s = skeleton('e2')
    expect(s.verb).toBe('collected')
    expect(s.object).toBe('samples')
    expect(s.coordinated.map((p) => [p.verb, p.object, p.shared])).toEqual([
      ['processed', null, []],
      ['analyzed', null, [{ slot: 'O', text: 'the data', sharedBy: 'processed・analyzed' }]],
    ])
    expect(s.pattern).toBe('SVO')
    const { nodes } = analyse('e2')
    expect(childRows(byRow(nodes, 'collected'))).toEqual(['samples'])
    expect(byRow(nodes, 'the data')!.sharedBy!.map((v) => v.text)).toEqual(['processed', 'analyzed'])
  })

  it('a shared object inside a subordinate clause and inside a participle phrase', () => {
    const clause = flat(analyse('e17').nodes).find((n) => n.clauseType === 'adverbial')!
    expect(clause.children.map(row)).toEqual(['collect', 'analyze', 'the data'])
    expect(structureNodeLabel(clause.children[2]!)).toBe('共通目的語（collect・analyze）')
    expect(skeleton('e16')).toMatchObject({ verb: 'Estimating and mapping', object: 'soil moisture', coordinated: [] })
  })
})

describe('individual objects and complements are not shared', () => {
  it.each([
    ['c3', 'collected', 'the samples', 'analyzed', 'the data'],
    ['c7', 'reduces', 'noise', 'improves', 'accuracy'],
    ['e4', 'collected', 'the samples', 'analyzed', 'them'],
  ])('%s: each predicate keeps its own object', (id, v1, o1, v2, o2) => {
    const { nodes, csr, view } = analyse(id)
    expect(topClauseOf(primaryUnitOf(csr)!)!.sharedArguments).toEqual([])
    expect(byRow(nodes, v1)!.children.map(row)).toContain(o1)
    expect(byRow(nodes, v2)!.children.map(row)).toContain(o2)
    expect(view.clause!.object).toBe(o1)
    expect(view.clause!.coordinated[0]!.object).toBe(o2)
    expect(flat(nodes).some((n) => n.sharedBy)).toBe(false)
  })

  it('a predicate without an object of its own written after the object does not take it ("collected the data and slept")', () => {
    expect(skeleton('c8')).toMatchObject({ verb: 'collected', object: 'the data', pattern: 'SVO / SV' })
    expect(childRows(byRow(analyse('c8').nodes, 'collected'))).toEqual(['the data'])
  })

  it('own complements stay with their predicates ("is simple and remains robust", "were reviewed and found consistent")', () => {
    expect(skeleton('e9')).toMatchObject({ verb: 'is', complement: 'simple', coordinated: [{ verb: 'remains', complement: 'robust', shared: [] }] })
    expect(childRows(byRow(analyse('e8').nodes, 'found'))).toEqual(['consistent'])
    expect(childRows(byRow(analyse('e8').nodes, 'were reviewed'))).toEqual([])
  })

  it('the parse attaches the object to the later predicate: nothing is shared without that evidence', () => {
    // "We collected and then analyzed the data" / "We set up and carried out the experiment": the
    // parse makes the object the last predicate's own; sharing is not inferred against it
    for (const id of ['e12', 'e14', 'e10']) {
      const { csr, nodes } = analyse(id)
      expect(topClauseOf(primaryUnitOf(csr)!)!.sharedArguments, id).toEqual([])
      expect(flat(nodes).some((n) => n.sharedBy), id).toBe(false)
    }
  })

  it('a coordinated predicate with its own subject is a clause of its own: nothing is shared', () => {
    expect(sharedDependentsOfChain([2, 5], analyse('e13').tokens)).toEqual([])
  })

  it('a single auxiliary coordination stays one verb group ("can and will improve")', () => {
    expect(skeleton('e1')).toMatchObject({ verb: 'can and will improve', object: 'the model', coordinated: [] })
  })
})

describe('modifiers written after coordinated predicates', () => {
  it.each([
    ['e3', 'in 2020', ['collected', 'analyzed']],
    ['e5', 'by the team', ['were collected', 'analyzed']],
    ['e7', 'on two datasets', ['trained', 'evaluated']],
    ['e16', 'from satellite data', ['Estimating', 'mapping']],
  ])('%s: "%s" is shown beside the predicates as possibly modifying all of them, never asserted', (id, text, verbs) => {
    const { nodes, targets } = analyse(id)
    const n = byRow(nodes, text)!
    expect(n.role).toBe('modifier')
    expect(n.sharedScope).toBe('possible')
    expect(n.sharedBy!.map((v) => v.text)).toEqual(verbs)
    expect(structureNodeLabel(n)).toBe(`修飾（${verbs.join('・')} 全体、または ${verbs.at(-1)} に係る）`)
    for (const v of verbs) expect(childRows(byRow(nodes, v))).not.toContain(text)
    const target = targets.find((t) => t.displayText === text)!
    expect(target.syntax!.attachesTo).toBe(verbs.join(' / '))
    expect(target.syntax!.role).toContain('どちらかは文脈で判断')
  })

  it('a modifier the parse attaches to one predicate stays under it', () => {
    const { nodes } = analyse('e6')
    expect(childRows(byRow(nodes, 'were collected'))).toEqual(['in 2019'])
    expect(childRows(byRow(nodes, 'analyzed'))).toEqual(['in 2020'])
    expect(childRows(byRow(analyse('e11').nodes, 'dried'))).toEqual(['at 60 degrees'])
    expect(childRows(byRow(analyse('e3').nodes, 'collected'))).toEqual(['carefully'])
  })
})

describe('every probe sentence', () => {
  it.each(FIXTURE.cases.map((c) => c.id))('%s: grounded, consistent with the skeleton, every content word shown once', (id) => {
    const { shown, tokens, coreSet } = analyse(id)
    expect(shown.rejected).toEqual([])
    expect(shown.skeletonMismatches).toEqual([])
    expect(validateGroundedSentenceCoreSet(coreSet)).toEqual([])
    const rows: Array<{ path: string; ranges: Array<[number, number]> }> = []
    const visit = (n: StructureTreeNode, path: string) => {
      const ranges: Array<[number, number]> = []
      const s = n.clauseType && n.children.length > 0 ? n.marker : (n.presentationSpan ?? n)
      if (s && s.end > s.start) ranges.push([s.start, s.end])
      for (const b of [n.connector, n.correlativeLead]) if (b) ranges.push([b.start, b.end])
      rows.push({ path, ranges })
      n.children.forEach((c, i) => visit(c, `${path}.${i}`))
    }
    shown.nodes.forEach((n, i) => visit(n, String(i)))
    for (const t of tokens.filter((x) => x.upos !== 'PUNCT')) {
      const showing = rows.filter((r) => r.ranges.some(([s, e]) => s <= t.start && t.end <= e)).map((r) => r.path)
      expect(showing.length, `"${t.text}" shown`).toBeGreaterThan(0)
      for (const a of showing) for (const b of showing) if (a !== b) expect(a.startsWith(`${b}.`) || b.startsWith(`${a}.`), `"${t.text}" shown twice`).toBe(true)
    }
  })
})

describe('the rendered Structure Tree', () => {
  const render = (nodes: StructureTreeNode[]) => renderToStaticMarkup(React.createElement(StructureTreeView, { nodes, onPreview: () => {}, onTogglePin: () => {} }))

  it('the predicates are one coordination box; the shared object follows it, labelled with its verbs, and keeps its toggle (collapsed, it reads as one row)', () => {
    const html = render(analyse('c1').nodes)
    const box = html.slice(html.indexOf('class="coordination-group"'), html.indexOf('</div>', html.indexOf('class="coordination-group"')))
    expect(box).toContain('Deriving')
    expect(box).toContain('Combining')
    expect(box).not.toContain('Time Series')
    expect(html).toContain('共通目的語（Deriving・Combining）')
    expect(html).toContain('title="共有する述語: Deriving / Combining"')
    expect(html).toContain('aria-label="共通目的語（Deriving・Combining）を展開"')
    expect(html).toContain('Time Series of Conditional NF Probabilities')
    expect(html).toMatch(/>\(Step 1\)<\/span><span class="structure-tree-role">補足・同格</)
  })

  it('a modifier after the predicates names the verbs it may modify, not the subject', () => {
    const html = render(analyse('e7').nodes)
    expect(html).toContain('title="修飾先の候補: trained / evaluated（全体、または最後の述語）"')
    expect(html).not.toContain('修飾先: We')
  })
})

describe('a further predicate after the sharing ones', () => {
  it('"identified and removed outliers and then interpolated ...": the shared object stays inside the predicates\' box, every connector shown', () => {
    const { nodes, view } = analyse('x06')
    expect(view.clause!.verb).toBe('identified')
    expect(view.clause!.coordinated.map((p) => [p.verb, p.object, p.shared.map((x) => `${x.slot}:${x.text}:${x.sharedBy}`)])).toEqual([
      ['removed', null, ['O:outliers:identified・removed']],
      ['interpolated', 'the missing values', []],
    ])
    const items = layoutSiblingsWithCoordinationGroups(predicateLevel(nodes))
    expect(items).toHaveLength(1)
    const group = items[0]!.kind === 'group' ? items[0]!.group : null
    expect(group!.members.map(row)).toEqual(['identified', 'removed', 'outliers', 'interpolated'])
    expect(group!.boundaryConnectors).toEqual([null, 'and', null, 'and'])
    expect(structureNodeLabel(group!.members[2]!)).toBe('共通目的語（identified・removed）')
    expect(childRows(byRow(nodes, 'interpolated'))).toEqual(['then', 'the missing values'])
  })

  it('a shared element after the last predicate stays outside the box', () => {
    const items = layoutSiblingsWithCoordinationGroups(predicateLevel(analyse('c2').nodes))
    expect(items.map((i) => i.kind)).toEqual(['group', 'node'])
  })
})
