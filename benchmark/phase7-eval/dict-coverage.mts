/**
 * Coverage of existing bilingual term data (JMdict, Wikidata) on the Phase 7 term set.
 * Generic lookup only: the same normalisation and matching rules for every term, nothing per term.
 *  - JMdict: exact match of the term (or its singular/plural variant) against an English gloss of a sense.
 *  - Wikidata: wbsearchentities (targeted API call), keep items whose English label or alias equals the
 *    term (same variants); candidates = the item's Japanese label + aliases.
 * A candidate is "correct" when it matches an accept regex of the term, "wrong" when it matches a reject regex.
 * Usage: tsx dict-coverage.ts <JMdict_e.gz> <cases-phase7-terms.ts> <results/terms dir> <out.json>
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'

const [jmPath, casesPath, resultsDir, outPath] = process.argv.slice(2)

const norm = (s: string) => s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/^to /, '').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
function variants(term: string): string[] {
  const t = norm(term)
  const out = new Set([t])
  if (/ies$/.test(t)) out.add(t.replace(/ies$/, 'y'))
  else if (/(s|x|ch|sh)es$/.test(t)) out.add(t.replace(/es$/, ''))
  else if (/[^s]s$/.test(t)) out.add(t.replace(/s$/, ''))
  else out.add(t + 's')
  return [...out]
}

// ---------------------------------------------------------------- JMdict index: gloss -> candidates
interface JmCand { ja: string[]; fields: string[]; misc: string[]; pos: string[]; gloss: string; senseGlosses: string }
const jm = new Map<string, JmCand[]>()
const t0 = Date.now()
const xml = gunzipSync(readFileSync(jmPath)).toString('utf8')
const all = (re: RegExp, s: string) => [...s.matchAll(re)].map(m => m[1])
for (const entry of xml.split('<entry>').slice(1)) {
  const kebs = all(/<keb>([^<]*)<\/keb>/g, entry)
  const rebs = all(/<reb>([^<]*)<\/reb>/g, entry)
  const ja = kebs.length ? kebs : rebs
  let pos: string[] = []
  for (const sense of entry.split('<sense>').slice(1)) {
    const p = all(/<pos>&([^;]*);<\/pos>/g, sense)
    if (p.length) pos = p
    const glosses = all(/<gloss[^>]*>([^<]*)<\/gloss>/g, sense)
    const fields = all(/<field>&([^;]*);<\/field>/g, sense)
    const misc = all(/<misc>&([^;]*);<\/misc>/g, sense)
    for (const g of glosses) {
      const k = norm(g)
      if (!k) continue
      const list = jm.get(k) ?? []
      list.push({ ja, fields, misc, pos, gloss: g, senseGlosses: glosses.join('; ') })
      jm.set(k, list)
    }
  }
}
const jmIndexMs = Date.now() - t0

// ---------------------------------------------------------------- Wikidata (targeted API calls)
const UA = 'pgt-term-coverage/0.1 (offline research script)'
async function getJson(url: string): Promise<any> {
  for (let i = 0; i < 4; i++) {
    await new Promise(res => setTimeout(res, 1500))
    const r = await fetch(url, { headers: { 'User-Agent': UA } })
    const txt = await r.text()
    if (r.ok && txt.startsWith('{')) return JSON.parse(txt)
    await new Promise(res => setTimeout(res, 20000 * (i + 1)))
  }
  throw new Error(`HTTP failure ${url}`)
}
interface WdCand { id: string; ja: string[]; enLabel: string; enDesc: string; jaDesc: string }
async function wikidata(term: string): Promise<{ cands: WdCand[]; searchHits: number; loose: string[]; error?: boolean }> {
  const vs = variants(term)
  const ids = new Set<string>()
  let searchHits = 0
  for (const v of vs) {
    const s = await getJson(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&language=en&uselang=en&type=item&limit=20&search=${encodeURIComponent(v)}`)
    searchHits += s.search?.length ?? 0
    for (const h of s.search ?? []) ids.add(h.id)
  }
  if (!ids.size) return { cands: [], searchHits, loose: [] }
  const e = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels|aliases|descriptions&languages=en|ja&ids=${[...ids].slice(0, 50).join('|')}`)
  const cands: WdCand[] = []
  const loose = [...ids].slice(0, 5).map(i => { const x = e.entities?.[i]; return `${x?.labels?.en?.value ?? '?'}/${x?.labels?.ja?.value ?? '-'}` })
  for (const [id, ent] of Object.entries<any>(e.entities ?? {})) {
    const en = [ent.labels?.en?.value, ...(ent.aliases?.en ?? []).map((a: any) => a.value)].filter(Boolean).map(norm)
    if (!en.some((x: string) => vs.includes(x))) continue
    const ja = [ent.labels?.ja?.value, ...(ent.aliases?.ja ?? []).map((a: any) => a.value)].filter(Boolean)
    cands.push({ id, ja, enLabel: ent.labels?.en?.value ?? '', enDesc: ent.descriptions?.en?.value ?? '', jaDesc: ent.descriptions?.ja?.value ?? '' })
  }
  return { cands, searchHits, loose }
}

// ---------------------------------------------------------------- run
const { PHASE7_TERM_CASES } = await import(pathToFileURL(casesPath).href)
const aMeaning = new Map<string, { ok: boolean; meaning: string }>()
for (const split of ['dev', 'final']) {
  const f = `${resultsDir}/qwen2.5-${split}-A.json`
  if (!existsSync(f)) continue
  for (const c of JSON.parse(readFileSync(f, 'utf8'))) for (const t of c.terms ?? []) aMeaning.set(`${c.id}|${t.term}`, { ok: !!t.meaningOk, meaning: t.meaning ?? '' })
}

const rows: any[] = []
for (const c of PHASE7_TERM_CASES) {
  for (const t of c.terms) {
    const acc = t.accept.map((s: string) => new RegExp(s))
    const rej = (t.reject ?? []).map((s: string) => new RegExp(s))
    const judge = (ja: string) => ({ ja, correct: acc.some((r: RegExp) => r.test(ja)), wrong: rej.some((r: RegExp) => r.test(ja)) })
    const jmC = variants(t.term).flatMap(v => jm.get(v) ?? [])
    const jmJa = [...new Set(jmC.flatMap(x => x.ja))]
    let wd: { cands: WdCand[]; searchHits: number; loose: string[]; error?: boolean } = { cands: [], searchHits: 0, loose: [] }
    try { wd = await wikidata(t.term) } catch (err) { console.error(String(err)); wd.error = true }
    const wdJa = [...new Set(wd.cands.flatMap(x => x.ja))]
    const a = aMeaning.get(`${c.id}|${t.term}`)
    rows.push({
      id: c.id, split: c.split, field: c.field, term: t.term, technical: t.technical,
      aOk: a?.ok ?? null, aMeaning: a?.meaning ?? null,
      jmdict: { found: jmC.length > 0, nCand: jmJa.length, candidates: jmJa.map(judge), fields: [...new Set(jmC.flatMap(x => x.fields))], senses: jmC.slice(0, 6).map(x => `${x.ja.join('/')} [${x.fields.join(',')}] ${x.senseGlosses}`) },
      wikidata: { error: !!wd.error, searchHits: wd.searchHits, loose: wd.loose, found: wd.cands.length > 0, items: wd.cands.length, nCand: wdJa.length, candidates: wdJa.map(judge), descs: wd.cands.slice(0, 8).map(x => `${x.id} ${x.ja[0] ?? '(no ja)'} — ${x.enDesc}`) },
    })
    await new Promise(res => setTimeout(res, 300))
  }
}

// ---------------------------------------------------------------- summary
const S = (rs: any[], src: 'jmdict' | 'wikidata' | 'either') => {
  const get = (r: any) => src === 'either' ? [...r.jmdict.candidates, ...r.wikidata.candidates] : r[src].candidates
  return {
    n: rs.length,
    found: rs.filter(r => get(r).length > 0).length,
    correctAmong: rs.filter(r => get(r).some((x: any) => x.correct)).length,
    wrongAmong: rs.filter(r => get(r).some((x: any) => x.wrong)).length,
    onlyCorrect: rs.filter(r => get(r).length > 0 && get(r).every((x: any) => x.correct)).length,
    ambiguous: rs.filter(r => get(r).length > 1 && get(r).some((x: any) => x.correct) && get(r).some((x: any) => !x.correct)).length,
  }
}
const groups: Record<string, any[]> = {
  all: rows,
  technical: rows.filter(r => r.technical),
  general: rows.filter(r => !r.technical),
  aFailedTechnical: rows.filter(r => r.technical && r.aOk === false),
}
const summary: any = { jmIndexMs, jmGlossKeys: jm.size }
for (const [g, rs] of Object.entries(groups)) summary[g] = { jmdict: S(rs, 'jmdict'), wikidata: S(rs, 'wikidata'), either: S(rs, 'either') }
writeFileSync(outPath, JSON.stringify({ summary, rows }, null, 1))
console.log(JSON.stringify(summary, null, 1))
console.log('wikidata errors:', rows.filter(r => r.wikidata.error).length)
for (const r of groups.aFailedTechnical) {
  const f = (xs: any[]) => xs.map(x => `${x.ja}${x.correct ? '✓' : ''}${x.wrong ? '✗' : ''}`).slice(0, 8).join(' ')
  console.log(`${r.id} ${r.term} | A:${r.aMeaning} | JM: ${f(r.jmdict.candidates)} | WD: ${f(r.wikidata.candidates)}`)
}
