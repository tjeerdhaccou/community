import { getSignedUrl } from './storage'
import { loadPdfjs } from './pdfjs'
import { logger } from './logger'

// The first page of a PDF as a small picture, for lists of documents.
// Rendered in the browser, at most two at a time, and kept for as long as the
// app stays open. Only the parts of the file that page one needs are fetched
// (range requests), so a large drawing does not get downloaded for its preview.

const WIDTH = 360
const MAX_BYTES = 40 * 1024 * 1024
const cache = new Map() // storage path -> Promise<string | null>
const queue = []
let active = 0

function pump() {
  while (active < 2 && queue.length) {
    active++
    queue.shift()().finally(() => { active--; pump() })
  }
}

async function render(path) {
  const url = await getSignedUrl(path, { expiresIn: 300 })
  if (!url) return null
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument({ url, disableAutoFetch: true, disableStream: true, rangeChunkSize: 65536 })
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: WIDTH / base.width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff' // allow-hex: paper behind a transparent PDF page
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    return canvas.toDataURL('image/jpeg', 0.72)
  } finally {
    task.destroy()
  }
}

/** Resolves to a data URL, or null when there is no preview (the icon stays). */
export function pdfThumb(path, fileSize = 0) {
  if (!path || fileSize > MAX_BYTES) return Promise.resolve(null)
  if (!cache.has(path)) {
    cache.set(path, new Promise((resolve) => {
      queue.push(() => render(path).then(resolve, (err) => { logger.error('pdfThumb', err); resolve(null) }))
      pump()
    }))
  }
  return cache.get(path)
}
