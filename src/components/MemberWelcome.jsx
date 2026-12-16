import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useProject } from '../contexts/ProjectContext'
import { safeStorage } from '../lib/safeStorage'
import { getProfileCompleteness } from '../lib/profileCompleteness'
import { startTour, tourDone } from './MemberTour'

// Lichte welkomst-checklist voor nieuwe leden op het dashboard.
// - Stap 1 (profiel afmaken) wordt automatisch afgevinkt zodra het profiel
//   100% is; de voortgang staat er live bij.
// - De andere stappen worden afgevinkt zodra de gebruiker ze aanklikt.
// - De X klapt de checklist in — je kunt 'm daarna weer uitklappen.
// - Pas als álle stappen klaar zijn kan de checklist definitief weg.
// Everyone gets it, admins and moderators too: a tour of the app, a profile
// with a photo and a hello on the board. None of it is required.
export default function MemberWelcome() {
  const { profile, user } = useAuth()
  const { project, role, basePath, featureEnabled } = useProject()
  const navigate = useNavigate()

  const dismissKey = project ? `buuur-member-welcome-dismissed-${project.id}` : null
  const collapsedKey = project ? `buuur-member-welcome-collapsed-${project.id}` : null
  const stepsKey = project ? `buuur-member-welcome-steps-${project.id}` : null

  const [dismissed, setDismissed] = useState(() => dismissKey ? !!safeStorage.getItem(dismissKey) : false)
  const [collapsed, setCollapsed] = useState(() => collapsedKey ? !!safeStorage.getItem(collapsedKey) : false)
  const [stepDone, setStepDone] = useState(() => {
    if (!stepsKey) return {}
    try { return JSON.parse(safeStorage.getItem(stepsKey) || '{}') } catch { return {} }
  })

  // The phone intro finishes without a click on a step: look again when it closes.
  const [, refresh] = useState(0)
  useEffect(() => {
    const on = () => refresh(n => n + 1)
    window.addEventListener('tour-done', on)
    return () => window.removeEventListener('tour-done', on)
  }, [])

  if (!project || dismissed) return null

  const completeness = getProfileCompleteness(profile)
  const profileDone = completeness.pct === 100

  const hasPhoto = !!profile?.avatar_url
  const steps = [
    {
      key: 'tour',
      done: tourDone(project.id, user?.id),
      icon: 'fa-solid fa-route',
      title: 'Bekijk hoe buuur werkt',
      desc: 'Een korte rondleiding langs de onderdelen.',
      action: startTour,
    },
    {
      key: 'profile',
      done: profileDone,
      icon: 'fa-solid fa-user-pen',
      title: profileDone ? 'Je profiel is compleet' : hasPhoto ? `Maak je profiel af (${completeness.pct}%)` : 'Maak je profiel af met een foto',
      desc: 'Zo weten de anderen wie je bent.',
      path: `${basePath}/profile`,
    },
    ...(featureEnabled('board') && role !== 'professional' ? [{
      key: 'prikbord',
      done: !!stepDone.prikbord,
      icon: 'fa-solid fa-thumbtack',
      title: 'Stel je voor op het prikbord',
      desc: 'Een kort berichtje breekt het ijs.',
      path: `${basePath}/community`,
    }] : []),
  ]

  const doneCount = steps.filter(s => s.done).length
  const allDone = doneCount === steps.length

  // Als alle stappen klaar zijn: helemaal niet renderen — geen ruis op het
  // dashboard. Zodra een stap weer 'open' komt (bv. profiel-completeness zakt
  // omdat een verplicht veld weer leeg is), komt de checklist vanzelf terug.
  if (allDone) return null

  function markStepDone(key) {
    if (key === 'profile' || key === 'tour') return // these follow from the profile and the tour itself
    const next = { ...stepDone, [key]: true }
    setStepDone(next)
    if (stepsKey) safeStorage.setItem(stepsKey, JSON.stringify(next))
  }

  function handleStepClick(step) {
    markStepDone(step.key)
    if (step.action) step.action()
    else navigate(step.path)
  }

  function handleToggle() {
    if (allDone) {
      if (dismissKey) safeStorage.setItem(dismissKey, '1')
      setDismissed(true)
      return
    }
    const next = !collapsed
    setCollapsed(next)
    if (collapsedKey) {
      if (next) safeStorage.setItem(collapsedKey, '1')
      else safeStorage.removeItem(collapsedKey)
    }
  }

  function dismiss() {
    if (dismissKey) safeStorage.setItem(dismissKey, '1')
    setDismissed(true)
  }

  // Collapsed: one line, and a cross to put it away for good. Nothing here is required.
  if (collapsed) {
    return (
      <div className="member-welcome member-welcome--collapsed">
        <button type="button" className="member-welcome__collapsed-open" onClick={handleToggle} aria-label="Welkomststappen uitklappen">
          <span className="member-welcome__check">
            <i className="fa-solid fa-rocket" />
          </span>
          <span className="member-welcome__collapsed-text">
            <span className="member-welcome__title">Welkom bij {project.name}</span>
            <span className="member-welcome__sub">{doneCount} van {steps.length} gedaan</span>
          </span>
          <i className="fa-solid fa-chevron-down member-welcome__step-arrow" />
        </button>
        <button type="button" className="member-welcome__dismiss" onClick={dismiss} aria-label="Niet meer tonen" title="Niet meer tonen">
          <i className="fa-solid fa-xmark" />
        </button>
      </div>
    )
  }

  return (
    <div className="member-welcome">
      <div className="member-welcome__head">
        <div>
          <h3 className="member-welcome__title">Welkom bij {project.name}</h3>
          <p className="member-welcome__sub">
            {allDone
              ? 'Alle stappen gedaan. Je kunt dit sluiten.'
              : `${doneCount} van ${steps.length} gedaan`}
          </p>
        </div>
        <button
          className="member-welcome__dismiss"
          onClick={handleToggle}
          aria-label={allDone ? 'Sluiten' : 'Inklappen'}
          title={allDone ? 'Sluiten' : 'Inklappen'}
        >
          <i className={allDone ? 'fa-solid fa-xmark' : 'fa-solid fa-chevron-up'} />
        </button>
      </div>

      <div className="member-welcome__steps">
        {/* A finished step is gone; the count above is what is left of it. */}
        {steps.filter(s => !s.done).map(step => (
          <button
            key={step.key}
            type="button"
            className="member-welcome__step"
            onClick={() => handleStepClick(step)}
          >
            <span className="member-welcome__check">
              <i className={step.icon} />
            </span>
            <span className="member-welcome__step-text">
              <span className="member-welcome__step-title">{step.title}</span>
              <span className="member-welcome__step-desc">{step.desc}</span>
            </span>
            <i className="fa-solid fa-arrow-right member-welcome__step-arrow" />
          </button>
        ))}
      </div>
    </div>
  )
}
