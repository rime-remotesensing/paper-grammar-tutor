/**
 * Preload for the Node evaluation runners (node --import): sends the product's fixed local service
 * URLs (web/src/config/settings.ts: 127.0.0.1:8008 / 8009 / 8010, localhost:11434 / 11436) to the ports
 * of another stack, such as a CPU-mode stack started beside the product on other ports.
 *
 * PGT_PORT_MAP="8010=18010,11434=21434,11436=21436" node --import ./benchmark/cpu-mode-eval/port-map.ts ...
 */
const map = new Map(
  (process.env.PGT_PORT_MAP ?? '').split(',').filter(Boolean).map((pair) => pair.split('=') as [string, string]),
)
const original = globalThis.fetch
globalThis.fetch = (input: string | URL | Request, init?: RequestInit) => {
  const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const url = new URL(raw)
  const port = map.get(url.port)
  if (port && (url.hostname === '127.0.0.1' || url.hostname === 'localhost')) {
    url.port = port
    return original(input instanceof Request ? new Request(url, input) : url, init)
  }
  return original(input, init)
}
