/**
 * Phase 7 — the learning support in the real app (normal screen and Floating Analysis): types a
 * sentence into the text-mode editor, analyses it and records what the reader sees -- vocabulary
 * cards (word, part of speech, meaning), the reference translation, 表現・語法, and the reading note
 * of a chosen Structure Tree row (pinned) -- and checks that no raw LaTeX is visible outside the
 * rendered formulas.
 *
 * node --no-warnings benchmark/phase7-eval/learning-check.ts --url <app> [--out <out.json>]
 *   Paths (safety-eval/browser/session.ts): the default output and the throw-away Chrome profile
 *   (--profile, removed at the end) go under PGT_BENCHMARK_TMP, else benchmark/results/; --chrome / PGT_CHROME.
 */
import { writeFileSync } from 'node:fs'
import { evaluate, newPage, PAGE_HELPERS } from '../safety-eval/browser/cdp.ts'
import { arg, need, outputPath, startChrome } from '../safety-eval/browser/session.ts'

const url = need('url')
const out = outputPath('out', ['phase7-eval', 'learning-check.json'])
const port = 9335

const CASES = [
  { id: 'associated-with', row: 'associated with burned area estimation', text: 'However, the uncertainty associated with burned area estimation remains large in tropical regions.' },
  { id: 'models-verb', row: 'the temporal dynamics', text: 'The proposed framework models the temporal dynamics of burned area using a recurrent network.' },
  { id: 'ndvi-math', row: 'where', text: 'The normalized difference vegetation index (NDVI) is calculated as\n\n$$\\mathrm{NDVI}=\\frac{\\rho_{\\mathrm{NIR}}-\\rho_{\\mathrm{Red}}}{\\rho_{\\mathrm{NIR}}+\\rho_{\\mathrm{Red}}}$$\n\nwhere $\\rho_{\\mathrm{NIR}}$ and $\\rho_{\\mathrm{Red}}$ represent the reflectance in the near-infrared and red bands, respectively.' },
  // Phase 7 final confirmation: the sentence of the user report, and the reported terms
  { id: 'although-short-lived', row: 'small and short-lived fires', text: 'Although biomass burning contributes substantially to global carbon emissions, small and short-lived fires are often overlooked because of the limited spatial and temporal resolution of satellite observations.' },
  { id: 'regret-bounded', row: 'Under mild assumptions', text: 'Under mild assumptions, the cumulative regret of the proposed algorithm is bounded by $O(\\sqrt{T})$.' },
].filter((c) => !arg('only') || arg('only')!.split(',').includes(c.id))

