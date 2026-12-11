import { useState } from 'react'
import { SAMPLE_SENTENCES } from '../domain/sampleSentences'

/** Number of examples a tall or narrow Text workspace shows before "すべて表示" (App.css). The
 * wide three-column workspace always lists them all. */
const COMPACT_COUNT = 8

/** Text mode's examples before the first analysis: one click puts a sentence in the editor. */
export function SampleSentenceList({ onSelect }: { onSelect: (text: string) => void }) {
  const [expanded, setExpanded] = useState(false)
  const hidden = SAMPLE_SENTENCES.length - COMPACT_COUNT
  return (
    <div className={`text-empty-samples${expanded ? ' is-expanded' : ''}`}>
      <h2 className="sample-list-heading">例文から始める</h2>
      <ul className="sample-list">
        {SAMPLE_SENTENCES.map((s, i) => (
          <li key={s.id} className={i >= COMPACT_COUNT ? 'is-extra' : undefined}>
            <button type="button" className="sample-list-item" onClick={() => onSelect(s.text)}>
              <span className="sample-list-text">{s.text}</span>
              <span className="sample-list-id">{s.id}</span>
            </button>
          </li>
        ))}
      </ul>
      {hidden > 0 && (
        <button type="button" className="is-quiet sample-list-more" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
          {expanded ? '例文を折りたたむ' : `すべての例文を表示（ほか ${hidden} 文）`}
        </button>
      )}
    </div>
  )
}
