/**
 * Phase 5 — parent / child check of the Structure Tree against the dependency parse it was built from.
 *
 * For every node that modifies or complements something (object, complement, modifier, opening
 * modifier, aside, relative / non-finite / subordinate clause, label, other ...), its head token's
 * governor in the parse must be shown by one of its ancestors up to the nearest clause-level node
 * (the node is placed under what it attaches to). Subjects, predicates, coordination / list members,
 * coordinated clauses and top-level clause siblings are placed by design (subject above its predicates,
 * preposed clauses at the sentence level) and are not checked. Each violation is listed for review.
 *
 * node --no-warnings benchmark/phase5-eval/attachment-check.ts --src <product src> --parser A|Bt --raw <x.jsonl> --cases <cases.json> --out <out.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1]! : undefined }
const src = arg('src')!
const parser = arg('parser')!
process.env.VITE_PGT_STANZA_MODEL = parser === 'Bt' ? 'accurate-dep' : 'default'
const m: any = {}
for (const rel of ['features/grammar/domain/grammarInputNormalization.ts', 'features/grammar/domain/llmInputProjection.ts', 'features/grammar/domain/syntaxDisplay.ts',
  'features/grammar/domain/syntax/buildCanonicalSyntax.ts', 'features/grammar/domain/syntax/legacyProjection.ts', 'features/grammar/domain/structureNodePresentation.ts']) Object.assign(m, await import(pathToFileURL(path.resolve(src, rel)).href))

const raw = new Map<string, any>()
for (const l of readFileSync(arg('raw')!, 'utf8').trim().split('\n')) { const r = JSON.parse(l); if (r.kind === 'case') raw.set(r.analysis, r.response) }
const CHECKED = new Set(['object', 'indirectObject', 'complement', 'modifier', 'openingModifier', 'supplement', 'relativeClause', 'postmodifier', 'clause', 'label', 'other', 'expletive', 'enumeration'])
const OK = { source: 'stanza', status: 'ok', unavailableReason: null, rejectedElements: [] }

const cases = JSON.parse(readFileSync(arg('cases')!, 'utf8'))
const violations: any[] = []
let checked = 0
for (const c of cases) {
  const projection = m.projectSentenceForGrammarAnalysis(m.trimSentenceForAnalysis(c.text))
  const response = raw.get(projection.text)
  if (!response) continue
  const csr = m.buildCanonicalSyntax(projection.text, response.tokens, { projection })
  const tokens = csr.tokens
  const shown = m.buildDisplayedStructureTree(projection.text, OK, response.tokens, projection, csr, m.projectCanonicalSyntaxToCoreSet(csr))
  const rows = (n: any) => {
    if (n.clauseType && n.children.length > 0) return n.marker ? [[n.marker.start, n.marker.end]] : []
    const p = m.deriveStructureNodePresentation(n)
    return p.end > p.start ? [[p.start, p.end]] : []
  }
  const visit = (n: any, ancestors: any[]) => {
    const isTopClause = ancestors.length === 0 && n.clauseType
    const fullClause = n.clauseType && (n.clauseType === 'coordinate' || n.clauseType === 'main' || n.clauseType === 'listItem')
    if (CHECKED.has(n.role) && !isTopClause && !fullClause && n.end > n.start) {
      const inside = tokens.filter((t: any) => t.start >= n.start && t.end <= n.end)
      const ids = new Set(inside.map((t: any) => t.id))
      const heads = inside.filter((t: any) => !ids.has(t.head) && t.upos !== 'PUNCT')
      const head = heads.sort((a: any, b: any) => (a.head === 0 ? 1 : 0) - (b.head === 0 ? 1 : 0))[0]
      const gov = head ? tokens.find((t: any) => t.id === head.head) : undefined
      if (gov) {
        checked++
        // ancestors up to (and including) the nearest clause-level node
        const chain: any[] = []
        for (let i = ancestors.length - 1; i >= 0; i--) { chain.push(ancestors[i]); if (ancestors[i].clauseType) break }
        const shownBy = chain.some((a) => rows(a).some(([s, e]: number[]) => s <= gov.start && gov.end <= e) || (a.clauseType && a.start <= gov.start && gov.end <= a.end))
        if (!shownBy) {
          // placements that are by design: sentence-level openers / labels at the top level; a copular
          // complement (its head IS the clause predicate, governed by what governs the clause); the
          // complement of an object (SVOC: the skeleton's slot under the verb); a formal subject; an
          // uncertain subject shown as "other"
          const copular = tokens.some((t: any) => t.head === head.id && t.deprel === 'cop')
          const byDesign = (ancestors.length === 0 && ['openingModifier', 'label'].includes(n.role))
            || (n.role === 'complement' && (copular || ['amod', 'xcomp'].includes(head.deprel.split(':')[0])))
            || n.role === 'expletive' || (n.role === 'other' && head.deprel.startsWith('nsubj'))
          violations.push({ id: c.id, byDesign, role: n.role, clauseType: n.clauseType ?? null, node: n.text, head: `${head.text}/${head.deprel}`, governor: gov.text, parent: ancestors.at(-1)?.text ?? '(top)', parentRole: ancestors.at(-1)?.role ?? null })
        }
      }
    }
    for (const ch of n.children) visit(ch, [...ancestors, n])
  }
  shown.nodes.forEach((n: any) => visit(n, []))
}
const toReview = violations.filter((v) => !v.byDesign)
writeFileSync(arg('out')!, JSON.stringify({ parser, checked, governorNotAbove: violations.length, byDesign: violations.length - toReview.length, toReview: toReview.length, list: violations }, null, 1))
console.log(parser, 'checked', checked, 'governor not above', violations.length, 'by design', violations.length - toReview.length, 'to review', toReview.length, toReview.map((v) => `${v.id}: ${v.role} "${v.node.slice(0, 40)}" (head ${v.head}, governor ${v.governor})`).join(' | '))
