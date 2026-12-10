import type { HealthStatus } from '../llm/types'

interface ConnectionStatusProps {
  status: HealthStatus | null
  checking: boolean
  baseUrl: string
  onRefresh: () => void
}

export function ConnectionStatus({ status, checking, baseUrl, onRefresh }: ConnectionStatusProps) {
  const state = checking ? 'checking' : status?.ok ? 'ok' : 'error'
  const label = checking
    ? '接続確認中…'
    : status?.ok
      ? `接続済み (${baseUrl})`
      : `未接続: ${status?.message ?? '不明なエラー'}`

  return (
    <div className={`connection-status is-${state}`}>
      <span className="status-dot" aria-hidden="true" />
      <span className="connection-status-label" role="status">{label}</span>
      <button type="button" onClick={onRefresh} disabled={checking}>
        再確認
      </button>
    </div>
  )
}
