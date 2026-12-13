import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { startStatusBarDimming } from './lib/dimStatusBar'
import './styles/clean-tokens.css'
import './styles/clean-components.css'
import './styles/fonts/fontawesome.min.css'
import './index.css'
import './styles/fris.css'
import './styles/decisions.css'
import './styles/documents.css'
import { registerServiceWorker } from './lib/push'
// Vangt `beforeinstallprompt` op voordat React rendert (zie src/lib/install.js).
import './lib/install'

// PWA: service worker voor Web Push (zie public/sw.js — géén asset-caching).
if (import.meta.env.PROD) registerServiceWorker()

startStatusBarDimming()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
