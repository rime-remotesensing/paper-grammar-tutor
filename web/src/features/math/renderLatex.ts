import katex from 'katex'
import { KATEX_MACROS } from './latexText'

/**
 * Phase 6.2 — renders LaTeX with KaTeX (bundled locally: no CDN, no network). A formula that does
 * not parse is shown as its source with the error, never hidden or dropped.
 */
export function renderLatex(latex: string, display: boolean): { html: string; error: string | null } {
  try {
    const html = katex.renderToString(latex, {
      displayMode: display,
      throwOnError: true,
      strict: 'ignore',
      macros: { ...KATEX_MACROS },
      // only the class hook of \unrecognized; no URL / style commands
      trust: (context) => context.command === '\\htmlClass',
    })
    return { html, error: null }
  } catch (err) {
    return { html: '', error: err instanceof Error ? err.message.replace(/^KaTeX parse error:\s*/, '') : String(err) }
  }
}
