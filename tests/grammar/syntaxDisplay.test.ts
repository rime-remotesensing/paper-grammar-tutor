import { describe, expect, it } from 'vitest'
import {
  buildDisplayedStructureTree,
  canShowIndependentReadingSupport,
  deriveSyntaxDisplayState,
  SYNTAX_DISPLAY_NOTICE,
} from '../../src/features/grammar/domain/syntaxDisplay.ts'
import type { SyntaxAuthorityMeta } from '../../src/features/grammar/domain/analyzeSentenceWithSyntaxAuthority.ts'

/**
 * Phase 1 display decisions extracted from AnalysisResultPanel.tsx (no jsdom in this codebase,
 * so component behaviour is verified through its pure presentation logic).
 */

const meta = (status: SyntaxAuthorityMeta['status']): SyntaxAuthorityMeta => ({
  source: status === 'service-unavailable' ? 'unavailable' : 'stanza',
  status,
  unavailableReason: status === 'ok' ? null : 'reason',
  rejectedElements: [],
})

const TOKENS = [
  { id: 1, text: 'It', lemma: 'it', upos: 'PRON', head: 2, deprel: 'nsubj', start: 0, end: 2 },
  { id: 2, text: 'works', lemma: 'work', upos: 'VERB', head: 0, deprel: 'root', start: 3, end: 8 },
  { id: 3, text: '.', lemma: '.', upos: 'PUNCT', head: 2, deprel: 'punct', start: 8, end: 9 },
]

describe('deriveSyntaxDisplayState', () => {
  it('maps every syntax status to its own display state; no state is derived from Qwen output', () => {
    expect(deriveSyntaxDisplayState(meta('ok'), false)).toBe('skeleton')
    expect(deriveSyntaxDisplayState(meta('ok'), true)).toBe('core-incomplete')
    expect(deriveSyntaxDisplayState(meta('no-main-predicate'), true)).toBe('no-main-predicate')
    expect(deriveSyntaxDisplayState(meta('service-unavailable'), true)).toBe('syntax-unavailable')
    expect(deriveSyntaxDisplayState(meta('validation-failed'), true)).toBe('validation-failed')
  })

  it('distinguishes "no main predicate" from a service failure in the user-facing notice', () => {
    expect(SYNTAX_DISPLAY_NOTICE['no-main-predicate']).not.toBe(SYNTAX_DISPLAY_NOTICE['syntax-unavailable'])
    expect(SYNTAX_DISPLAY_NOTICE['no-main-predicate']).toContain('文型は表示しません')
    expect(SYNTAX_DISPLAY_NOTICE['syntax-unavailable']).toContain('構文解析サービスを利用できない')
  })

  it('keeps syntax-independent reading support for every state except the unchanged core-incomplete case', () => {
    expect(canShowIndependentReadingSupport('skeleton')).toBe(true)
    expect(canShowIndependentReadingSupport('no-main-predicate')).toBe(true)
    expect(canShowIndependentReadingSupport('syntax-unavailable')).toBe(true)
    expect(canShowIndependentReadingSupport('validation-failed')).toBe(true)
    expect(canShowIndependentReadingSupport('core-incomplete')).toBe(false)
  })
})

describe('buildDisplayedStructureTree', () => {
  it('builds the Stanza Tree only when the syntax status is ok', () => {
    expect(buildDisplayedStructureTree('It works.', meta('ok'), TOKENS, null).nodes.length).toBeGreaterThan(0)
  })

  // Phase 2B: the result gained `skeletonMismatches` (Basic Skeleton / Tree consistency); without
  // a CSR the Tree policy itself is unchanged.
  it('shows no Tree at all for every non-ok status, even when tokens are present (no Qwen-syntax Tree)', () => {
    for (const status of ['no-main-predicate', 'service-unavailable', 'validation-failed'] as const) {
      expect(buildDisplayedStructureTree('It works.', meta(status), TOKENS, null)).toEqual({ nodes: [], rejected: [], skeletonMismatches: [] })
    }
    expect(buildDisplayedStructureTree('It works.', meta('ok'), null, null)).toEqual({ nodes: [], rejected: [], skeletonMismatches: [] })
  })
})
