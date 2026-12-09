// usage: PGT_ROOT=<worktree> PGT_PORT=<port> PGT_SCRATCH=<scratch> [PGT_STANZA_TARGET=..] [PGT_STANZA_MODEL=..] [PGT_LAYOUT_TARGET=..] npx vite --config benchmark/phase6-eval/vite.measure.config.mjs
// Phase 6: as phase5-eval/vite.measure.config.mjs, plus PGT_LAYOUT_TARGET (a layout service of the code under test). Phase 5: as benchmark/safety-eval/browser/vite.measure.config.mjs, with the Stanza service of the
// condition (PGT_STANZA_TARGET, a comparison container of phase5-eval/service.sh) and the parser model
// the app expects (PGT_STANZA_MODEL; overrides STANZA_SYNTAX_MODEL when the worktree has it).
// Measurement-only dev server (NOT part of the product): serves a worktree's app on its own port,
// routes the Stanza service through a same-origin proxy (the service only allows the :5173 origin
// and that port is held by the Compose web container), so no browser security flag is needed.
// The worktree's src/config/settings.ts is swapped for a re-export that overrides only the Stanza URL.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'
import { realpathSync, writeFileSync } from 'node:fs'

const slash = (p) => p.split(path.sep).join('/').split(String.fromCharCode(92)).join('/')
const root = path.resolve(process.env.PGT_ROOT)
const port = Number(process.env.PGT_PORT)
const overrideName = 'settings-override-' + port + '.ts'
// the generated override file holds a machine-specific path: it is written to a scratch
// directory OUTSIDE the repository (PGT_SCRATCH, required), never next to this config
const scratch = process.env.PGT_SCRATCH ?? (() => { throw new Error('set PGT_SCRATCH to a scratch directory outside the repository') })()
const override = path.resolve(scratch, overrideName)
const settingsPath = slash(path.join(root, 'src', 'config', 'settings.ts'))
writeFileSync(override, 'export * from ' + JSON.stringify(settingsPath) + '\nexport const STANZA_SYNTAX_SERVICE_URL = "/stanza-proxy"\nexport const PYMUPDF_LAYOUT_SERVICE_URL = "/layout-proxy"\n' + (process.env.PGT_STANZA_MODEL ? 'export const STANZA_SYNTAX_MODEL = ' + JSON.stringify(process.env.PGT_STANZA_MODEL) + '\n' : ''))

export default defineConfig({
  root,
  plugins: [
    react(),
    {
      name: 'pgt-settings-override',
      enforce: 'pre',
      async resolveId(source, importer) {
        if (!importer || slash(importer).endsWith(overrideName)) return null
        if (!/config\/settings(\.ts)?$/.test(source)) return null
        const r = await this.resolve(source, importer, { skipSelf: true })
        if (r && slash(r.id).endsWith('/src/config/settings.ts')) return override
        return null
      },
    },
  ],
  server: {
    host: '127.0.0.1',
    port,
    strictPort: true,
    // node_modules may be a junction: allow its real location too (pdf.js worker is served from there)
    fs: { allow: [root, scratch, path.resolve(root, 'node_modules'), realpathSync(path.resolve(root, 'node_modules'))] },
    proxy: {
      '/layout-proxy': {
        target: process.env.PGT_LAYOUT_TARGET ?? 'http://127.0.0.1:8009',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/layout-proxy/, ''),
        configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
      },
      '/stanza-proxy': {
        target: process.env.PGT_STANZA_TARGET ?? 'http://127.0.0.1:8010',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/stanza-proxy/, ''),
        configure: (proxy) => proxy.on('proxyReq', (req) => req.removeHeader('origin')),
      },
    },
  },
})
