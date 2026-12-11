import { isProjectDomain } from './subdomain'

/**
 * Op het eigen adres van een project (<slug>.buuur.nl) heet de geïnstalleerde
 * app naar het project en krijgt het icoon de kleur van het project. Het
 * manifest komt dan van /api/manifest (Android, desktop); iOS leest de naam en
 * het icoon uit de meta-tags op het moment dat je hem op je beginscherm zet.
 *
 * Op buuur.nl zelf (paden /p/<slug>) delen alle projecten één adres en dus één
 * app: daar blijft het gewoon 'buuur'.
 */
const DEFAULT_COLOR = '0200ff'
const B_PATH = 'M82.53,69.9c-.4-11.59-8.16-16.85-18.81-16.85-2.04,0-3.96.19-5.76.58V20.51s0-.03,0-.05c0-3.62-2.93-6.55-6.55-6.55s-6.55,2.93-6.55,6.55c0,.02,0,.03,0,.05v75.25c0,12.25,7.92,17.77,18.85,17.77s18.85-5.52,18.85-17.77v-25.86h-.04ZM69.47,95.3c0,4.44-2.28,6.84-5.81,6.84s-5.7-2.39-5.7-6.84v-24.09c.03-4.4,2.3-6.77,5.81-6.77s5.7,2.39,5.7,6.84v20.44h0v3.59Z'

function hexColor(value) {
  if (typeof value !== 'string') return ''
  const hex = value.trim().replace(/^#/, '').toLowerCase()
  return /^[0-9a-f]{6}$/.test(hex) ? hex : ''
}

/** Het buuur-icoon als png in een kleur, voor het beginscherm van iOS. */
function touchIcon(hex) {
  try {
    const size = 180
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx || typeof Path2D === 'undefined') return null
    ctx.fillStyle = `#${hex}`
    ctx.fillRect(0, 0, size, size)
    ctx.scale(size / 127.44, size / 127.44)
    ctx.fillStyle = '#fff'
    ctx.fill(new Path2D(B_PATH), 'evenodd')
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

export function applyAppIdentity(project) {
  if (typeof document === 'undefined' || !project?.name || !isProjectDomain()) return
  try {
    const name = String(project.name).trim().slice(0, 60)
    if (!name) return
    const color = hexColor(project.app_accent_color)

    const params = new URLSearchParams({ name })
    if (color) params.set('color', color)
    const manifest = document.querySelector('link[rel="manifest"]')
    const href = `/api/manifest?${params.toString()}`
    if (manifest && manifest.getAttribute('href') !== href) manifest.setAttribute('href', href)

    const title = document.querySelector('meta[name="apple-mobile-web-app-title"]')
    if (title) title.setAttribute('content', name)

    if (color && color !== DEFAULT_COLOR) {
      const icon = touchIcon(color)
      const link = document.querySelector('link[rel="apple-touch-icon"]')
      if (icon && link) link.setAttribute('href', icon)
    }
  } catch { /* de standaardnaam en het standaardicoon blijven dan staan */ }
}
