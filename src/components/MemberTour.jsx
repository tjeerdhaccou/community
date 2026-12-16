import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useProject } from '../contexts/ProjectContext'
import { useAuth } from '../contexts/AuthContext'
import { visibleNavItems } from '../lib/navigation'
import { safeStorage } from '../lib/safeStorage'
import { MEMBER_TOUR_STEPS, MEMBER_TOUR_FINISH, MEMBER_TOUR_UI } from '../content/memberTour'
import { MEMBER_INTRO_CARDS } from '../content/memberIntro'
import { useIsNarrow } from '../hooks/useIsNarrow'

const Tour = lazy(() => import('./DemoTour'))
const Intro = lazy(() => import('./MemberIntro'))

export const tourKey = (projectId, userId) => `buuur-tour-${projectId}-${userId}`

/** Has this member finished the tour of this project? */
export function tourDone(projectId, userId) {
  try { return JSON.parse(safeStorage.getItem(tourKey(projectId, userId)) || '{}').status === 'done' } catch { return false }
}

/** Start the tour from anywhere (welcome block, settings). */
export function startTour() {
  window.dispatchEvent(new Event('start-tour-request'))
}

/**
 * The tour of a real project. Never starts by itself: it waits for startTour().
 * The steps follow the member's own menu, so a module that is off or a page
 * the role cannot open is left out; admins get their extra steps at the end.
 * The tour code is only loaded once someone starts it (or has one running).
 * On a phone the tour is a set of cards to swipe through instead: walking
 * past the screens is slow there and does not show how you get to them.
 */
export default function MemberTour() {
  const { project, role, featureEnabled, onboardingActive } = useProject()
  const { user } = useAuth()
  const key = project?.id && user?.id ? tourKey(project.id, user.id) : null
  const narrow = useIsNarrow()

  const [wanted, setWanted] = useState(false)
  useEffect(() => {
    if (!key) return
    // A tour that was running when the page was reloaded goes on.
    try { if (JSON.parse(safeStorage.getItem(key) || '{}').status === 'active') setWanted(true) } catch { /* no stored tour */ }
    const onRequest = () => setWanted('start')
    window.addEventListener('start-tour-request', onRequest)
    return () => window.removeEventListener('start-tour-request', onRequest)
  }, [key])

  const config = useMemo(() => {
    if (!key) return null
    const open = new Set(visibleNavItems({ role, featureEnabled, onboardingActive }).map(i => i.to))
    open.add('profile')
    const missions = MEMBER_TOUR_STEPS.filter(s => open.has(s.path) && (!s.adminOnly || role === 'admin'))
    return { storageKey: key, storage: 'local', welcome: null, missions, finish: MEMBER_TOUR_FINISH, ui: MEMBER_TOUR_UI, ringAlways: false, direct: true }
  }, [key, role, featureEnabled, onboardingActive])

  const cards = useMemo(() => {
    const open = new Set(visibleNavItems({ role, featureEnabled, onboardingActive }).map(i => i.to))
    return MEMBER_INTRO_CARDS.filter(c => !c.path || open.has(c.path))
  }, [role, featureEnabled, onboardingActive])

  if (narrow && wanted === 'start' && key) {
    const close = () => {
      safeStorage.setItem(key, JSON.stringify({ status: 'done', done: [] }))
      setWanted(false)
      window.dispatchEvent(new Event('tour-done'))
    }
    return <Suspense fallback={null}><Intro cards={cards} projectName={project.name} onClose={close} /></Suspense>
  }

  if (!wanted || !config || config.missions.length === 0) return null
  return (
    <Suspense fallback={null}>
      <Tour config={config} />
      {wanted === 'start' && <Starter />}
    </Suspense>
  )
}

// Fires once the tour itself is mounted and listening.
function Starter() {
  useEffect(() => { window.dispatchEvent(new Event('start-tour')) }, [])
  return null
}
