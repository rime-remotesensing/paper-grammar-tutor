import { useEffect, useRef, type ReactNode } from 'react'
import type { HealthStatus } from '../llm/types'

interface ConnectionMenuProps {
  health: HealthStatus | null
  checking: boolean
  selectedModel: string | null
  /** A model-size advisory (getModelSizeAdvisory), shown as a warning state on the button. */
  advisory: string | null
  /** The settings shown in the panel: Ollama URL, connection status, model selection. */
  children: ReactNode
}

/**
 * The connection / model settings as one compact status button in the top bar: a dot (checking /
 * connected / not connected) and the selected model, opening a panel with every setting. The
 * panel is a native <details>, so its contents (including #model-select) stay in the DOM while it
 * is closed; it closes on Escape and on a click outside it.
 */
export function ConnectionMenu({ health, checking, selectedModel, advisory, children }: ConnectionMenuProps) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const el = ref.current
      if (el?.open && e.target instanceof Node && !el.contains(e.target)) el.open = false
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const el = ref.current
      if (e.key === 'Escape' && el?.open) {
        el.open = false
        el.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [])

  const state = checking ? 'checking' : health?.ok ? (advisory ? 'warning' : 'ok') : 'error'
  const label = checking ? '接続を確認中…' : health?.ok ? (selectedModel ?? 'モデル未選択') : 'Ollama に未接続'
  return (
    <details className="connection-menu" ref={ref}>
      <summary className={`connection-chip is-${state}`} title="接続とモデルの設定">
        <span className="status-dot" aria-hidden="true" />
        <span className="connection-chip-label">{label}</span>
        <svg className="chip-caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </summary>
      <div className="connection-panel">
        <p className="connection-panel-title">接続とモデル</p>
        {children}
        {advisory && <p className="model-advisory" role="note">{advisory}</p>}
      </div>
    </details>
  )
}
