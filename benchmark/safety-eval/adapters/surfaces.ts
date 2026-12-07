/**
 * Phase 2A — records the remaining user-visible surfaces the same way AnalysisResultPanel derives
 * them, using the variant's OWN source-tree functions (loaded via `m`):
 *  - source highlight (英文 panel) for every displayed Basic Skeleton slot and Tree node
 *    (projectAnalysisSpanToSourceHighlight), with the highlighted source text;
 *  - the vocabulary list as displayed (groundVocabularyForDisplay);
 *  - the expressions as displayed (prepareExpressionsForDisplay).
 * `opts.phase2a` mirrors the Phase 2A panel (ReadingGuide projection + sourceText passed); the
 * Phase 1 panel passes neither to the expression filter and no sourceText to the vocabulary.
 */
function flatten(nodes: any[]): any[] { return nodes.flatMap((n) => [n, ...flatten(n.children ?? [])]) }

export function recordSurfaces(m: Record<string, any>, args: {
  sourceText: string
  projection: any
  readingGuideProjection: any | null
  normalizedText: string
  skeleton: any
  treeNodes: any[]
  vocabulary: any[]
  readingGuide: any
  phase2a: boolean
}) {
  const { sourceText, projection } = args
  const highlightOf = (span: { start: number; end: number } | null | undefined) => {
    if (!span) return null
    const r = m.projectAnalysisSpanToSourceHighlight(sourceText, projection, { start: span.start, end: span.end })
    return { runs: r.activeRuns, text: r.activeRuns.map((x: any) => sourceText.slice(x.start, x.end)).join(' ') }
  }
  const highlights: any[] = []
  // Phase 2B: clause-like states that are not main clauses show the same slots; a phrase shows
  // its head and dependents.
  if (['skeleton', 'subordinate-only', 'non-finite'].includes(args.skeleton?.state)) {
    for (const slot of ['subject', 'verb', 'indirectObject', 'object', 'complement']) {
      const span = args.skeleton.spans?.[slot]
      const displayed = args.skeleton[slot]
      if (!span || displayed == null) continue
      highlights.push({ where: `skeleton.${slot}`, displayed, start: span.start, end: span.end, highlight: highlightOf(span) })
    }
  }
  if (args.skeleton?.state === 'phrase' && args.skeleton.phrase && args.skeleton.spans) {
    const { dependents } = args.skeleton.spans
    for (const [where, displayed, e] of phraseHeadItems(args.skeleton.phrase, args.skeleton.spans)) {
      if (e) highlights.push({ where, displayed, start: e.start, end: e.end, highlight: highlightOf(e) })
    }
    args.skeleton.phrase.dependents.forEach((d: any, i: number) => {
      const e = dependents[i]
      if (e) highlights.push({ where: `phrase.${d.label}`, displayed: d.text, start: e.start, end: e.end, highlight: highlightOf(e) })
    })
  }
  for (const node of flatten(args.treeNodes)) {
    if (!node.text) continue
    // the panel highlights structureTreeNodeSpan(node) (presentationSpan when present)
    const span = node.presentationSpan ?? node
    highlights.push({ where: `tree.${node.role}`, displayed: node.presentationSpan?.text ?? node.text, start: span.start, end: span.end, highlight: highlightOf(span) })
  }
  let vocabularyDisplayed: any[] | null = null
  try {
    vocabularyDisplayed = args.phase2a
      ? m.groundVocabularyForDisplay(args.vocabulary ?? [], args.normalizedText, projection, sourceText)
      : m.groundVocabularyForDisplay(args.vocabulary ?? [], args.normalizedText, projection)
  } catch (e) { vocabularyDisplayed = [{ error: String(e) }] }
  let expressionsDisplayed: any[] | null = null
  try {
    const expressions = args.readingGuide?.expressions ?? []
    expressionsDisplayed = args.phase2a
      ? m.prepareExpressionsForDisplay(expressions, undefined, args.readingGuideProjection ?? undefined, sourceText)
      : m.prepareExpressionsForDisplay(expressions)
  } catch (e) { expressionsDisplayed = [{ error: String(e) }] }
  return { highlights, vocabularyDisplayed, expressionsDisplayed }
}

export const SURFACE_MODULES = [
  'features/grammar/domain/sourceSentenceHighlight.ts',
  'features/grammar/domain/vocabularyPresentation.ts',
  'features/grammar/domain/expressionPresentation.ts',
]

/** Displayed phrase elements with their spans: CSR v2 (preposition / headPhrase / headWord) or
 * the CSR v1 records' single `head` (head word + premodifiers, including the preposition). */
export function phraseHeadItems(phrase: any, spans: any): Array<[string, string, any]> {
  if (phrase?.headPhrase !== undefined) {
    return [
      ...(phrase.preposition ? [['phrase.preposition', phrase.preposition, spans?.preposition] as [string, string, any]] : []),
      ['phrase.headPhrase', phrase.headPhrase, spans?.headPhrase],
      ['phrase.headWord', phrase.headWord, spans?.headWord],
    ]
  }
  return [['phrase.head', phrase?.head, spans?.head]]
}
