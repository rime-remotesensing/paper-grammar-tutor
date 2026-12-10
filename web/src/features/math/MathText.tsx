import { Fragment, useMemo } from 'react'
import { parseMathText } from './latexText'
import { renderLatex } from './renderLatex'

/** A display formula drawn inline (a Tree row, a skeleton cell) drops its equation number: \tag is
 * display-mode only in KaTeX, so "\tag{1}" made the whole formula fall back to its raw source. */
function inlineLatex(latex: string): string {
  return latex.replace(/\\tag\*?\s*\{[^{}]*\}/g, '')
}

function MathSpan({ latex, display, inlineDisplay }: { latex: string; display: boolean; inlineDisplay: boolean }) {
  const rendered = useMemo(
    () => renderLatex(display && inlineDisplay ? inlineLatex(latex) : latex, display && !inlineDisplay),
    [latex, display, inlineDisplay],
  )
  if (rendered.error !== null) {
    return (
      <span className="math-error" title={`数式を表示できません: ${rendered.error}`}>
        {display ? `$$${latex}$$` : `$${latex}$`}
      </span>
    )
  }
  return <span className={display && !inlineDisplay ? 'math-display' : 'math-inline'} dangerouslySetInnerHTML={{ __html: rendered.html }} />
}

/**
 * Text that may hold `$...$` / `$$...$$` formulas, with each formula rendered. `inlineDisplay`
 * renders display formulas inline too (a Tree row, a skeleton cell: one line of text).
 */
export function MathText({ text, inlineDisplay = false }: { text: string; inlineDisplay?: boolean }) {
  const segments = useMemo(() => parseMathText(text), [text])
  if (!segments.some((s) => s.kind === 'math')) return <>{text}</>
  return (
    <>
      {segments.map((s, i) => (
        <Fragment key={i}>
          {s.kind === 'math' ? <MathSpan latex={s.latex} display={s.display} inlineDisplay={inlineDisplay} /> : s.text}
        </Fragment>
      ))}
    </>
  )
}
