import { useEffect } from 'react'

// iOS lays the keyboard over the page instead of shrinking it, and inside a
// fixed sheet (every modal on a phone) it does not scroll the focused field
// into view. This watches the visible part of the screen (visualViewport) and,
// while a text field has focus, scrolls its nearest scroller so the field sits
// above the keyboard. When the scroller is already at its end (the field is
// near the bottom of a sheet), it adds room at the bottom first, and removes
// that room again when the keyboard closes.
// Chat and search follow the keyboard themselves and are left alone.

const MARGIN = 16
const TEXT_INPUTS = /^(text|search|email|url|tel|password|number|date|time|datetime-local|month|week)$/

function isTextField(el) {
  if (!el || el.disabled || el.readOnly) return false
  if (el.isContentEditable) return true
  if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true
  return el.tagName === 'INPUT' && TEXT_INPUTS.test(el.type || 'text')
}

function ownsKeyboard(el) {
  return document.body.classList.contains('chat-thread-open') || !!el.closest('.global-search, [data-keyboard-own]')
}

function scrollerOf(el) {
  for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
    const oy = getComputedStyle(node).overflowY
    if ((oy === 'auto' || oy === 'scroll') && node.clientHeight > 0) return node
  }
  return document.scrollingElement || document.documentElement
}

export default function KeyboardAware() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    // The tallest visible height seen so far: in the installed iOS app
    // innerHeight shrinks with the keyboard as well, so it cannot be the reference.
    let full = Math.max(vv.height, window.innerHeight)
    const padded = new Map() // scroller -> original inline padding-bottom
    let timer = null

    function keyboardUp() { return vv.height < full - 120 }

    function release() {
      padded.forEach((orig, node) => { node.style.paddingBottom = orig })
      padded.clear()
    }

    function reveal() {
      const el = document.activeElement
      if (!isTextField(el) || ownsKeyboard(el) || !keyboardUp()) return
      const rect = el.getBoundingClientRect()
      const top = vv.offsetTop + MARGIN
      const bottom = vv.offsetTop + vv.height - MARGIN
      // A tall textarea: keep its top in view rather than its bottom.
      const target = Math.min(rect.bottom, rect.top + (bottom - top))
      let delta = 0
      if (target > bottom) delta = target - bottom
      else if (rect.top < top) delta = rect.top - top
      if (!delta) return

      const scroller = scrollerOf(el)
      if (delta > 0) {
        const room = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
        if (room < delta && scroller !== document.scrollingElement) {
          if (!padded.has(scroller)) padded.set(scroller, scroller.style.paddingBottom)
          const current = parseFloat(getComputedStyle(scroller).paddingBottom) || 0
          scroller.style.paddingBottom = `${Math.ceil(current + delta - room + MARGIN)}px`
        }
      }
      scroller.scrollBy({ top: delta, behavior: 'smooth' })
    }

    function schedule(wait) {
      clearTimeout(timer)
      timer = setTimeout(reveal, wait)
    }

    function onResize() {
      if (!keyboardUp()) {
        full = Math.max(full, vv.height)
        release()
        return
      }
      schedule(80)
    }
    // The keyboard is still sliding in when focus lands; check once it is up.
    function onFocusIn(e) { if (isTextField(e.target)) schedule(350) }
    function onRotate() { full = 0; release(); setTimeout(() => { full = Math.max(vv.height, window.innerHeight) }, 400) }

    vv.addEventListener('resize', onResize)
    document.addEventListener('focusin', onFocusIn)
    window.addEventListener('orientationchange', onRotate)
    return () => {
      clearTimeout(timer)
      release()
      vv.removeEventListener('resize', onResize)
      document.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('orientationchange', onRotate)
    }
  }, [])

  return null
}
