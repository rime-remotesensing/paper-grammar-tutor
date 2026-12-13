import { Fragment, useState } from 'react'
import { MathText } from '../../math/MathText'
import { underlineRange } from '../domain/antecedentUnderline'
import { layoutSiblingsWithCoordinationGroups } from '../domain/coordinationGroupPresentation'
import type { StructureDisplayRole, StructureTreeNode } from '../domain/structureTree'
import { structureTreeNodeKey } from '../domain/treeReadingMatching'
import { deriveStructureNodePresentation, showsClauseHeader, structureNodeLabel } from '../domain/structureNodePresentation'

/** Noun-modifying clauses start collapsed (one row with their whole text, as before Phase 5), and so
 * does a phrase whose rows only show its inner structure (the builder's collapsedByDefault); every
 * other level starts expanded. */
function startsCollapsed(node: StructureTreeNode): boolean {
  if (node.collapsedByDefault !== undefined) return node.collapsedByDefault && node.children.length > 0
  return (node.role === 'relativeClause' || node.role === 'postmodifier') && node.children.length > 0
}

interface TreeInteraction {
  activeNodeKey: string | null
  pinnedNodeKey: string | null
  onPreview?: (node: StructureTreeNode) => void
  onLeave?: (node: StructureTreeNode) => void
  onTogglePin?: (node: StructureTreeNode) => void
  onClearPin?: () => void
  isCollapsed: (node: StructureTreeNode) => boolean
  toggleCollapsed: (node: StructureTreeNode) => void
}

/**
 * The Structure Tree as nested lists (plain semantic DOM, selectable and readable without CSS).
 *
 * Phase 5:
 *  - a clause-level node (subordinate / non-finite / complement / relative / coordinated clause, or
 *    the main clause beside them) shows a header row — its marker ("because", "to", "that") and its
 *    clause label — and its content as children; collapsed, it shows its whole text on one row;
 *  - any node with children can be collapsed / expanded with its ▸/▾ button;
 *  - siblings the Tree builder recorded as coordinated are drawn in one box, each connector once,
 *    before the member it introduces;
 *  - a modifier row names what it modifies (its parent) in its tooltip and accessible label.
 */
export function StructureTreeView({
  nodes,
  activeNodeKey = null,
  pinnedNodeKey = null,
  onPreview,
  onLeave,
  onTogglePin,
  onClearPin,
}: {
  nodes: StructureTreeNode[]
  activeNodeKey?: string | null
  pinnedNodeKey?: string | null
  onPreview?: (node: StructureTreeNode) => void
  onLeave?: (node: StructureTreeNode) => void
  onTogglePin?: (node: StructureTreeNode) => void
  onClearPin?: () => void
}) {
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set())
  const interaction: TreeInteraction = {
    activeNodeKey,
    pinnedNodeKey,
    onPreview,
    onLeave,
    onTogglePin,
    onClearPin,
    isCollapsed: (node) => startsCollapsed(node) !== toggled.has(structureTreeNodeKey(node)),
    toggleCollapsed: (node) => setToggled((prev) => {
      const next = new Set(prev)
      const key = structureTreeNodeKey(node)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    }),
  }
  return <TreeLevel nodes={nodes} parent={null} interaction={interaction} />
}

function TreeLevel({ nodes, parent, interaction }: { nodes: StructureTreeNode[]; parent: StructureTreeNode | null; interaction: TreeInteraction }) {
  // an enumeration container shows its items in place (its own text would repeat every item)
  const visibleNodes = nodes.flatMap((n) => (n.role === 'enumeration' ? n.children : [n]))
  if (visibleNodes.length === 0) return null
  const items = layoutSiblingsWithCoordinationGroups(visibleNodes)
  const row = (node: StructureTreeNode) => (
    <>
      <TreeRow node={node} parent={parent} interaction={interaction} />
      {node.children.length > 0 && !interaction.isCollapsed(node) && <TreeLevel nodes={node.children} parent={node} interaction={interaction} />}
    </>
  )
  return (
    <ul className="structure-tree">
      {items.map((item, i) =>
        item.kind === 'node' ? (
          <li key={i}>{row(item.node)}</li>
        ) : (
          <li key={i} className="coordination-group-item">
            <div className="coordination-group" aria-label="並列関係">
              <ul className="coordination-group-members">
                {item.group.members.map((member, mi) => (
                  <Fragment key={mi}>
                    {item.group.boundaryConnectors[mi] && <li className="coordination-group-connector">{item.group.boundaryConnectors[mi]}</li>}
                    <li>{row(member)}</li>
                  </Fragment>
                ))}
              </ul>
            </div>
          </li>
        ),
      )}
    </ul>
  )
}

/** Text of a relative clause row: the relative word (its first word) is marked like its antecedent. */
function RelativeClauseText({ text }: { text: string }) {
  const [word, ...rest] = text.split(/(\s+)/)
  return (
    <span className="structure-tree-text">
      <span className="relative-marker">{word}</span>
      <MathText text={rest.join('')} inlineDisplay />
    </span>
  )
}

