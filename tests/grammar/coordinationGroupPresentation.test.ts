import { describe, expect, it } from 'vitest'
import { layoutSiblingsWithCoordinationGroups } from '../../src/features/grammar/domain/coordinationGroupPresentation'
import type { StructureDisplayRole, StructureTreeNode } from '../../src/features/grammar/domain/structureTree'

const n = (text: string, role: StructureDisplayRole, start: number, connector?: string, extra: Partial<StructureTreeNode> = {}): StructureTreeNode => ({
  text, role, start, end: start + text.length, children: [], ...(connector ? { connector: { text: connector, start: start - connector.length - 1, end: start - 1 } } : {}), ...extra,
})

/** Phase 5: grouping uses only the coordination the Tree builder recorded (no text regex). */
describe('layoutSiblingsWithCoordinationGroups', () => {
  it('groups the predicates of one clause, each connector before the member it introduces ("A, B, and C")', () => {
    const items = layoutSiblingsWithCoordinationGroups([n('records', 'predicate', 11), n('transmits', 'coordinatedPredicate', 34), n('flags', 'coordinatedPredicate', 62, 'and')])
    expect(items).toHaveLength(1)
    expect(items[0]!.kind).toBe('group')
    if (items[0]!.kind === 'group') expect(items[0]!.group.boundaryConnectors).toEqual([null, null, 'and'])
  })

  it('groups slot members and list items structurally, even with comma-only boundaries', () => {
    const items = layoutSiblingsWithCoordinationGroups([n('height', 'coordinationMember', 0), n('width', 'coordinationMember', 8), n('depth', 'coordinationMember', 19, 'or')])
    expect(items.map((i) => i.kind)).toEqual(['group'])
  })

  it('groups coordinated clauses only when every later member carries its connector', () => {
    const withConnector = layoutSiblingsWithCoordinationGroups([n('Rainfall', 'subject', 0), n('the monitored slopes', 'subject', 44, 'but')])
    expect(withConnector.map((i) => i.kind)).toEqual(['group'])
    const without = layoutSiblingsWithCoordinationGroups([n('Rainfall', 'subject', 0), n('the slopes', 'subject', 40)])
    expect(without.map((i) => i.kind)).toEqual(['node', 'node'])
  })

  it('never groups siblings that are not coordinated (modifiers, a predicate and its object, subordinate clauses)', () => {
    const items = layoutSiblingsWithCoordinationGroups([
      n('gradually', 'modifier', 30), n('in the basin', 'modifier', 45, 'and'), n('unity', 'object', 60),
      n('because it rained', 'clause', 70, undefined, { clauseType: 'adverbial', clauseLabel: '副詞節（従属節）' }),
    ])
    expect(items.every((i) => i.kind === 'node')).toBe(true)
  })

  it('a single member is a plain node; members are kept in source order with their children', () => {
    const child = n('x', 'object', 20)
    const items = layoutSiblingsWithCoordinationGroups([n('b', 'coordinatedPredicate', 10, 'and', { children: [child] }), n('a', 'predicate', 0)])
    expect(items).toHaveLength(1)
    if (items[0]!.kind === 'group') {
      expect(items[0]!.group.members.map((m) => m.text)).toEqual(['a', 'b'])
      expect(items[0]!.group.members[1]!.children).toEqual([child])
    }
    expect(layoutSiblingsWithCoordinationGroups([n('a', 'predicate', 0)]).map((i) => i.kind)).toEqual(['node'])
  })
})
