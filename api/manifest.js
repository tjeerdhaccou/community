// Web app manifest per project. Elk project heeft zijn eigen adres
// (<slug>.buuur.nl) en wordt dus als eigen app geïnstalleerd; met de naam van
// het project op het beginscherm houd je ze uit elkaar. De app zet de link
// naar dit adres zodra het project bekend is (src/lib/appIdentity.js); zonder
// parameters is dit hetzelfde manifest als public/manifest.webmanifest.
//
// Bewust zonder database: naam en kleur komen uit de query en worden hier
// alleen opgeschoond. Het manifest geldt alleen voor het adres dat het opvraagt.

const DEFAULT_COLOR = '0200ff'

function cleanName(value) {
  if (typeof value !== 'string') return ''
  // Geen stuurtekens, geen eindeloze namen.
  return value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 60)
}

function cleanLogoPath(value) {
  if (typeof value !== 'string') return ''
  return /^[A-Za-z0-9._\-/]+$/.test(value) && !value.includes('..') && value.length <= 300 ? value : ''
}

function cleanColor(value) {
  if (typeof value !== 'string') return ''
  const hex = value.replace(/^#/, '').toLowerCase()
  return /^[0-9a-f]{6}$/.test(hex) ? hex : ''
}

export default function handler(req, res) {
  const name = cleanName(req.query?.name) || 'buuur'
  const color = cleanColor(req.query?.color)
  const logo = cleanLogoPath(req.query?.logo)
  const shortName = name.length > 12 ? name.slice(0, 12).trim() : name

  const icons = [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: '/icon-192-maskable.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
    { src: '/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ]
  // In de kleur van het project waar de browser een svg-icoon aankan; de
  // png's hierboven blijven de terugval. Met een logo het logo van het project.
  if (logo) {
    icons.unshift({ src: `/api/icon?logo=${encodeURIComponent(logo)}`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' })
  } else if (color && color !== DEFAULT_COLOR) {
    icons.unshift({ src: `/api/icon?color=${color}`, sizes: 'any', type: 'image/svg+xml', purpose: 'any' })
  }

  const manifest = {
    id: '/',
    name,
    short_name: shortName,
    description: 'Jouw wooncommunity: chat, nieuws, documenten en events van je project.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F3F1ED',
    theme_color: '#4A90D9',
    lang: 'nl',
    icons,
  }

  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
  res.setHeader('Cache-Control', 'public, max-age=3600')
  res.status(200).send(JSON.stringify(manifest))
}