const MODIFIER_ROLES = new Set<StructureDisplayRole>(['modifier', 'openingModifier', 'relativeClause', 'postmodifier', 'supplement'])
/** The sentence's core elements (S / V / O / C): their role label is set slightly stronger than a modifier's. */
const CORE_ROLES = new Set<StructureDisplayRole>(['subject', 'predicate', 'coordinatedPredicate', 'indirectObject', 'object', 'complement'])

function TreeRow({ node, parent, interaction }: { node: StructureTreeNode; parent: StructureTreeNode | null; interaction: TreeInteraction }) {
  const key = structureTreeNodeKey(node)
  const active = interaction.activeNodeKey === key
  const pinned = interaction.pinnedNodeKey === key
  const interactive = Boolean(interaction.onPreview || interaction.onTogglePin)
  const collapsed = interaction.isCollapsed(node)
  const header = showsClauseHeader(node) && !collapsed
  const presentation = deriveStructureNodePresentation(node)
  const text = header ? '' : collapsed ? node.text : presentation.text
  const label = structureNodeLabel(node)
  // the noun a relative clause modifies is underlined like the relative word: the whole row, or only
  // its noun phrase when the row also shows a preposition ("of [cloud-free observations]")
  const shownSpan = collapsed ? { start: node.start, end: node.end } : presentation
  const antecedent = node.children.find((c) => c.role === 'relativeClause' && c.antecedentSpan)?.antecedentSpan
  const underline = antecedent && !header
    ? antecedent.start <= shownSpan.start && shownSpan.end <= antecedent.end
      ? { from: 0, to: text.length }
      : antecedent.start >= shownSpan.start && antecedent.end <= shownSpan.end
        ? underlineRange(text, antecedent.text, antecedent.start - shownSpan.start)
        : null
    : null
  const parentText = parent ? deriveStructureNodePresentation(parent).text || parent.text : null
  // a relative clause names its antecedent; any other modifier, the row it hangs on
  const modified = node.role === 'relativeClause' && node.antecedentSpan ? node.antecedentSpan.text : parentText
  // an element shown beside coordinated predicates names the verbs it belongs to / may modify
  const sharedTarget = node.sharedBy && node.sharedBy.length > 0
    ? `${node.sharedScope === 'all' ? '共有する述語' : '修飾先の候補'}: ${node.sharedBy.map((s) => s.text).join(' / ')}${node.sharedScope === 'all' ? '' : '（全体、または最後の述語）'}`
    : undefined
  const target = sharedTarget ?? (MODIFIER_ROLES.has(node.role) && modified ? `修飾先: ${modified}` : undefined)
  return (
    <span className="structure-tree-row">
      {node.children.length > 0 ? (
        <button
          type="button"
          className="structure-tree-toggle"
          aria-expanded={!collapsed}
          aria-label={`${label}を${collapsed ? '展開' : '折りたたむ'}`}
          onClick={() => interaction.toggleCollapsed(node)}
        >
          {collapsed ? '▸' : '▾'}
        </button>
      ) : (
        <span className="structure-tree-toggle-spacer" aria-hidden="true" />
      )}
      <button
        type="button"
        className={`structure-tree-node${header ? ' is-clause-header' : ''}${active ? ' is-active' : ''}${pinned ? ' is-pinned' : ''}`}
        aria-pressed={pinned}
        disabled={!interactive}
        title={target}
        onMouseEnter={() => interaction.onPreview?.(node)}
        onMouseLeave={() => interaction.onLeave?.(node)}
        onFocus={() => interaction.onPreview?.(node)}
        onBlur={() => interaction.onLeave?.(node)}
        onClick={() => interaction.onTogglePin?.(node)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            interaction.onClearPin?.()
          }
        }}
        aria-label={`${node.correlativeLead ? node.correlativeLead.text + ' ' : ''}${node.marker ? node.marker.text + ' ' : ''}${node.connector ? node.connector.text + ' ' : ''}${node.sharedAuxiliarySpan ? node.sharedAuxiliarySpan.text + ' ' : ''}${header ? node.text : text}（${label}${target ? `、${target}` : ''}）${pinned ? '、選択固定中' : ''}`}
      >
        {/* a clause's marker ("because", "to", "that") heads its row; on a collapsed row it is part of the text */}
        {node.marker && header && <span className="structure-tree-marker">{node.marker.text}</span>}
        {node.sharedAuxiliarySpan && <span className="structure-tree-shared-auxiliary">{node.sharedAuxiliarySpan.text}</span>}
        {text.trim().length > 0 && (
          node.role === 'relativeClause'
            ? <RelativeClauseText text={text} />
            : underline && underline.from === 0 && underline.to === text.length
              ? <span className="structure-tree-text relative-antecedent"><MathText text={text} inlineDisplay /></span>
              : underline
                ? (
                    <span className="structure-tree-text">
                      <MathText text={text.slice(0, underline.from)} inlineDisplay />
                      <span className="relative-antecedent"><MathText text={text.slice(underline.from, underline.to)} inlineDisplay /></span>
                      <MathText text={text.slice(underline.to)} inlineDisplay />
                    </span>
                  )
                : <span className="structure-tree-text"><MathText text={text} inlineDisplay /></span>
        )}
        <span className={`structure-tree-role${header ? ' structure-tree-clause-label' : CORE_ROLES.has(node.role) ? ' is-core' : ''}`}>{label}</span>
      </button>
    </span>
  )
}
