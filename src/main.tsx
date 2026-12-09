import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Phase 6.2: KaTeX's own stylesheet and fonts, bundled (no CDN)
import 'katex/dist/katex.min.css'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
