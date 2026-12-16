import { useEffect, useRef, useState } from 'react'
import { navColor } from '../lib/navigation'
import { MEMBER_INTRO_UI as UI } from '../content/memberIntro'

/**
 * The intro on a phone: full-screen cards you swipe through. The cards scroll
 * natively (scroll snap), so swiping feels like the rest of the phone.
 */
export default function MemberIntro({ cards, projectName, onClose }) {
  const track = useRef(null)
  const [index, setIndex] = useState(0)
  const last = index === cards.length - 1

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey) }
  }, [onClose])

  function onScroll() {
    const el = track.current
    if (el) setIndex(Math.round(el.scrollLeft / el.clientWidth))
  }
  function next() {
    if (last) return onClose()
    const el = track.current
    el?.scrollTo({ left: (index + 1) * el.clientWidth, behavior: 'smooth' })
  }

  return (
    <div className="intro" role="dialog" aria-modal="true" aria-label={UI.label}>
      <div className="intro__top">
        <span className="intro__project">{projectName}</span>
        {!last && <button type="button" className="intro__skip" onClick={onClose}>{UI.skip}</button>}
      </div>
      <div className="intro__track" ref={track} onScroll={onScroll}>
        {cards.map((c) => (
          <section key={c.id} className="intro__card" style={{ '--intro-c': navColor(c.nav) }}>
            <span className="intro__icon"><i className={c.icon} aria-hidden="true" /></span>
            <h2 className="intro__title">{c.title}</h2>
            <p className="intro__body">{c.body}</p>
          </section>
        ))}
      </div>
      <div className="intro__foot">
        <div className="intro__dots" aria-hidden="true">
          {cards.map((c, i) => <span key={c.id} className={`intro__dot ${i === index ? 'intro__dot--on' : ''}`} />)}
        </div>
        <button type="button" className="btn-primary intro__next" onClick={next}>{last ? UI.done : UI.next}</button>
      </div>
    </div>
  )
}
