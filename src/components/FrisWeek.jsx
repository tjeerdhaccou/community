import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { logger } from '../lib/logger'
import { navColor } from '../lib/navigation'

// Indexed by Date.getDay(): 0 is Sunday.
const LABELS = ['ZO', 'MA', 'DI', 'WO', 'DO', 'VR', 'ZA']
const DAYS_LONG = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag']
const MAX_PAGES = 8 // about two months ahead

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/**
 * Week strip of the "Fris" look: seven days starting today (so no days that are
 * already over), a dot on days with an event, and below the strip what is on
 * the chosen day. Swipe the strip (or use the arrows) for the next seven days.
 * An event that has already ended is left out: on the dashboard only what is
 * still coming counts.
 */
export default function FrisWeek({ projectId, basePath, onOpenEvent }) {
  const navigate = useNavigate()
  const today = useMemo(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()) }, [])
  const [page, setPage] = useState(0)
  const start = useMemo(() => new Date(today.getFullYear(), today.getMonth(), today.getDate() + page * 7), [today, page])
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)), [start])
  const todayIndex = page === 0 ? 0 : -1
  const [selected, setSelected] = useState(0)
  const [flip, setFlip] = useState(0)
  const [events, setEvents] = useState([])

  useEffect(() => {
    if (!projectId) return
    let stale = false
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7)
    supabase
      .from('meetings')
      .select('id, title, date, location, duration_hours')
      .eq('project_id', projectId)
      .gte('date', start.toISOString())
      .lt('date', end.toISOString())
      .order('date', { ascending: true })
      .then(({ data, error }) => {
        if (stale) return
        if (error) { logger.error('FrisWeek: events laden mislukt', error); return }
        const now = Date.now()
        // Leave out what has already ended (start plus duration, two hours when unknown).
        setEvents((data || []).filter((e) => new Date(e.date).getTime() + (e.duration_hours || 2) * 3600000 > now))
      })
    return () => { stale = true }
  }, [projectId, start])

  const dayEvents = events.filter((e) => sameDay(new Date(e.date), days[selected]))

  function pick(i) {
    if (i === selected) return
    setSelected(i)
    setFlip((f) => f + 1)
  }

  function goPage(next) {
    if (next < 0 || next > MAX_PAGES || next === page) return
    setPage(next)
    setSelected(0)
    setFlip((f) => f + 1)
  }

  // Swipe left for the next seven days, right to go back.
  const touch = useRef(null)
  function onTouchStart(e) { touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }
  function onTouchEnd(e) {
    const t = touch.current; touch.current = null
    if (!t) return
    const dx = e.changedTouches[0].clientX - t.x
    const dy = e.changedTouches[0].clientY - t.y
    if (Math.abs(dx) < 40 || Math.abs(dx) < Math.abs(dy)) return
    goPage(page + (dx < 0 ? 1 : -1))
  }

  const rangeLabel = page === 0 ? 'Komende week'
    : `${days[0].getDate()} ${days[0].toLocaleDateString('nl-NL', { month: 'short' }).replace('.', '')} tot ${days[6].getDate()} ${days[6].toLocaleDateString('nl-NL', { month: 'short' }).replace('.', '')}`

  return (
    <section className="fris-week" aria-label="Agenda">
      <div className="fris-week__nav">
        <span className="fris-week__range">{rangeLabel}</span>
        <button type="button" className="fris-week__arrow" onClick={() => goPage(page - 1)} disabled={page === 0} aria-label="Vorige zeven dagen">
          <i className="fa-solid fa-chevron-left" aria-hidden="true" />
        </button>
        <button type="button" className="fris-week__arrow" onClick={() => goPage(page + 1)} disabled={page === MAX_PAGES} aria-label="Volgende zeven dagen">
          <i className="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      </div>
      <div key={page} className={`fris-week__strip ${page > 0 ? 'fris-week__strip--later' : ''}`} role="tablist" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <span className="fris-week__marker" style={{ '--slot': selected }} aria-hidden="true" />
        {days.map((d, i) => {
          const hasEvent = events.some((e) => sameDay(new Date(e.date), d))
          return (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === selected}
              aria-label={`${DAYS_LONG[d.getDay()]} ${d.getDate()}${hasEvent ? ', er is iets gepland' : ''}`}
              className={`fris-week__day ${i === selected ? 'fris-week__day--selected' : ''} ${i === todayIndex ? 'fris-week__day--today' : ''}`}
              onClick={() => pick(i)}
            >
              <span className="fris-week__num">{d.getDate()}</span>
              <span className="fris-week__label">{LABELS[d.getDay()]}</span>
              <span className={`fris-week__dot ${hasEvent ? 'fris-week__dot--on' : ''}`} style={{ '--dot-c': navColor('events') }} />
            </button>
          )
        })}
      </div>

      <div className={`fris-week__list ${flip % 2 ? 'fris-week__list--b' : ''}`} role="tabpanel">
        {dayEvents.length === 0 ? (
          <p className="fris-week__empty">
            {selected === todayIndex ? 'Vandaag staat er niets meer gepland.' : `Op ${DAYS_LONG[days[selected].getDay()]} ${days[selected].getDate()} staat er niets gepland.`}
          </p>
        ) : (
          dayEvents.map((e, i) => (
            <button
              key={e.id}
              type="button"
              className="fris-week__row"
              style={{ '--fris-delay': `${i * 50}ms` }}
              onClick={() => (onOpenEvent ? onOpenEvent(e.id) : navigate(`${basePath}/events?open=${e.id}`))}
            >
              <i className="fa-solid fa-calendar-check fris-week__ic" style={{ color: navColor('events') }} aria-hidden="true" />
              <span className="fris-week__title">{e.title}</span>
              <span className="fris-week__meta">
                {/* Already started: say until when it runs, so it does not look like it is over. */}
                {new Date(e.date).getTime() <= Date.now()
                  ? `nu, tot ${new Date(new Date(e.date).getTime() + (e.duration_hours || 2) * 3600000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`
                  : new Date(e.date).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
              </span>
              <i className="fa-solid fa-chevron-right fris-week__chev" aria-hidden="true" />
            </button>
          ))
        )}
      </div>
    </section>
  )
}
