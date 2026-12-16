import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { useProject } from '../contexts/ProjectContext'
import { getDemoInfoUrl } from '../lib/demo'
import { TOUR_WELCOME, TOUR_MISSIONS, TOUR_FINISH, TOUR_UI } from '../content/demoTour'
import '../styles/demo-tour.css'

// Rondleiding voor bezoekers van de klik-demo: "Zo werkt Buuur".
// Genummerde stappen door de echte app; per stap wijst een spotlight het
// element aan. Een klik op dat element of op "Volgende stap" rondt de stap af.
// Niets blokkeert: de bezoeker kan altijd sluiten en later verder via de
// voortgangsknop rechtsonder.
//
// Voortgang staat in sessionStorage: een nieuw bezoek begint opnieuw.
// v2: de stappen zijn veranderd; oude voortgang (vier sleutels) telt niet mee.

// The same tour runs in the demo (for visitors) and in a real project (for
// members, see MemberTour.jsx). What differs comes in as `config`:
//   storageKey, storage ('session' | 'local'), welcome (null = no welcome card,
//   the tour waits for the window event 'start-tour'), missions, finish, ui,
//   ringAlways (keep the progress button when the tour is not running),
//   direct (one click per step: "next" goes straight to the next page, and the
//   spotlight and the tip glide there instead of disappearing in between).
const DEMO_CONFIG = {
  storageKey: 'buuur-demo-tour-v2',
  storage: 'session',
  welcome: TOUR_WELCOME,
  missions: TOUR_MISSIONS,
  finish: TOUR_FINISH,
  ui: TOUR_UI,
  ringAlways: true,
}
const TourConfig = createContext(DEMO_CONFIG)
const useCfg = () => useContext(TourConfig)
const FIND_TIMEOUT_MS = 6000
const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function store(cfg) {
  return cfg.storage === 'local' ? window.localStorage : window.sessionStorage
}

function loadState(cfg) {
  try {
    const raw = store(cfg).getItem(cfg.storageKey)
    if (raw) return JSON.parse(raw)
  } catch { /* privémodus of geblokkeerde opslag */ }
  return { status: cfg.welcome ? 'welcome' : 'idle', done: [] }
}

function saveState(cfg, state) {
  try { store(cfg).setItem(cfg.storageKey, JSON.stringify(state)) } catch { /* idem */ }
}

// Zoekt het doelelement en volgt zijn positie (scrollen, resizen, layout-shift).
function useTarget(selector, active, instant = false) {
  const [el, setEl] = useState(null)
  const [rect, setRect] = useState(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    setEl(null); setRect(null); setMissing(false)
    if (!active || !selector) return
    const started = Date.now()
    let timer
    const look = () => {
      // Het eerste zichtbare element: sommige onderdelen (zoals de statistieken
      // op het dashboard) zijn op mobiel verborgen.
      // "a || b": the first selector that has a visible element wins, so a step
      // can fall back to the page header when a list is still empty.
      let found = null
      for (const sel of selector.split('||')) {
        found = [...document.querySelectorAll(sel.trim())].find(n => n.offsetWidth > 0 && n.offsetHeight > 0)
        if (found) break
      }
      if (found) {
        setEl(found)
        found.scrollIntoView({ block: 'center', behavior: instant || reducedMotion() ? 'auto' : 'smooth' })
        return
      }
      if (Date.now() - started > FIND_TIMEOUT_MS) { setMissing(true); return }
      timer = setTimeout(look, 60)
    }
    look()
    return () => clearTimeout(timer)
  }, [selector, active, instant])

  useEffect(() => {
    if (!el) return
    let frame
    const track = () => {
      if (!el.isConnected) { setEl(null); setRect(null); return }
      const r = el.getBoundingClientRect()
      setRect(prev => (prev && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height)
        ? prev : { top: r.top, left: r.left, width: r.width, height: r.height })
      frame = requestAnimationFrame(track)
    }
    track()
    return () => cancelAnimationFrame(frame)
  }, [el])

  return { el, rect, missing }
}

// Hoogte van de cookiemelding onderin. Zolang die staat, schuiven kaartjes en
// de voortgangsknop erboven, anders vallen ze eronder weg.
function useCookieBarHeight() {
  const [h, setH] = useState(0)
  useEffect(() => {
    const measure = () => {
      const bar = document.querySelector('.cookie-consent')
      setH(bar ? bar.offsetHeight : 0)
    }
    measure()
    const t = setInterval(measure, 500)
    return () => clearInterval(t)
  }, [])
  return h
}