/** Reads one document (main or Floating Analysis window). */
const READ = String.raw`async (doc, rowText) => {
  const vis = (el) => (el ? el.innerText : '')
  const r = {}
  r.vocabulary = [...doc.querySelectorAll('.vocabulary-card-heading')].map((h) => vis(h.closest('li') ?? h.parentElement).replace(/\s+/g, ' ').trim()).slice(0, 12)
  const details = [...doc.querySelectorAll('details')].find((d) => vis(d.querySelector('summary')).includes('参考訳'))
  if (details && !details.open) { details.open = true; await __pgt.sleep(200) }
  r.translation = details ? vis(details).replace('参考訳（必要な場合のみ開く）', '').trim() : null
  r.expressions = vis(doc.querySelector('.expression-section')).replace(/\s+/g, ' ').trim().slice(0, 600)
  // Phase 7: the footer links (Built with PLaMo); the Floating Analysis window has no footer
  r.footerLinks = [...doc.querySelectorAll('.legal-links a')].map((a) => vis(a).trim() + ' -> ' + a.getAttribute('href'))
  const row = [...doc.querySelectorAll('button.structure-tree-node')].find((b) => vis(b).replace(/\s+/g, ' ').includes(rowText))
  if (row) {
    row.click()
    await __pgt.waitFor(() => !/解析中/.test(vis(doc.querySelector('.tree-reading-context'))), 60000).catch(() => 0)
    await __pgt.sleep(300)
  }
  r.rowFound = !!row
  r.readingNote = vis(doc.querySelector('.tree-reading-context')).replace(/\s+/g, ' ').trim().slice(0, 600)
  // the note paragraph as rendered (formulas shortened to [K]) -- shows whether MathText rendered it
  const noteP = doc.querySelector('.tree-reading-context li.is-active p:not(.card-title)')
  r.noteHtml = noteP ? noteP.innerHTML.replace(/<span class="katex">[\s\S]*?<\/math><\/span>/g, '[K]').slice(0, 900) : null
  // the text prop React passed to the note's MathText (via the element's fiber)
  if (noteP) {
    const key = Object.keys(noteP).find((k) => k.startsWith('__reactFiber'))
    let fiber = key ? noteP[key] : null
    while (fiber && !(fiber.memoizedProps && typeof fiber.memoizedProps.text === 'string')) fiber = fiber.child
    r.noteProp = fiber ? JSON.stringify(fiber.memoizedProps.text).slice(0, 400) : null
    const own = key ? noteP[key] : null
    r.noteFiber = own ? { keyFound: true, childrenType: typeof own.memoizedProps?.children, childType: own.child ? String(own.child.type?.name ?? own.child.type ?? own.child.tag) : null } : { keyFound: false, keys: Object.keys(noteP).slice(0, 5) }
  }
  const card = doc.querySelector('.tree-reading-context')
  r.cardHtml = card ? card.outerHTML.replace(/<span class="katex">[\s\S]*?<\/math><\/span>/g, '[K]').replace(/<span class="katex-html"[\s\S]*?<\/span><\/span><\/span>/g, '[H]').slice(0, 1500) : null
  // LaTeX source visible outside rendered formulas (KaTeX keeps its source only in MathML)
  const withoutFormulas = (el) => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.katex, textarea, .math-preview').forEach((e) => e.remove()); return (c.textContent ?? '').replace(/\n/g, ' ') }
  r.rawLatexInNote = /\\(?:frac|mathrm|rho|text)\b|\$/.test(withoutFormulas(doc.querySelector('.tree-reading-context')))
  if (row) { row.click(); await __pgt.sleep(200) }
  const text = withoutFormulas(doc.body)
  r.rawLatexVisible = /\\(?:frac|mathrm|rho|text)\b|\$\$/.test(text)
  r.chineseVisible = /[们这说为个对发关实没进还样产级处该吗烧积测图层维计获导输结构统给经网络设备读问题选择识训练线东头种间显质气热极杂简节边缘损误范围类归预报历书无带运场压优势认证标准确验较传织仅虽亿侧轴谱频动过语词现强变单复从时态谓宾达术应门车长汉义习]/.test(text)
  return r
}`

const chrome = await startChrome('phase7-learning-check', port)
const results: unknown[] = []
try {
  for (const c of CASES) {
    const { cdp } = await newPage(port, url)
    await evaluate(cdp, PAGE_HELPERS)
    await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('テキストを解析')).then(() => 0)`)
    await evaluate(cdp, `__pgt.button('テキストを解析').click()`)
    await evaluate(cdp, `__pgt.waitFor(() => document.getElementById('sentence-input')).then(() => 0)`)
    await evaluate(cdp, `(() => { const t = document.getElementById('sentence-input'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(c.text)}); t.dispatchEvent(new Event('input', { bubbles: true })); return 0 })()`)
    await evaluate(cdp, `__pgt.waitFor(() => { const b = __pgt.button('解析する'); return b && !b.disabled }).then(() => 0)`)
    const t0 = Date.now()
    await evaluate(cdp, `__pgt.button('解析する').click()`)
    // learning support ready: vocabulary cards and a settled 表現・語法 section
    await evaluate(cdp, `__pgt.waitFor(() => document.querySelector('.vocabulary-card-heading') && !/生成中|解析中/.test(document.querySelector('.expression-section')?.innerText ?? '解析中') && document.querySelector('.structure-tree'), 120000).then(() => __pgt.sleep(800)).then(() => 0)`)
    const readyMs = Date.now() - t0
    const normal = await evaluate(cdp, `(${READ})(document, ${JSON.stringify(c.row)})`)
    const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(1500); return !!documentPictureInPicture.window })()`, awaitPromise: true, returnByValue: true, userGesture: true })
    let floating = null
    if (r.result?.value === true) {
      await evaluate(cdp, `__pgt.waitFor(() => documentPictureInPicture.window.document.querySelector('.structure-tree'), 20000).then(() => __pgt.sleep(800)).then(() => 0)`)
      floating = await evaluate(cdp, `(${READ})(documentPictureInPicture.window.document, ${JSON.stringify(c.row)})`)
    }
    results.push({ id: c.id, readyMs, normal, floating })
    console.log(c.id, readyMs, 'ms')
  }
} finally {
  chrome.close()
}
writeFileSync(out, JSON.stringify(results, null, 1))
