import { readFileSync } from 'node:fs'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StructureTreeView } from '../../src/features/grammar/components/StructureTreeView.tsx'
import { projectSentenceForGrammarAnalysis } from '../../src/features/grammar/domain/grammarInputNormalization.ts'
import type { StanzaToken } from '../../src/features/grammar/domain/stanzaSyntaxAuthority.ts'
import type { StructureTreeNode } from '../../src/features/grammar/domain/structureTree.ts'
import { buildDisplayedStructureTree } from '../../src/features/grammar/domain/syntaxDisplay.ts'
import { buildCanonicalSyntax } from '../../src/features/grammar/domain/syntax/buildCanonicalSyntax.ts'
import { projectCanonicalSyntaxToCoreSet } from '../../src/features/grammar/domain/syntax/legacyProjection.ts'
import { restoreMathRunsInStructureTree } from '../../src/features/grammar/domain/mathRunPresentation.ts'
import { underlineRange } from '../../src/features/grammar/domain/antecedentUnderline.ts'

type Tuple = [number, string, string | null, string | null, string | null, string | null, number, string, number, number]
const FIXTURE: { cases: Array<{ id: string; source: string; A: Tuple[]; Bt: Tuple[] }> } = JSON.parse(readFileSync(new URL('../fixtures/phase5DevParses.json', import.meta.url), 'utf8'))

function treeOf(id: string, parser: 'A' | 'Bt' = 'Bt'): StructureTreeNode[] {
  const c = FIXTURE.cases.find((x) => x.id === id)!
  const projection = projectSentenceForGrammarAnalysis(c.source)
  const tokens: StanzaToken[] = c[parser].map(([tid, text, lemma, upos, xpos, feats, head, deprel, start, end]) => ({ id: tid, text, lemma, upos, xpos, feats, head, deprel, start, end }))
  const csr = buildCanonicalSyntax(projection.text, tokens, { projection })
  const ok = { source: 'stanza' as const, status: 'ok' as const, unavailableReason: null, rejectedElements: [] }
  return buildDisplayedStructureTree(projection.text, ok, tokens, projection, csr, projectCanonicalSyntaxToCoreSet(csr)).nodes
}

const render = (nodes: StructureTreeNode[]) => renderToStaticMarkup(React.createElement(StructureTreeView, { nodes, onPreview: () => {}, onTogglePin: () => {} }))
const count = (html: string, needle: string) => html.split(needle).length - 1

/** Phase 5 — rendered Structure Tree (react-dom/server, the real component). */
describe('StructureTreeView (Phase 5)', () => {
  it('a subordinate clause row shows its marker and its clause label, never the marker alone labelled 節', () => {
    const html = render(treeOf('k3', 'A'))
    expect(html).toContain('<span class="structure-tree-marker">As</span>')
    expect(html).toContain('副詞節（従属節）')
    expect(html).toContain('主節')
    expect(html).not.toMatch(/>As<\/span><span class="structure-tree-role">節</)
  })

  it('every node with children has an expand / collapse toggle; a relative clause starts collapsed with its whole text', () => {
    const html = render(treeOf('d34-long-80'))
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('<span class="relative-marker">which</span>')
    expect(html).toContain('関係節')
  })

  it('a coordination connector is rendered once, as its own row', () => {
    const html = render(treeOf('h10-three-predicates'))
    expect(count(html, '<li class="coordination-group-connector">and</li>')).toBe(1)
    expect(html).toContain('<span class="structure-tree-text">alerts</span>')
  })

  it('a modifier names what it modifies (tooltip / accessible label)', () => {
    const html = render(treeOf('n07', 'A'))
    expect(html).toContain('title="修飾先: were collected"')
  })

  it('a list after a colon is shown item by item; the list container adds no row of its own', () => {
    const html = render(treeOf('bh22-semicolon-enumeration'))
    expect(count(html, 'structure-tree-clause-label">列挙された節<')).toBe(3)
    expect(html).not.toContain('>列挙<')
  })

  it('a figure label is shown as a label', () => {
    expect(render(treeOf('caption-clause'))).toContain('番号・ラベル')
  })

  it('a phrase whose rows only show its inner structure starts collapsed with its whole text; opened, it shows what modifies what', () => {
    const span = (text: string, start: number) => ({ text, start, end: start + text.length })
    const pp = { ...span('of SAM', 16), role: 'postmodifier' as const, roleLabel: '後置修飾（前置詞句）', children: [] }
    const object = { ...span('the performance of SAM', 0), role: 'object' as const, presentationSpan: span('the performance', 0), collapsedByDefault: true, children: [pp] }
    const html = render([object])
    expect(html).toContain('<span class="structure-tree-text">the performance of SAM</span>')
    expect(html).toContain('aria-expanded="false"')
    expect(html).not.toContain('後置修飾（前置詞句）')
    expect(render([{ ...object, collapsedByDefault: false }])).toContain('後置修飾（前置詞句）')
  })

  it('a correlative pair is drawn as one connector before each member ("not only" ... "but also")', () => {
    const span = (text: string, start: number) => ({ text, start, end: start + text.length })
    const first = { ...span('improves', 9), role: 'predicate' as const, correlativeLead: span('not only', 0), children: [] }
    const second = { ...span('reduces', 32), role: 'coordinatedPredicate' as const, connector: span('but also', 23), children: [] }
    const html = render([first, second])
    expect(count(html, '<li class="coordination-group-connector">not only</li>')).toBe(1)
    expect(count(html, '<li class="coordination-group-connector">but also</li>')).toBe(1)
  })

  it('the antecedent of a relative clause inside a prepositional phrase is underlined without the preposition', () => {
    const span = (text: string, start: number) => ({ text, start, end: start + text.length })
    const relative = { ...span('that remain', 27), role: 'relativeClause' as const, antecedentSpan: span('cloud-free observations', 3), children: [] }
    const pp = { ...span('of cloud-free observations that remain', 0), role: 'postmodifier' as const, presentationSpan: span('of cloud-free observations', 0), collapsedByDefault: false, children: [relative] }
    const html = render([pp])
    expect(html).toContain('<span class="structure-tree-text">of <span class="relative-antecedent">cloud-free observations</span></span>')
    expect(html).toContain('修飾先: cloud-free observations')
  })
})

