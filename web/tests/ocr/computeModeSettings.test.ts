import { afterEach, describe, expect, it, vi } from 'vitest'

/**
 * CPU mode (compose.cpu.yaml builds the web image with VITE_PGT_COMPUTE_MODE=cpu): the app waits longer
 * for the CPU inference and accepts only the CPU OCR service. Without the variable, every GPU-mode value
 * stays as it was.
 */
async function settingsWith(mode: string | undefined) {
  vi.resetModules()
  if (mode === undefined) vi.unstubAllEnvs()
  else vi.stubEnv('VITE_PGT_COMPUTE_MODE', mode)
  return import('../../src/config/settings.ts')
}

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('compute mode settings', () => {
  it('defaults to the GPU mode with the GPU waits unchanged', async () => {
    const s = await settingsWith(undefined)
    expect(s.COMPUTE_MODE).toBe('gpu')
    expect({
      generate: s.GENERATE_TIMEOUT_MS,
      ocrPage: s.PADDLE_OCR_TIMEOUT_MS,
      ocrLines: s.PADDLE_LINES_TIMEOUT_MS,
      selection: s.PYMUPDF_SELECTION_TIMEOUT_MS,
      formula: s.PYMUPDF_FORMULA_TIMEOUT_MS,
      translation: s.TRANSLATION_TIMEOUT_MS,
      stanza: s.STANZA_SYNTAX_ANALYZE_TIMEOUT_MS,
    }).toEqual({ generate: 120_000, ocrPage: 10_000, ocrLines: 10_000, selection: 5_000, formula: 180_000, translation: 30_000, stanza: 15_000 })
  })

  it('treats any value other than "cpu" as the GPU mode', async () => {
    expect((await settingsWith('gpu')).COMPUTE_MODE).toBe('gpu')
    expect((await settingsWith('CPU ')).COMPUTE_MODE).toBe('gpu')
  })

  it('waits longer in the CPU mode, without changing the models or their settings', async () => {
    const gpu = await settingsWith(undefined)
    const cpu = await settingsWith('cpu')
    expect(cpu.COMPUTE_MODE).toBe('cpu')
    for (const name of ['GENERATE_TIMEOUT_MS', 'PADDLE_OCR_TIMEOUT_MS', 'PADDLE_LINES_TIMEOUT_MS', 'PYMUPDF_SELECTION_TIMEOUT_MS', 'PYMUPDF_FORMULA_TIMEOUT_MS', 'TRANSLATION_TIMEOUT_MS', 'STANZA_SYNTAX_ANALYZE_TIMEOUT_MS'] as const) {
      expect(cpu[name], name).toBeGreaterThan(gpu[name])
    }
    for (const name of ['PREFERRED_OLLAMA_MODEL', 'TRANSLATION_MODEL', 'STANZA_SYNTAX_MODEL', 'LLM_CONTEXT_TOKENS', 'DEFAULT_TEMPERATURE', 'OLLAMA_KEEP_ALIVE', 'TRANSLATION_KEEP_ALIVE', 'TRANSLATION_CPU_THREADS', 'PADDLE_HIGH_RES_SCALE', 'OCR_RENDER_SCALE'] as const) {
      expect(cpu[name], name).toEqual(gpu[name])
    }
  })
})
