// Phone: a dimmed backdrop (modal, sheet) cannot reach the status bar strip,
// which iOS paints in the page colour, so it stayed a light bar above a grey
// page. While a backdrop is on screen, give html and theme-color the colour the
// page has under that backdrop; body keeps its own colour so the page itself
// does not get darker. Everything goes back when the last backdrop closes.
const BACKDROPS = '.modal-overlay, .notification-backdrop, .pub-modal-overlay, .cl-modal-backdrop'

const rgba = (c) => (c.match(/[\d.]+/g) || []).map(Number)

export function startStatusBarDimming() {
  if (typeof window === 'undefined' || !window.MutationObserver) return
  const phone = window.matchMedia('(max-width: 768px)')
  const html = document.documentElement
  const body = document.body
  let saved = null
  let queued = false

  function apply() {
    queued = false
    const el = phone.matches ? document.querySelector(BACKDROPS) : null
    if (!el) {
      if (saved) {
        html.style.backgroundColor = saved.html
        body.style.backgroundColor = saved.body
        if (saved.meta) saved.meta.content = saved.metaContent
        saved = null
      }
      return
    }
    if (saved) return
    const meta = document.querySelector('meta[name="theme-color"]')
    const bg = getComputedStyle(body).backgroundColor
    const [r = 255, g = 255, b = 255] = rgba(bg)
    const [or = 0, og = 0, ob = 0, oa = 1] = rgba(getComputedStyle(el).backgroundColor)
    // The backdrop fades in: use its final colour, not the first animation frame.
    const a = Math.max(oa, 0.4)
    const mix = (base, over) => Math.round(base * (1 - a) + over * a)
    const dim = `rgb(${mix(r, or)}, ${mix(g, og)}, ${mix(b, ob)})`
    saved = { html: html.style.backgroundColor, body: body.style.backgroundColor, meta, metaContent: meta?.content }
    body.style.backgroundColor = bg
    html.style.backgroundColor = dim
    if (meta) meta.content = dim
  }

  const schedule = () => { if (!queued) { queued = true; requestAnimationFrame(apply) } }
  new MutationObserver(schedule).observe(body, { childList: true, subtree: true })
  phone.addEventListener?.('change', schedule)
}
