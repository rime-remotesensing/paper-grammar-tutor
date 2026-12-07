/**
 * Phase 2A — how should a display equation ("[式 (N)]") be represented in the Stanza input?
 *
 * For each grammatical role template, the slot X is filled with several candidate
 * representations and parsed by the running Stanza service. A CONTROL fill (an ordinary noun
 * phrase of the same shape, "the function") gives the reference parse for the surrounding
 * words. Per (template, representation) we record:
 *   - slotHeadDeprel: deprel of the slot's external head token (the one token of the slot whose
 *     head lies outside the slot) — compared with the control's role;
 *   - slotIsOneConstituent: exactly one slot token attaches outside the slot;
 *   - surroundingAgreement: share of non-slot tokens whose (upos, deprel, head) equal the
 *     control parse (heads into the slot are compared as "SLOT");
 *   - rootOk: the control's root word is still the root.
 * "drop" removes the slot (the pre-Phase-2A behaviour outside the dangling-preposition rule);
 * its slot metrics are n/a, and surrounding agreement is computed the same way.
 *
 * node --no-warnings benchmark/safety-eval/math-representation-probe.ts --out <file.json>
 * Stanza URL: http://127.0.0.1:8010 (override with --stanza).
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const arg = (name: string) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : undefined }
const STANZA = arg('stanza') ?? 'http://127.0.0.1:8010'
const outFile = arg('out') ?? (() => { throw new Error('--out required') })()

type Tok = { id: number; text: string; upos: string; head: number; deprel: string; start: number; end: number }
type Template = { id: string; role: string; text: string } // text contains "X"

const TEMPLATES: Template[] = [
  { id: 'subj-1', role: 'subject', text: 'X gives the posterior distribution of the regression coefficients.' },
  { id: 'subj-2', role: 'subject', text: 'X defines the loss function used for training.' },
  { id: 'subj-pass', role: 'subject', text: 'X is minimized with respect to the network weights.' },
  { id: 'obj-1', role: 'object', text: 'We minimize X with respect to the weights.' },
  { id: 'obj-2', role: 'object', text: 'The model optimizes X under the stated constraints.' },
  { id: 'comp-final', role: 'complement', text: 'The resulting estimator is X.' },
  { id: 'comp-mid', role: 'complement', text: 'The objective becomes X after normalization.' },
  { id: 'pobj-subj', role: 'pobj', text: 'The weighting term in X controls the contribution of spatial neighbors.' },
  { id: 'pobj-final', role: 'pobj', text: 'The posterior probability is given by X.' },
  { id: 'pobj-comma', role: 'pobj', text: 'The normalized score, defined by X, approaches unity under ideal conditions.' },
  { id: 'pobj-where', role: 'pobj', text: 'The loss is computed as X, where n is the number of samples.' },
  { id: 'colon-final', role: 'appositive-after-colon', text: 'The loss is defined as follows: X.' },
  { id: 'after-np', role: 'non-argument', text: 'The model includes a random intercept X and is fitted by maximum likelihood.' },
  { id: 'coord-obj', role: 'object-coordinated', text: 'We combine X and the prior to obtain the posterior.' },
  { id: 'coord-subj', role: 'subject-coordinated', text: 'X and the prior together define the posterior.' },
  { id: 'subj-which', role: 'subject', text: 'X, which follows from Bayes rule, gives the posterior.' },
  { id: 'gerund-obj', role: 'object', text: 'Substituting X into the update rule yields a closed form.' },
  { id: 'appos-noun', role: 'appositive-after-noun', text: 'The following expression X is used throughout this section.' },
  { id: 'pobj-of-unicode', role: 'pobj', text: 'The derivative of X with respect to θ vanishes at the optimum.' },
  { id: 'obj-where', role: 'object', text: 'We obtain X where α denotes the learning rate.' },
]

const REPRESENTATIONS: Array<{ id: string; fill: string | null }> = [
  { id: 'control:the-function', fill: 'the function' },
  { id: 'raw:[式 (7)]', fill: '[式 (7)]' },
  { id: 'placeholder:[EQUATION_7]', fill: '[EQUATION_7]' },
  { id: 'surrogate:the formula', fill: 'the formula' },
  { id: 'surrogate:Equation 7', fill: 'Equation 7' },
  { id: 'token:MATH_EXPR', fill: 'MATH_EXPR' },
  { id: 'drop', fill: null },
]

async function parse(text: string): Promise<Tok[]> {
  const r = await fetch(`${STANZA}/analyze`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) })
  if (!r.ok) throw new Error(`stanza ${r.status}`)
  return ((await r.json()) as { tokens: Tok[] }).tokens
}

function fill(t: Template, f: string | null) {
  const i = t.text.indexOf('X')
  if (f === null) {
    // drop the slot and one adjacent space; "follows: X." -> "follows:."
    const before = t.text.slice(0, i).replace(/ $/, '')
    const after = t.text.slice(i + 1)
    const text = (before + (before && /^[A-Za-z]/.test(after.trimStart()) ? ' ' : '') + after.trimStart()).trim()
    return { text, slot: null as null | { start: number; end: number } }
  }
  const text = t.text.slice(0, i) + f + t.text.slice(i + 1)
  return { text, slot: { start: i, end: i + f.length } }
}

/** Non-slot tokens keyed by their character offset relative to the slot (before: own start;
 * after: start minus slot length change), so the control and a fill can be aligned. */
