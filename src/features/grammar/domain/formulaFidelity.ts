/**
 * Phase 7 — formulas in LLM free text exactly as the sentence writes them.
 *
 * The model copies an inline formula of the sentence but respells it: "\mathrm{NIR}" as
 * "\text{NIR}" or "\textrm{NIR}", or with other spacing. The rendering is the same, but the formula
 * is no longer the source's (and a repair request does not stop the model from doing it). A formula
 * of the output that is equal to a source formula once spacing and these spellings are normalised is
 * replaced by the source formula, character for character. Nothing else is touched: a formula with
 * different content stays as the model wrote it.
 */
const INLINE_FORMULA = /(?<!\$)\$(?!\$)[^$]+\$(?!\$)/g

function canonical(formula: string): string {
  return formula
    .replace(/\\(?:text|textrm|mathrm|rm)\s*\{/g, '\\mathrm{')
    .replace(/\\operatorname\s*\{/g, '\\mathrm{')
    .replace(/\s+/g, '')
}

/** `\( ... \)` / `\[ ... \]` (LaTeX's own delimiters, which the model sometimes switches to) as the
 * `$...$` / `$$...$$` the app renders and the sentence uses. */
function dollarDelimiters(text: string): string {
  return text
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, body: string) => `$$${body.trim()}$$`)
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, body: string) => `$${body.trim()}$`)
}

const DISPLAY_PLACEHOLDER = /\[EQUATION(?:_\d{1,3})?\]/g

/**
 * The model sometimes writes a displayed-equation placeholder ("[EQUATION_1]") that the sentence
 * does not contain in place of an INLINE formula. When the invented placeholders are exactly as many
 * as the inline formulas the text leaves out, they are those formulas, in order; otherwise the text
 * is left as it is (the translation repair asks for it again).
 */
export function restoreInventedPlaceholders(text: string, sentence: string): string {
  const invented = (text.match(DISPLAY_PLACEHOLDER) ?? []).filter((p) => !sentence.includes(p))
  if (invented.length === 0) return text
  const missing = (sentence.match(INLINE_FORMULA) ?? []).filter((f) => !text.includes(f))
  if (missing.length !== invented.length) return text
  let k = 0
  return text.replace(DISPLAY_PLACEHOLDER, (p) => (sentence.includes(p) ? p : missing[k++]!))
}

export function restoreSourceFormulas(text: string, sentence: string): string {
  if (/\\[([]/.test(text)) text = dollarDelimiters(text)
  if (!text.includes('$')) return text
  const sources = new Map<string, string>()
  for (const f of sentence.match(INLINE_FORMULA) ?? []) sources.set(canonical(f), f)
  if (sources.size === 0) return text
  return text.replace(INLINE_FORMULA, (f) => sources.get(canonical(f)) ?? f)
}