function Progress({ value }) {
  const cfg = useCfg()
  return (
    <span className="tour-progress" aria-hidden="true">
      <span className="tour-progress__bar" style={{ width: `${(value / cfg.missions.length) * 100}%` }} />
    </span>
  )
}

function WelcomeCard({ onStart, onLater }) {
  const cfg = useCfg()
  return (
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-labelledby="tour-welcome-title">
      <div className="tour-card tour-card--welcome">
        <span className="tour-card__kicker">{cfg.welcome.kicker}</span>
        <h2 id="tour-welcome-title">{cfg.welcome.title}</h2>
        <p>{cfg.welcome.body}</p>
        <ol className="tour-steps">
          {cfg.missions.map(m => (
            <li key={m.id}><i className={m.icon} aria-hidden="true" /> {m.title}</li>
          ))}
        </ol>
        <div className="tour-card__actions">
          <button type="button" className="btn-primary" onClick={onStart} autoFocus>
            {cfg.welcome.primary} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
          </button>
          <button type="button" className="btn-secondary" onClick={onLater}>{cfg.welcome.secondary}</button>
        </div>
        <span className="tour-card__note"><i className="fa-regular fa-clock" aria-hidden="true" /> {cfg.welcome.duration}</span>
      </div>
    </div>
  )
}

function FinishCard({ onClose }) {
  const cfg = useCfg()
  const base = getDemoInfoUrl()
  return (
    <div className="tour-overlay" role="dialog" aria-modal="true" aria-labelledby="tour-finish-title">
      <div className="tour-card tour-card--finish">
        <span className="tour-card__icon" aria-hidden="true"><i className="fa-solid fa-check" /></span>
        <span className="tour-card__kicker">{cfg.finish.kicker}</span>
        <h2 id="tour-finish-title">{cfg.finish.title}</h2>
        <p>{cfg.finish.body}</p>
        {cfg.finish.primaryPath && (
          <div className="tour-card__actions">
            <a className="btn-primary" href={`${base}${cfg.finish.primaryPath}`} target="_blank" rel="noopener noreferrer">
              {cfg.finish.primary} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
            </a>
            <a className="btn-secondary" href={`${base}${cfg.finish.secondaryPath}`} target="_blank" rel="noopener noreferrer">
              {cfg.finish.secondary}
            </a>
          </div>
        )}
        {!cfg.finish.primaryPath && (
          <div className="tour-card__actions">
            <button type="button" className="btn-primary" onClick={onClose} autoFocus>{cfg.finish.tertiary}</button>
          </div>
        )}
        {cfg.finish.primaryPath && <button type="button" className="tour-link" onClick={onClose} autoFocus>{cfg.finish.tertiary}</button>}
      </div>
    </div>
  )
}

// Briefing onderaan het scherm: wat de stap laat zien en een knop erheen.
function BriefCard({ mission, index, onGo, onSkip, onClose }) {
  const cfg = useCfg()
  return (
    <div className="tour-brief" role="dialog" aria-labelledby="tour-brief-title">
      <button type="button" className="tour-x" onClick={onClose} aria-label={cfg.ui.close}><i className="fa-solid fa-xmark" /></button>
      <span className="tour-bub"><i className={mission.icon} aria-hidden="true" /></span>
      <div className="tour-brief__body">
        <span className="tour-card__kicker">Stap {index + 1} van {cfg.missions.length}</span>
        <Progress value={index} />
        <h3 id="tour-brief-title">{mission.title}</h3>
        <p>{mission.brief}</p>
        {mission.pro && <p className="tour-pro"><i className="fa-solid fa-briefcase" aria-hidden="true" /> {mission.pro}</p>}
        <div className="tour-brief__actions">
          <button type="button" className="btn-primary btn-sm" onClick={onGo} autoFocus>
            {mission.go} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
          </button>
          <button type="button" className="tour-link" onClick={onSkip}>{cfg.ui.skip}</button>
        </div>
      </div>
    </div>
  )
}

// Spotlight: een uitsparing in een gedimde laag. Alles blijft klikbaar; de laag
// zelf vangt geen klikken.
function Spotlight({ rect }) {
  const pad = 8
  return (
    <div
      className="tour-spot"
      aria-hidden="true"
      style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 }}
    />
  )
}

