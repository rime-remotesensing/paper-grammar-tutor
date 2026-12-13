/**
 * Phase 6 completion — the NDVI example in the real app: types English + LaTeX into the editor,
 * analyses it, and checks the Structure Tree on the normal screen and in Floating Analysis:
 * the formula that is the antecedent of the "where" clause is rendered (KaTeX) and underlined, no
 * LaTeX source is visible, pinning the row highlights the formula in the source sentence, and the
 * where clause (relative word, inline formulas) is there when expanded.
 *
 * node --no-warnings benchmark/phase6-eval/tree-math-check.ts --url <app> [--out <out.json>]
 *   Paths (safety-eval/browser/session.ts): the default output and the throw-away Chrome profile
 *   (--profile, removed at the end) go under PGT_BENCHMARK_TMP, else benchmark/results/; --chrome / PGT_CHROME.
 */
import { writeFileSync } from 'node:fs'
import { evaluate, newPage, PAGE_HELPERS } from '../safety-eval/browser/cdp.ts'
import { need, outputPath, startChrome } from '../safety-eval/browser/session.ts'

const url = need('url')
const out = outputPath('out', ['phase6-eval', 'tree-math-check.json'])
const port = 9334
const NDVI = 'The normalized difference vegetation index (NDVI) is calculated as\n\n$$\\mathrm{NDVI}=\\frac{\\rho_{\\mathrm{NIR}}-\\rho_{\\mathrm{Red}}}{\\rho_{\\mathrm{NIR}}+\\rho_{\\mathrm{Red}}}$$\n\nwhere $\\rho_{\\mathrm{NIR}}$ and $\\rho_{\\mathrm{Red}}$ represent the reflectance in the near-infrared and red bands, respectively.'

/** Checks run inside a document (the main one or the Floating Analysis window's). */
const CHECK = String.raw`async (doc) => {
  const tree = doc.querySelector('.structure-tree')
  if (!tree) return { error: 'no structure tree' }
  const visible = (el) => el ? el.innerText : ''
  const antecedent = tree.querySelector('.relative-antecedent')
  const row = antecedent && antecedent.closest('button')
  const r = {
    treeHasKatex: tree.querySelectorAll('.katex').length,
    antecedentRendered: !!(antecedent && antecedent.querySelector('.katex')),
    rawLatexInTree: /\\frac|\$\$/.test(visible(tree).replace(/\n/g, ' ')),
    mathErrors: tree.querySelectorAll('.math-error').length,
    rowText: row ? visible(row).replace(/\s+/g, ' ').slice(0, 80) : null,
  }
  // pin the row: the source sentence highlights it, formula rendered
  if (row) { row.click(); await __pgt.sleep(400) }
  const mark = doc.querySelector('mark.source-active-span')
  r.highlightPresent = !!mark
  r.pinnedMarks = [...doc.querySelectorAll('mark')].map((m) => ({ cls: m.className, text: visible(m).replace(/\s+/g, ' ').slice(0, 50), katex: !!m.querySelector('.katex') }))
  const sourceBox = mark && mark.parentElement
  r.highlightContext = sourceBox ? sourceBox.innerHTML.replace(/<span class="katex">[\s\S]*?<\/math><\/span>/g, '[KaTeX]').replace(/<span class="katex-html"[\s\S]*?(?=<\/span><\/span><\/mark>|<mark|$)/g, '').slice(0, 600) : null
  r.highlightHasKatex = r.pinnedMarks.some((m) => m.katex)
  r.rawLatexInHighlight = mark ? /\\frac|\$\$/.test(visible(mark)) : null
  if (row) { row.click(); await __pgt.sleep(200) }
  // expand the relative clause
  const toggle = [...tree.querySelectorAll('button.structure-tree-toggle')].find((b) => (b.getAttribute('aria-label') || '').startsWith('関係節'))
  if (toggle && toggle.getAttribute('aria-expanded') === 'false') { toggle.click(); await __pgt.sleep(300) }
  r.whereShown = [...tree.querySelectorAll('.structure-tree-text, .relative-marker')].some((e) => e.textContent.trim() === 'where' || e.textContent.trim().startsWith('where '))
  r.whereClauseText = [...tree.querySelectorAll('.structure-tree-text')].map((e) => visible(e)).join(' | ').includes('represent')
  r.katexAfterExpand = tree.querySelectorAll('.katex').length
  r.marks = [...doc.querySelectorAll("mark")].map((m) => ({ cls: m.className, text: visible(m).slice(0, 60), katex: !!m.querySelector(".katex") }))
  const whereButton = [...tree.querySelectorAll("button.structure-tree-node")].find((b) => visible(b).includes("represent"))
  r.whereRowClasses = whereButton ? [...whereButton.querySelectorAll("span")].map((s) => s.className).filter((c) => c && !c.startsWith("m") && !c.startsWith("katex") && !c.startsWith("v") && !c.startsWith("p") && !c.startsWith("s") ? true : c === "structure-tree-text" || c === "relative-marker" || c === "structure-tree-role").slice(0, 12) : null
  r.whereRowFirstText = whereButton ? visible(whereButton).slice(0, 40) : null
  r.rawLatexAfterExpand = /\\frac|\\rho|\$/.test(visible(tree))
  return r
}`

const chrome = await startChrome('phase6-tree-math', port)
const result: Record<string, unknown> = {}
try {
  const { cdp } = await newPage(port, url)
  await evaluate(cdp, PAGE_HELPERS)
  await evaluate(cdp, `__pgt.waitFor(() => __pgt.button('テキストを解析')).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('テキストを解析').click()`)
  await evaluate(cdp, `__pgt.waitFor(() => document.getElementById('sentence-input')).then(() => 0)`)
  await evaluate(cdp, `(() => { const t = document.getElementById('sentence-input'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, ${JSON.stringify(NDVI)}); t.dispatchEvent(new Event('input', { bubbles: true })); return 0 })()`)
  await evaluate(cdp, `__pgt.waitFor(() => { const b = __pgt.button('解析する'); return b && !b.disabled }).then(() => 0)`)
  await evaluate(cdp, `__pgt.button('解析する').click()`)
  await evaluate(cdp, `__pgt.waitFor(() => document.querySelector('.structure-tree .relative-antecedent, .structure-tree'), 120000).then(() => __pgt.sleep(1500)).then(() => 0)`)
  result.normal = await evaluate(cdp, `(${CHECK})(document)`)
  const r = await cdp.send('Runtime.evaluate', { expression: `(async () => { __pgt.button('フローティング表示').click(); await __pgt.sleep(1500); return !!documentPictureInPicture.window })()`, awaitPromise: true, returnByValue: true, userGesture: true })
  result.floatingOpened = r.result?.value === true
  if (result.floatingOpened) {
    await evaluate(cdp, `__pgt.waitFor(() => documentPictureInPicture.window.document.querySelector('.structure-tree'), 20000).then(() => __pgt.sleep(800)).then(() => 0)`)
    result.floating = await evaluate(cdp, `(${CHECK})(documentPictureInPicture.window.document)`)
  }
} finally {
  chrome.close()
}
writeFileSync(out, JSON.stringify(result, null, 1))
console.log(JSON.stringify(result, null, 1))
