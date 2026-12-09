/**
 * Some models wrap JSON output in markdown code fences or add stray prose
 * even when instructed not to. This strips fences and takes the outermost
 * {...} block before handing the text to JSON.parse.
 */
export function extractJsonText(raw: string): string {
  const withoutFences = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim()

  const firstBrace = withoutFences.indexOf('{')
  const lastBrace = withoutFences.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace === -1 || lastBrace < firstBrace) {
    return withoutFences
  }
  return withoutFences.slice(firstBrace, lastBrace + 1)
}

export function tryParseJson(raw: string): { value: unknown } | { error: string } {
  const text = extractJsonText(raw)
  try {
    return { value: repairLatexEscapesDeep(JSON.parse(text) as unknown) }
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/** JSON escapes a model produces by writing LaTeX without doubling its backslash: "\\text" read as
 * TAB + "ext", "\\frac" as FORM FEED + "rac", "\\beta" as BACKSPACE + "eta", "\\rho" as CARRIAGE
 * RETURN + "ho", "\\nu" as NEWLINE + "u". */
const ESCAPED_COMMAND: Record<string, string> = { '\t': 't', '\f': 'f', '\b': 'b', '\r': 'r', '\n': 'n' }

/**
 * Phase 7 — inside `$...$` / `$$...$$` of a parsed LLM string, turns such a control character
 * followed by a letter back into the LaTeX command it was ("\\text", "\\frac" ...); text outside
 * mathematics is never touched (a real line break there stays one).
 */
export function repairLatexEscapes(text: string): string {
  if (!/[\t\f\b\r\n]/.test(text) || !text.includes('$')) return text
  return text.replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, (math) => math.replace(/[\t\f\b\r\n](?=[A-Za-z])/g, (c) => `\\${ESCAPED_COMMAND[c] ?? ''}`))
}

function repairLatexEscapesDeep(value: unknown): unknown {
  if (typeof value === 'string') return repairLatexEscapes(value)
  if (Array.isArray(value)) return value.map(repairLatexEscapesDeep)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, repairLatexEscapesDeep(v)]))
  return value
}