function analyse(toks: Tok[], slot: { start: number; end: number } | null, slotLen: number, baseSlotLen: number) {
  const inSlot = (t: Tok) => slot !== null && t.start >= slot.start && t.end <= slot.end
  const byId = new Map(toks.map((t) => [t.id, t]))
  const key = (t: Tok) => (slot && t.start >= slot.end ? `${t.text}@${t.start - slotLen + baseSlotLen}` : `${t.text}@${t.start}`)
  const headKey = (t: Tok) => {
    if (t.head === 0) return 'ROOT'
    const h = byId.get(t.head)!
    return inSlot(h) ? 'SLOT' : key(h)
  }
  const outside = new Map<string, { upos: string; deprel: string; head: string }>()
  for (const t of toks) if (!inSlot(t)) outside.set(key(t), { upos: t.upos, deprel: t.deprel, head: headKey(t) })
  const slotToks = toks.filter(inSlot)
  const external = slotToks.filter((t) => t.head === 0 || !inSlot(byId.get(t.head)!))
  const root = toks.find((t) => t.head === 0)
  return {
    outside,
    slotHeadDeprel: external.length === 1 ? external[0].deprel : slot ? `multi:${external.map((t) => t.deprel).join('+')}` : 'n/a',
    slotIsOneConstituent: slot ? external.length === 1 : null,
    slotHeadUpos: external.length === 1 ? external[0].upos : null,
    root: root ? (inSlot(root) ? 'SLOT' : key(root)) : null,
    slotTokens: slotToks.map((t) => `${t.text}/${t.upos}/${t.deprel}`),
  }
}

const rows: any[] = []
for (const t of TEMPLATES) {
  const controlFill = REPRESENTATIONS[0].fill!
  const c = fill(t, controlFill)
  const control = analyse(await parse(c.text), c.slot, controlFill.length, controlFill.length)
  for (const rep of REPRESENTATIONS) {
    const f = fill(t, rep.fill)
    const toks = await parse(f.text)
    const slotLen = rep.fill?.length ?? 0
    // for "drop" the after-slot offsets shift by the removed slot + one space
    const a = rep.fill === null
      ? analyse(toks.map((k) => ({ ...k })), null, 0, 0)
      : analyse(toks, f.slot, slotLen, controlFill.length)
    let agree = 0, total = 0
    if (rep.fill !== null) {
      for (const [k, v] of control.outside) {
        total++
        const o = a.outside.get(k)
        if (o && o.upos === v.upos && o.deprel === v.deprel && o.head === v.head) agree++
      }
    } else {
      // drop: align by token text order (offsets shift); heads into the slot cannot match
      const cl = [...control.outside.entries()].map(([k, v]) => ({ text: k.split('@')[0], ...v }))
      const dl = [...a.outside.entries()].map(([k, v]) => ({ text: k.split('@')[0], ...v }))
      let j = 0
      for (const cv of cl) {
        total++
        while (j < dl.length && dl[j].text !== cv.text) j++
        if (j < dl.length && dl[j].upos === cv.upos && dl[j].deprel === cv.deprel && dl[j].head.split('@')[0] === cv.head.split('@')[0]) agree++
        if (j < dl.length) j++
      }
    }
    rows.push({
      template: t.id, role: t.role, representation: rep.id, text: f.text,
      controlSlotDeprel: control.slotHeadDeprel, slotHeadDeprel: a.slotHeadDeprel, slotHeadUpos: a.slotHeadUpos,
      roleMatchesControl: rep.fill === null ? null : a.slotHeadDeprel === control.slotHeadDeprel,
      slotIsOneConstituent: a.slotIsOneConstituent,
      surroundingAgreement: total ? agree / total : 1, surroundingAgree: agree, surroundingTotal: total,
      rootOk: rep.fill === null ? (a.root?.split('@')[0] === control.root?.split('@')[0]) : a.root === control.root,
      slotTokens: a.slotTokens,
    })
  }
}

const summary = REPRESENTATIONS.map((rep) => {
  const r = rows.filter((x) => x.representation === rep.id)
  const args = r.filter((x) => x.role !== 'non-argument')
  return {
    representation: rep.id,
    roleMatches: args.filter((x) => x.roleMatchesControl).length, roleTotal: rep.fill === null ? null : args.length,
    oneConstituent: r.filter((x) => x.slotIsOneConstituent).length,
    rootOk: r.filter((x) => x.rootOk).length, n: r.length,
    surroundingAgreeTokens: r.reduce((s, x) => s + x.surroundingAgree, 0), surroundingTotalTokens: r.reduce((s, x) => s + x.surroundingTotal, 0),
    perfectSurrounding: r.filter((x) => x.surroundingAgreement === 1).length,
  }
})

mkdirSync(path.dirname(outFile), { recursive: true })
writeFileSync(outFile, JSON.stringify({ stanza: STANZA, templates: TEMPLATES, summary, rows }, null, 1))
console.table(summary)
for (const t of TEMPLATES) {
  console.log(`\n${t.id} (${t.role})`)
  for (const x of rows.filter((r) => r.template === t.id)) console.log(`  ${x.representation.padEnd(28)} role=${String(x.slotHeadDeprel).padEnd(14)} one=${x.slotIsOneConstituent} root=${x.rootOk} sur=${x.surroundingAgree}/${x.surroundingTotal}`)
}
