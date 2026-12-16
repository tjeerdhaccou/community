import { useState, useEffect } from 'react'
import { useIsNarrow } from '../../hooks/useIsNarrow'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { safeStorage } from '../../lib/safeStorage'
import { useProject } from '../../contexts/ProjectContext'

/**
 * "Aan de slag" — geleide setup-checklist voor group-admins (buuur light).
 * Leest bestaande databronnen om per stap te bepalen of die klaar is, en
 * linkt naar de bestaande beheertool. Alleen zichtbaar voor admins.
 */
export default function Onboarding() {
  const narrow = useIsNarrow()
  const { project, role, basePath, onboardingActive } = useProject()
  const navigate = useNavigate()
  const [counts, setCounts] = useState({ sections: 0, invites: 0, members: 0, groups: 0 })
  const [loading, setLoading] = useState(true)

  // Onboarding uit voor dit project (bv. pro/MO-project) → terug naar dashboard.
  useEffect(() => {
    if (project && !onboardingActive) navigate(basePath || '/', { replace: true })
  }, [project, onboardingActive, basePath, navigate])

  // Gezien: het dashboard stuurt hierna niet meer vanzelf door.
  useEffect(() => {
    if (project?.id) safeStorage.setItem(`buuur-onboarding-seen-${project.id}`, '1')
  }, [project?.id])

  useEffect(() => {
    if (!project?.id) return
    let active = true
    ;(async () => {
      setLoading(true)
      const [sec, inv, mem, grp] = await Promise.all([
        supabase.from('public_sections').select('id', { count: 'exact', head: true }).eq('project_id', project.id),
        supabase.from('member_invites').select('id', { count: 'exact', head: true }).eq('project_id', project.id),
        supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('project_id', project.id),
        supabase.from('workgroups').select('id', { count: 'exact', head: true }).eq('project_id', project.id),
      ])
      if (!active) return
      setCounts({ sections: sec.count || 0, invites: inv.count || 0, members: mem.count || 0, groups: grp.count || 0 })
      setLoading(false)

      // Alles klaar? Dan de checklist afronden zodat de auto-redirect stopt.
      const complete = !!(project.logo_url || project.app_accent_color) && ((inv.count || 0) > 0 || (mem.count || 0) > 1)
      const key = `buuur-onboarding-skip-${project.id}`
      if (complete && !project.onboarding_dismissed && !safeStorage.getItem(key)) {
        safeStorage.setItem(key, '1')
        supabase.from('projects').update({ onboarding_dismissed: true }).eq('id', project.id)
      }
    })()
    return () => { active = false }
  }, [project?.id])

  if (role !== 'admin') {
    return (
      <div className="empty-inline">
        <i className="fa-solid fa-lock" />
        <p>Deze pagina is alleen voor beheerders.</p>
      </div>
    )
  }

  const steps = [
    {
      key: 'branding',
      part: 'starten',
      icon: 'fa-solid fa-palette',
      color: 'var(--accent-purple, #7B5EA7)',
      title: 'Logo en uitstraling',
      desc: 'Upload een logo of kies je eigen kleur.',
      done: !!(project?.logo_url || project?.app_accent_color),
      to: 'settings#branding',
      cta: 'Naar instellingen',
    },
    {
      key: 'page',
      part: 'werven',
      icon: 'fa-solid fa-wand-magic-sparkles',
      color: 'var(--accent-primary, #4A90D9)',
      title: 'Vul je openbare pagina',
      desc: 'Vertel bezoekers waar jullie project over gaat.',
      done: counts.sections > 0,
      to: 'page-builder',
      cta: 'Open de Paginabouwer',
      desktopOnly: true,
    },
    {
      key: 'intake',
      part: 'werven',
      icon: 'fa-solid fa-clipboard-list',
      color: 'var(--accent-orange, #F09020)',
      title: 'Zet je aanmeldformulier op',
      desc: 'Laat geïnteresseerden zich aanmelden.',
      done: !!project?.intake_enabled,
      to: 'settings#aanmeldformulier',
      cta: 'Naar instellingen',
    },
    {
      key: 'invite',
      part: 'starten',
      icon: 'fa-solid fa-paper-plane',
      color: 'var(--accent-green, #3BD269)',
      title: 'Nodig je eerste leden uit',
      desc: 'Verstuur je eerste uitnodiging per mail.',
      done: counts.invites > 0 || counts.members > 1,
      to: 'members',
      cta: 'Naar Leden',
    },
  ]

  // Starten is what a group needs to begin; Werven (a public page, an intake
  // form) is for groups that look for new members. Only Starten counts.
  const PARTS = [
    { key: 'starten', title: 'Starten' },
    { key: 'werven', title: 'Werven' },
  ]
  const startSteps = steps.filter(s => s.part === 'starten')
  const completed = startSteps.filter(s => s.done).length
  const allDone = completed === startSteps.length

  async function dismissOnboarding() {
    if (project?.id) {
      safeStorage.setItem(`buuur-onboarding-skip-${project.id}`, '1')
      await supabase.from('projects').update({ onboarding_dismissed: true }).eq('id', project.id)
    }
    navigate(basePath || '/')
  }

  return (
    <div className="view-onboarding">
      <div className="view-header">
        <h1>Aan de slag</h1>
      </div>

      {/* Steps: rows as on the dashboard, in two parts. On a phone the button
          text sits under the explanation, so the text keeps the full width. */}
      {PARTS.map(part => {
        const list = steps.filter(s => s.part === part.key)
        return (
          <section key={part.key} className="onboarding-part">
            <h2 className="onboarding-part__title">
              {part.title}
              {part.key === 'starten' && <span className="onboarding-part__count">{completed} van {startSteps.length}</span>}
            </h2>
            <ol className="dash-feed onboarding-steps" aria-busy={loading}>
              {list.map(step => (
                <li key={step.key}>
                  <button
                    type="button"
                    className={`dash-card onboarding-step${step.done ? ' onboarding-step--done' : ''}`}
                    onClick={() => navigate(`${basePath}/${step.to}`)}
                  >
                    <span className={`onboarding-step__status${step.done ? '' : ' onboarding-step__status--todo'}`} aria-hidden="true">
                      <i className={step.done ? 'fa-solid fa-check' : step.icon} />
                    </span>
                    <span className="dash-card__content">
                      <span className="dash-card__title">{step.title}</span>
                      <span className="dash-card__meta">{step.desc}</span>
                      <span className="onboarding-step__cta">
                        {step.desktopOnly && narrow ? 'Op een computer' : step.done ? 'Aanpassen' : step.cta}
                        <i className="fa-solid fa-arrow-right" aria-hidden="true" />
                      </span>
                    </span>
                    <i className="fa-solid fa-chevron-right dash-card__arrow" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )
      })}

      {/* Escape: naar dashboard, stopt de auto-redirect */}
      <div className="onboarding-footer">
        <button type="button" className="btn-secondary" onClick={dismissOnboarding}>
          Naar mijn dashboard
        </button>
      </div>
    </div>
  )
}