/** Phase 6 — a display formula that is the antecedent of a "where" clause (the NDVI example of the
 * confirmation report): the formula is rendered, underlined, and the where clause stays. */
describe('StructureTreeView with a formula antecedent (Phase 6)', () => {
  const ndvi: { source: string; analysis: string; tokens: StanzaToken[] } = JSON.parse(readFileSync(new URL('../fixtures/phase6NdviParse.json', import.meta.url), 'utf8'))
  function ndviTree(): StructureTreeNode[] {
    const projection = projectSentenceForGrammarAnalysis(ndvi.source)
    expect(projection.text).toBe(ndvi.analysis)
    const csr = buildCanonicalSyntax(projection.text, ndvi.tokens, { projection })
    const ok = { source: 'stanza' as const, status: 'ok' as const, unavailableReason: null, rejectedElements: [] }
    const nodes = buildDisplayedStructureTree(projection.text, ok, ndvi.tokens, projection, csr, projectCanonicalSyntaxToCoreSet(csr)).nodes
    return restoreMathRunsInStructureTree(nodes, projection, ndvi.source)
  }

  it('renders the underlined formula with KaTeX, never as LaTeX source', () => {
    const html = render(ndviTree())
    // the antecedent underline holds the whole rendered formula
    expect(html).toMatch(/<span class="relative-antecedent"><span class="math-inline"><span class="katex">/)
    // no LaTeX left as visible text (KaTeX keeps the source only in its MathML annotation)
    // (title / aria-label are plain-text attributes: the hover tooltip and the screen-reader label)
    const visible = html.replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/g, '').replace(/ (?:title|aria-label)="[^"]*"/g, '')
    expect(visible).not.toContain('\\frac')
    expect(visible).not.toContain('$$')
    expect(html).not.toContain('math-error')
  })

  it('keeps the where clause, its relative word and the inline formulas of the clause', () => {
    const html = render(ndviTree())
    expect(html).toContain('<span class="relative-marker">where</span>')
    expect(html).toContain('represent')
    expect(html).toContain('respectively')
    expect(count(html, 'class="katex"')).toBeGreaterThanOrEqual(3)
  })
})

describe('underlineRange', () => {
  it('finds the antecedent by its source text, nearest the expected place, never cutting a formula', () => {
    expect(underlineRange('as $$x+y$$ where', '$$x+y$$', 3)).toEqual({ from: 3, to: 10 })
    expect(underlineRange('of a model and a model', 'a model', 15)).toEqual({ from: 15, to: 22 })
    expect(underlineRange('as $$x$$', 'the formula', 3)).toBeNull()
  })
})
