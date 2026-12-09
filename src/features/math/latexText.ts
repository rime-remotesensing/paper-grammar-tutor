/**
 * Phase 6.2 — English text with LaTeX formulas: the one text format the English editor holds, the
 * preview renders, the analysis reads and every display shows.
 *
 *  - inline formula:  `$ ... $`
 *  - display formula: `$$ ... $$`
 *  - a literal dollar sign: `\$`
 *
 * The editor text is the authority: a formula the PDF extraction got wrong is corrected in the same
 * editor as a wrongly extracted word. A formula the recognition could not read is written as
 * `$\unrecognized{<the PDF's own text of it>}$` -- visible in the editor and flagged in the preview,
 * never dropped.
 */

export type MathTextSegment =
  | { kind: 'text'; text: string; start: number; end: number }
  | { kind: 'math'; display: boolean; latex: string; start: number; end: number }
  /** An opening `$` / `$$` without its closing delimiter: shown as text, flagged. */
  | { kind: 'unclosed'; text: string; start: number; end: number }

/** Segments of `text` in order; together they cover the whole text exactly once. */
export function parseMathText(text: string): MathTextSegment[] {
  const out: MathTextSegment[] = []
  let textStart = 0
  let i = 0
  const pushText = (end: number) => {
    if (end > textStart) out.push({ kind: 'text', text: text.slice(textStart, end), start: textStart, end })
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && text[i + 1] === '$') { i += 2; continue }
    if (ch !== '$') { i += 1; continue }
    const display = text[i + 1] === '$'
    const open = display ? 2 : 1
    const close = findClosing(text, i + open, display)
    if (close < 0) {
      pushText(i)
      out.push({ kind: 'unclosed', text: text.slice(i), start: i, end: text.length })
      return out
    }
    pushText(i)
    const end = close + open
    out.push({ kind: 'math', display, latex: text.slice(i + open, close), start: i, end })
    i = end
    textStart = end
  }
  pushText(text.length)
  return out
}

function findClosing(text: string, from: number, display: boolean): number {
  for (let j = from; j < text.length; j++) {
    if (text[j] === '\\') { j += 1; continue }
    if (text[j] !== '$') continue
    if (display) { if (text[j + 1] === '$') return j }
    else return j
  }
  return -1
}

/** True when `text` holds at least one formula delimiter (the preview is shown then). */
export function hasMath(text: string): boolean {
  return parseMathText(text).some((s) => s.kind !== 'text')
}

/** Character ranges of the formulas of `text` (delimiters included). */
export function mathRanges(text: string): Array<{ start: number; end: number; display: boolean }> {
  return parseMathText(text).flatMap((s) => (s.kind === 'math' ? [{ start: s.start, end: s.end, display: s.display }] : []))
}

const SPACED_LETTERS = /\\(operatorname|mathrm|mathbf|mathit|mathsf|textrm)\s*\{((?:[A-Za-z]\s+)+[A-Za-z])\}/g
const NAMED_OPERATORS = new Set(['log', 'ln', 'exp', 'sin', 'cos', 'tan', 'max', 'min', 'arg', 'det', 'lim', 'sup', 'inf', 'tanh', 'sinh', 'cosh', 'Pr', 'dim', 'ker', 'deg', 'gcd'])

/**
 * Recognised LaTeX made easier to read and edit, without changing what it renders: letters the
 * model spaced out inside a font / operator command joined ("\operatorname{s o f t m a x}" →
 * "\operatorname{softmax}"), a standard operator written as its command ("\operatorname{log}" →
 * "\log"), trailing spacing commands and whitespace removed.
 */
export function tidyRecognizedLatex(latex: string): string {
  return latex
    .replace(SPACED_LETTERS, (_m, cmd: string, letters: string) => `\\${cmd}{${letters.replace(/\s+/g, '')}}`)
    // A letter right after the command would make an undefined one ("\logp"), so keep a space.
    .replace(/\\operatorname\{([A-Za-z]+)\}(?=([A-Za-z])?)/g, (m, name: string, letter?: string) =>
      NAMED_OPERATORS.has(name) ? `\\${name}${letter ? ' ' : ''}` : m)
    .replace(/(?:\\[,;:!]|\\quad|\\qquad|~|\s)+$/g, '')
    .trim()
}

/** `$\unrecognized{...}$` for a formula the recognition could not read, keeping the PDF's own
 * text of it (escaped for a LaTeX text argument). */
export function unrecognizedFormula(sourceText: string): string {
  const escaped = sourceText
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\{}$&#%^_~]/g, (c) => ({ '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', $: '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '^': '\\^{}', _: '\\_', '~': '\\~{}' })[c]!)
  return `$\\unrecognized{${escaped}}$`
}

/** Macros the preview and every display render with. */
export const KATEX_MACROS: Record<string, string> = {
  '\\unrecognized': '\\htmlClass{math-unrecognized}{\\boxed{\\text{未認識: #1}}}',
}

/** A recognised formula as editor text: `$...$`, or `$$...$$` (with its equation number) for a
 * display formula. */
export function formulaAsEditorText(latex: string, display: boolean, tag?: string | null): string {
  const body = tidyRecognizedLatex(latex)
  return display ? `$$${body}${tag ? ` \\tag{${tag}}` : ''}$$` : `$${body}$`
}

/** Tidies the spacing the placeholder substitution leaves around formulas: no space before a
 * following punctuation mark, single spaces elsewhere. */
export function tidyFormulaSpacing(text: string): string {
  return text.replace(/(\$+)\s+([,.;:)\]])/g, '$1$2').replace(/[ \t]{2,}/g, ' ').trim()
}