function Tip({ mission, index, rect, onNext, onClose }) {
  const cfg = useCfg()
  const ref = useRef(null)
  const [pos, setPos] = useState(null)

  useLayoutEffect(() => {
    const tip = ref.current
    if (!tip) return
    const vw = window.innerWidth, vh = window.innerHeight
    if (!rect || vw < 600) {
      // Mobiel en zonder doel: paneel onderin, of bovenin als het doel zelf
      // onderin staat (zoals de hulpknop), anders valt het paneel eroverheen.
      setPos(rect && rect.top > vh / 2 ? { sheetTop: true } : null)
      return
    }
    const w = tip.offsetWidth, h = tip.offsetHeight, gap = 16
    const below = rect.top + rect.height + gap
    const top = below + h < vh - 12 ? below : Math.max(12, rect.top - h - gap)
    const left = Math.min(Math.max(12, rect.left + rect.width / 2 - w / 2), vw - w - 12)
    const arrow = Math.min(Math.max(20, rect.left + rect.width / 2 - left), w - 20)
    setPos({ top, left, arrow, up: top > rect.top })
  }, [rect])

  const floating = !!pos && !pos.sheetTop
  return (
    <div
      ref={ref}
      className={`tour-tip ${floating ? 'tour-tip--float' : 'tour-tip--sheet'} ${pos?.sheetTop ? 'tour-tip--sheet-top' : ''} ${pos?.up ? 'tour-tip--below' : ''}`}
      style={floating ? { top: pos.top, left: pos.left, '--arrow': `${pos.arrow}px` } : undefined}
      role="dialog"
      aria-labelledby="tour-tip-title"
    >
      <button type="button" className="tour-x" onClick={onClose} aria-label={cfg.ui.close}><i className="fa-solid fa-xmark" /></button>
      {/* Keyed by step, so the text of a new step fades in while the tip itself glides. */}
      <div key={mission.id} className="tour-tip__in">
        <span className="tour-card__kicker">Stap {index + 1} van {cfg.missions.length}</span>
        <h3 id="tour-tip-title">{mission.title}</h3>
        {cfg.direct && <p>{mission.brief}</p>}
        <p className={cfg.direct ? 'tour-tip__hint' : undefined}>{rect ? mission.tip : cfg.ui.fallback}</p>
        {mission.pro && <p className="tour-pro"><i className="fa-solid fa-briefcase" aria-hidden="true" /> {mission.pro}</p>}
      </div>
      <div className="tour-tip__actions">
        <button type="button" className="btn-primary btn-sm" onClick={onNext}>
          {index + 1 === cfg.missions.length ? cfg.ui.finish : cfg.ui.next} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

// Bevestiging na een afgeronde stap, met een knop naar de volgende.
function DoneToast({ count, next, onNext, onFinish, onDismiss }) {
  const cfg = useCfg()
  useEffect(() => {
    const t = setTimeout(onDismiss, 9000)
    return () => clearTimeout(t)
  }, [onDismiss])
  return (
    <div className="tour-toast" role="status">
      <span className="tour-toast__check" aria-hidden="true"><i className="fa-solid fa-check" /></span>
      <div className="tour-toast__body">
        <b>{next ? `Stap ${count} van ${cfg.missions.length} afgerond` : cfg.ui.lastDone}</b>
        {next && <span>{cfg.ui.next}: {next.title}</span>}
      </div>
      <button type="button" className="btn-primary btn-sm" onClick={next ? onNext : onFinish}>
        {next ? cfg.ui.next : cfg.ui.finish} <i className="fa-solid fa-arrow-right" aria-hidden="true" />
      </button>
    </div>
  )
}

// Voortgangsknop rechtsonder, met de lijst van stappen.
function ProgressMenu({ state, open, onToggle, onResume, onRestart, onStop, onPick }) {
  const cfg = useCfg()
  const count = state.done.length
  return (
    <div className="tour-ring">
      {open && (
        <div className="tour-ring__panel" role="dialog" aria-label={cfg.ui.label}>
          <div className="tour-ring__head">
            <b>{cfg.welcome?.title || cfg.ui.label}</b>
            <span>{count} van {cfg.missions.length} stappen</span>
            <Progress value={count} />
          </div>
          <ol className="tour-ring__list">
            {cfg.missions.map((m, i) => {
              const done = state.done.includes(m.id)
              return (
                <li key={m.id}>
                  <button
                    type="button"
                    className={`tour-ring__item ${done ? 'tour-ring__item--done' : ''}`}
                    onClick={() => onPick(m.id)}
                    aria-label={`${i + 1}. ${m.title}${done ? ' (afgerond)' : ''}`}
                  >
                    <span className="tour-ring__num" aria-hidden="true">
                      {done ? <i className="fa-solid fa-check" /> : i + 1}
                    </span>
                    <span>{m.title}</span>
                  </button>
                </li>
              )
            })}
          </ol>
          <div className="tour-ring__foot">
            {state.status === 'done'
              ? <button type="button" className="tour-link" onClick={onRestart}>{cfg.ui.restart}</button>
              : state.status === 'active'
                ? <button type="button" className="tour-link" onClick={onStop}>{cfg.ui.stop}</button>
                : <button type="button" className="btn-primary btn-sm" onClick={onResume}>{cfg.ui.resume}</button>}
          </div>
        </div>
      )}
      <button type="button" className="tour-ring__btn" onClick={onToggle} aria-expanded={open}>
        <i className="fa-solid fa-list-check" aria-hidden="true" />
        <span className="tour-ring__label">{cfg.ui.label}</span>
        <b className="tour-ring__count">{count}/{cfg.missions.length}</b>
      </button>
    </div>
  )
}

export default function DemoTour({ config = DEMO_CONFIG }) {
  return (
    <TourConfig.Provider value={config}>
      <TourRunner />
    </TourConfig.Provider>
  )
}

function TourRunner() {
  const cfg = useCfg()
  const { basePath } = useProject()
  const location = useLocation()
  const navigate = useNavigate()
  const [state, setState] = useState(() => loadState(cfg))
  const [ringOpen, setRingOpen] = useState(false)
  const [earned, setEarned] = useState(null) // { count, next } na een afgeronde stap
  const [paused, setPaused] = useState(false) // na een stap: wacht tot de bezoeker verder wil
  const [forced, setForced] = useState(null) // stap gekozen in het voortgangsmenu
  const cookieBar = useCookieBarHeight()

  const update = useCallback(next => {
    setState(prev => {
      const value = typeof next === 'function' ? next(prev) : next
      saveState(cfg, value)
      return value
    })
  }, [cfg])

  const remaining = cfg.missions.filter(m => !state.done.includes(m.id))
  const mission = state.status === 'active'
    ? (cfg.missions.find(m => m.id === forced && !state.done.includes(m.id)) || remaining[0])
    : null
  const index = mission ? cfg.missions.indexOf(mission) : -1

  const relPath = location.pathname.slice(basePath.length).replace(/^\/+|\/+$/g, '')
  const onPage = !!mission && relPath === mission.path
  const showTip = onPage && !paused
  const { el, rect, missing } = useTarget(mission?.target, showTip, !!cfg.direct)

  // Direct mode: on "next" we go straight to the next page. Until its target is
  // found, the spotlight and the tip stay where they were, then glide over.
  const [travelling, setTravelling] = useState(false)
  const [gliding, setGliding] = useState(false)
  const heldRect = useRef(null)
  if (rect) heldRect.current = rect
  useEffect(() => { if (travelling && onPage && (rect || missing)) setTravelling(false) }, [travelling, onPage, rect, missing])
  useEffect(() => {
    if (!travelling) return
    const t = setTimeout(() => setTravelling(false), FIND_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [travelling])
  // The glide only runs right after a new target is found; after that the
  // spotlight follows scrolling without lagging behind.
  useEffect(() => {
    if (!el || !cfg.direct) return
    setGliding(true)
    const t = setTimeout(() => setGliding(false), 520)
    return () => clearTimeout(t)
  }, [el, cfg.direct])

  const stateRef = useRef(state)
  stateRef.current = state

  // advance: de bezoeker koos zelf "Volgende stap", dus zonder bevestiging door
  // naar de briefing van de volgende stap. Bij een klik op het element zelf
  // volgt eerst een bevestiging,
  // zodat de bezoeker ziet wat er openging (ook na de laatste stap: de
  // slotkaart komt pas daarna).
  const complete = useCallback((id, { advance = false } = {}) => {
    const prev = stateRef.current
    if (prev.done.includes(id)) return
    const done = [...prev.done, id]
    const next = cfg.missions.find(m => !done.includes(m.id)) || null
    update({ ...prev, done, status: next ? prev.status : 'done' })
    setForced(null)
    if (advance) {
      setEarned(null)
      setPaused(false)
      return
    }
    setEarned({ count: done.length, next })
    setPaused(true)
  }, [update])

  // Een klik op het aangewezen element rondt de stap af. De klik zelf gaat
  // gewoon door, dus de bezoeker ziet meteen wat er achter zit.
  useEffect(() => {
    if (!el || !mission) return
    const onClick = () => complete(mission.id)
    el.addEventListener('click', onClick, { capture: true })
    return () => el.removeEventListener('click', onClick, { capture: true })
  }, [el, mission, complete])

  // A member starts the tour from the welcome block or the menu.
  useEffect(() => {
    const onStart = () => {
      update({ status: 'active', done: [], finishSeen: false }); setPaused(false); setEarned(null); setForced(null)
      if (cfg.direct && cfg.missions[0]) { heldRect.current = null; setTravelling(true); navigate(`${basePath}/${cfg.missions[0].path}`) }
    }
    window.addEventListener('start-tour', onStart)
    return () => window.removeEventListener('start-tour', onStart)
  }, [update, cfg, basePath, navigate])

  // Escape sluit de rondleiding (de voortgangsknop blijft staan).
  useEffect(() => {
    if (state.status !== 'active' && state.status !== 'welcome') return
    const onKey = e => { if (e.key === 'Escape') update(prev => ({ ...prev, status: 'idle' })) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state.status, update])

  // Direct mode: the right arrow goes to the next step (not while typing).
  useEffect(() => {
    if (!cfg.direct || !showTip) return
    const onKey = e => {
      if (e.key !== 'ArrowRight' || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      advanceRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [cfg.direct, showTip])

  function go(m) {
    setPaused(false)
    setEarned(null)
    navigate(`${basePath}/${m.path}`)
  }

  function start() {
    update(prev => ({ ...prev, status: 'active' }))
    setPaused(false)
    setRingOpen(false)
  }

  function pick(id) {
    setForced(id)
    setRingOpen(false)
    setEarned(null)
    setPaused(false)
    update(prev => ({ ...prev, status: prev.done.includes(id) ? prev.status : 'active' }))
    const m = cfg.missions.find(x => x.id === id)
    if (m) navigate(`${basePath}/${m.path}`)
  }

  const stop = () => { update(prev => ({ ...prev, status: 'idle' })); setRingOpen(false); setEarned(null) }
  const advance = () => {
    if (!mission) return
    const next = cfg.missions.find(m => m.id !== mission.id && !state.done.includes(m.id))
    complete(mission.id, { advance: true })
    if (cfg.direct && next) { setTravelling(true); navigate(`${basePath}/${next.path}`) }
  }
  const advanceRef = useRef(advance)
  advanceRef.current = advance

  const showBrief = !!mission && !paused && !onPage && !travelling
  const shownRect = rect || (travelling ? heldRect.current : null)
  // Op smalle schermen staan briefing, toast en tip onderin, precies waar de
  // voortgangsknop staat. Dan wijkt die even.
  const busy = showBrief || !!earned || (showTip && !!(rect || missing))

  const layer = (
    <div className={`tour-root ${busy ? 'tour-root--busy' : ''} ${cfg.direct ? 'tour-root--direct' : ''} ${gliding || travelling ? 'tour-root--gliding' : ''}`} style={{ '--tour-safe-bottom': `${cookieBar}px` }}>
      {state.status === 'welcome' && (
        <WelcomeCard onStart={start} onLater={() => update(prev => ({ ...prev, status: 'idle' }))} />
      )}

      {state.status === 'done' && !state.finishSeen && !earned && (
        <FinishCard onClose={() => update(prev => ({ ...prev, finishSeen: true }))} />
      )}

      {showBrief && (
        <BriefCard mission={mission} index={index} onGo={() => go(mission)} onSkip={advance} onClose={stop} />
      )}

      {(showTip || travelling) && shownRect && <Spotlight rect={shownRect} />}
      {(showTip || travelling) && mission && (shownRect || missing) && <Tip mission={mission} index={index} rect={shownRect} onNext={advance} onClose={stop} />}

      {earned && (
        <DoneToast
          count={earned.count}
          next={earned.next}
          onNext={() => { setEarned(null); setPaused(false) }}
          onFinish={() => { setEarned(null); setPaused(false) }}
          onDismiss={() => { setEarned(null); setPaused(false) }}
        />
      )}

      {state.status !== 'welcome' && (cfg.ringAlways || state.status === 'active') && (
        <ProgressMenu
          state={state}
          open={ringOpen}
          onToggle={() => setRingOpen(o => !o)}
          onResume={() => { start(); if (paused) setPaused(false) }}
          onRestart={() => { update({ status: 'active', done: [], finishSeen: false }); setRingOpen(false) }}
          onStop={stop}
          onPick={pick}
        />
      )}
    </div>
  )

  return createPortal(layer, document.body)
}
