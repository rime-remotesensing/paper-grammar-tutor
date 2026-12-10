import { Fragment, useMemo } from 'react'
import { parseMathText } from './latexText'
import { renderLatex } from './renderLatex'

/**
 * Phase 6.2 — the read-only preview under the English editor: the editor's text with every formula
 * rendered, updated as the text changes, for checking the PDF extraction and the formula
 * recognition against the paper. Shown only when the text holds a formula (plain English needs no
 * second copy). Formula errors and an unclosed `$` are listed; the editor text is never changed.
 */
export function MathPreview({ text }: { text: string }) {
  const segments = useMemo(() => parseMathText(text), [text])
  const rendered = useMemo(
    () => segments.map((s) => (s.kind === 'math' ? { segment: s, ...renderLatex(s.latex, s.display) } : { segment: s, html: '', error: null })),
    [segments],
  )
  if (!segments.some((s) => s.kind !== 'text')) return null
  const errors = rendered.filter((r) => r.error !== null)
  const unrecognized = segments.filter((s) => s.kind === 'math' && s.latex.includes('\\unrecognized')).length
  const unclosed = segments.some((s) => s.kind === 'unclosed')
  return (
    <section className="math-preview" aria-label="数式プレビュー（編集不可）">
      <p className="math-preview-heading">数式のプレビュー（編集不可。入力欄の変更がすぐに反映されます）</p>
      <div className="math-preview-body">
        {rendered.map((r, i) => {
          const s = r.segment
          if (s.kind === 'text') return <Fragment key={i}>{s.text}</Fragment>
          if (s.kind === 'unclosed') return <span key={i} className="math-error">{s.text}</span>
          if (r.error !== null) return <span key={i} className="math-error" title={r.error}>{s.display ? `$$${s.latex}$$` : `$${s.latex}$`}</span>
          return <span key={i} className={s.display ? 'math-display' : 'math-inline'} dangerouslySetInnerHTML={{ __html: r.html }} />
        })}
      </div>
      {(errors.length > 0 || unclosed || unrecognized > 0) && (
        <ul className="math-preview-notices" role="status">
          {unrecognized > 0 && <li>認識できなかった数式が {unrecognized} 件あります（「未認識」の箇所）。入力欄で LaTeX を入力して修正してください。</li>}
          {errors.map((r, i) => (
            <li key={i}>数式を表示できません: {r.error}</li>
          ))}
          {unclosed && <li>閉じていない $ があります。数式は $…$（独立した数式は $$…$$）で囲んでください。</li>}
        </ul>
      )}
    </section>
  )
}
