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
})
