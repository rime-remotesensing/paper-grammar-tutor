import { useState } from 'react'
import { SAMPLE_SENTENCES } from '../domain/sampleSentences'
import { MathPreview } from '../../math/MathPreview'
import { MathText } from '../../math/MathText'

// Phase 2C: 'parsing' = the syntax track is pending (the only phase that blocks the button);
// the LLM phases are kept for older callers but App.tsx no longer reports them here -- LLM
// progress is shown in each result area instead.
export type AnalyzePhase = 'idle' | 'parsing' | 'analyzing' | 'confirmingCore' | 'repairingSubjectVerb' | 'verifyingComplement'

interface SentenceInputPanelProps {
  sentence: string
  onChange: (sentence: string) => void
  onAnalyze: () => void
  /** Prototype 2.4B item 4/44: explicit escape hatch for a failed/unwanted PDF selection —
   * empties the sentence and any selection/OCR provenance tied to it. Never disabled (even
   * an already-empty sentence is harmless to "clear" again). */
  onClear: () => void
  /** 'analyzing' covers the main GrammarAnalysis call; 'confirmingCore' covers the
   * existing forced-core recovery sub-step (Prototype 2.2); 'repairingSubjectVerb' covers
   * the Focused Subject-Verb Repair sub-step (Prototype 2.3L, only for a
   * SUBJECT_VERB_OVERLAP core); 'verifyingComplement' covers the focused complement
   * verifier sub-step (Prototype 2.3I) — each reached only for its specific failure
   * shape, invisible to the user as a separate action. All four share the same
   * user-facing label; the distinct phase values exist only for internal state clarity. */
  phase: AnalyzePhase
  canAnalyze: boolean
  /** Overrides the textarea placeholder (e.g. Text mode's own guidance copy). Defaults to
   * the PDF-mode example sentence. */
  placeholder?: string
  /** Overrides only the 'idle'-phase button label (e.g. Text mode's "解析する" vs. PDF
   * mode's "骨格を見る") -- every other phase label stays shared, since those describe the
   * same underlying pipeline step regardless of input source. */
  idleLabel?: string
  /** Visible rows of the editor (PDF mode keeps it short: the selection is usually one sentence). */
  rows?: number
  /** A short note shown under the controls (e.g. Text mode's one-sentence scope). */
  hint?: string
  /** True while the editor text is the sentence of the shown analysis: the editor then folds to a
   * one-line summary (the analysis repeats the sentence in full) until "編集" is pressed. The
   * textarea stays mounted, only hidden. */
  analyzed?: boolean
  /** Whether the folded editor repeats the sentence on one line. Text mode's workspace shows the
   * analyzed sentence in full right below it, so there it folds to the label row only. */
  foldedSummary?: boolean
}


const PHASE_LABEL: Record<AnalyzePhase, string> = {
  idle: '骨格を見る',
  parsing: '構文を解析中…',
  analyzing: '解析中…',
  confirmingCore: '文の骨格を確認中…',
  repairingSubjectVerb: '文の骨格を確認中…',
  verifyingComplement: '文の骨格を確認中…',
}

export function SentenceInputPanel({
  sentence,
  onChange,
  onAnalyze,
  onClear,
  phase,
  canAnalyze,
  placeholder = '例: The results obtained in the previous experiment indicate that the proposed method is effective.',
  idleLabel = PHASE_LABEL.idle,
  rows = 5,
  hint,
  analyzed = false,
  foldedSummary = true,
}: SentenceInputPanelProps) {
  const buttonLabel = phase === 'idle' ? idleLabel : PHASE_LABEL[phase]
  // the analyzed sentence the reader chose to edit again (folding resumes on the next analysis)
  const [editing, setEditing] = useState<string | null>(null)
  const folded = analyzed && editing !== sentence
  return (
    <div className={`sentence-input-panel${folded ? ' is-folded' : ''}`}>
      <div className="sentence-input-label">
        <label htmlFor="sentence-input">{folded ? '解析中の英文' : '英文'}</label>
        {folded ? (
          <button type="button" className="is-quiet sentence-edit-button" onClick={() => setEditing(sentence)}>
            編集
          </button>
        ) : (
          <span className="sentence-input-syntax">数式は $…$、独立した数式は $$…$$</span>
        )}
      </div>
      {/* formulas rendered like everywhere else in the analysis: no raw LaTeX in the summary */}
      {folded && foldedSummary && <p className="sentence-input-summary"><MathText text={sentence} inlineDisplay /></p>}
      <textarea
        id="sentence-input"
        rows={rows}
        spellCheck={false}
        hidden={folded}
        value={sentence}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {/* Phase 6.2: English + LaTeX in one editor; the rendered, read-only preview right below */}
      {!folded && <MathPreview text={sentence} />}
      <div className="sentence-input-controls">
        <button
          type="button"
          className="is-primary"
          onClick={() => {
            setEditing(null)
            onAnalyze()
          }}
          disabled={!canAnalyze || phase !== 'idle'}
        >
          {buttonLabel}
        </button>
        <button type="button" className="is-quiet" onClick={onClear} disabled={phase !== 'idle'}>
          クリア
        </button>
        <select
          className="sample-select"
          aria-label="評価文から選択"
          value=""
          onChange={(e) => {
            const found = SAMPLE_SENTENCES.find((s) => s.id === e.target.value)
            if (found) onChange(found.text)
          }}
        >
          <option value="">評価文から選択…</option>
          {SAMPLE_SENTENCES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.id}: {s.text.length > 60 ? `${s.text.slice(0, 60)}…` : s.text}
            </option>
          ))}
        </select>
      </div>
      {hint && <p className="sentence-input-hint">{hint}</p>}
    </div>
  )
}
