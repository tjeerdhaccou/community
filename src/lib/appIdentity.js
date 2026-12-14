import { isProjectDomain } from './subdomain'

/**
 * Op het eigen adres van een project (<slug>.buuur.nl) heet de geïnstalleerde
 * app naar het project. Het icoon is het logo van het project op wit; zonder
 * logo de b van buuur in de kleur van het project. Het
 * manifest komt dan van /api/manifest (Android, desktop); iOS leest de naam en
 * het icoon uit de meta-tags op het moment dat je hem op je beginscherm zet.
 *
 * Op buuur.nl zelf (paden /p/<slug>) delen alle projecten één adres en dus één
 * app: daar blijft het gewoon 'buuur'.
 */
const DEFAULT_COLOR = '0200ff'
const B_PATH = 'M82.53,69.9c-.4-11.59-8.16-16.85-18.81-16.85-2.04,0-3.96.19-5.76.58V20.51s0-.03,0-.05c0-3.62-2.93-6.55-6.55-6.55s-6.55,2.93-6.55,6.55c0,.02,0,.03,0,.05v75.25c0,12.25,7.92,17.77,18.85,17.77s18.85-5.52,18.85-17.77v-25.86h-.04ZM69.47,95.3c0,4.44-2.28,6.84-5.81,6.84s-5.7-2.39-5.7-6.84v-24.09c.03-4.4,2.3-6.77,5.81-6.77s5.7,2.39,5.7,6.84v20.44h0v3.59Z'

const STORAGE_PUBLIC = 'https://czgsqmbejsmcjusigwhp.supabase.co/storage/v1/object/public/'

/** Het pad van het logo in de publieke opslag, of '' als het daar niet staat. */
export function logoPath(url) {
  if (typeof url !== 'string' || !url.startsWith(STORAGE_PUBLIC)) return ''
  const path = url.slice(STORAGE_PUBLIC.length).split('?')[0]
  return /^[A-Za-z0-9._\-/]+$/.test(path) && !path.includes('..') ? path : ''
}

/** Het logo als vierkante png op wit, voor het beginscherm van iOS. */
function logoTouchIcon(path) {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const size = 180
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx || !img.naturalWidth || !img.naturalHeight) return resolve(null)
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, size, size)
        // Ruimte rondom, zodat de afgeronde hoeken van iOS niets afsnijden.
        const box = size * 0.72
        const scale = Math.min(box / img.naturalWidth, box / img.naturalHeight)
        const w = img.naturalWidth * scale
        const h = img.naturalHeight * scale
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h)
        resolve(canvas.toDataURL('image/png'))
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = STORAGE_PUBLIC + path
  })
}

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

    const logo = logoPath(project.logo_url)
    const params = new URLSearchParams({ name })
    if (color) params.set('color', color)
    if (logo) params.set('logo', logo)
    const manifest = document.querySelector('link[rel="manifest"]')
    const href = `/api/manifest?${params.toString()}`
    if (manifest && manifest.getAttribute('href') !== href) manifest.setAttribute('href', href)

    const title = document.querySelector('meta[name="apple-mobile-web-app-title"]')
    if (title) title.setAttribute('content', name)

    const link = document.querySelector('link[rel="apple-touch-icon"]')
    const colorIcon = () => {
      if (!color || color === DEFAULT_COLOR) return
      const icon = touchIcon(color)
      if (icon && link) link.setAttribute('href', icon)
    }
    if (logo) {
      logoTouchIcon(logo).then((icon) => {
        if (icon && link) link.setAttribute('href', icon)
        else colorIcon()
      })
    } else {
      colorIcon()
    }
  } catch { /* de standaardnaam en het standaardicoon blijven dan staan */ }
}
