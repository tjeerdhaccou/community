import { isIOS, isStandalone } from './push'

/**
 * Installeren als app (PWA). Chrome, Edge en Samsung Internet melden met
 * `beforeinstallprompt` dat installeren kan; dat event vangen we hier meteen
 * bij het laden op, zodat een knop het later kan gebruiken. Safari op iPhone
 * kent dat event niet: daar leggen we de stappen via Delen uit.
 */
let deferredPrompt = null
let installed = false
const listeners = new Set()

function notify() {
  for (const fn of listeners) {
    try { fn() } catch { /* een luisteraar mag de rest niet breken */ }
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Zonder preventDefault toont Chrome op Android zijn eigen balkje.
    e.preventDefault()
    deferredPrompt = e
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    installed = true
    notify()
  })
}

/** Luister naar veranderingen (installeren kan, is gelukt). Geeft de afmelder terug. */
export function onInstallChange(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/**
 * Wat kunnen we deze bezoeker aanbieden?
 *  - 'installed': draait al als app, of is zojuist geïnstalleerd
 *  - 'prompt':    de browser kan direct installeren (knop)
 *  - 'ios':       iPhone of iPad: uitleg via Delen → Zet op beginscherm
 *  - 'none':      deze browser biedt (nu) niets aan
 */
export function installState() {
  if (isStandalone() || installed) return 'installed'
  if (deferredPrompt) return 'prompt'
  if (isIOS()) return 'ios'
  return 'none'
}

/** Toont het installatievenster van de browser. Geeft true bij akkoord. */
export async function promptInstall() {
  if (!deferredPrompt) return false
  const prompt = deferredPrompt
  // Een prompt kan maar één keer gebruikt worden.
  deferredPrompt = null
  try {
    await prompt.prompt()
    const choice = await prompt.userChoice
    notify()
    return choice?.outcome === 'accepted'
  } catch {
    notify()
    return false
  }
}

/** Telefoon of tablet? De kaart op het dashboard tonen we alleen daar. */
export function isTouchDevice() {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(pointer: coarse)').matches || isIOS()
}
