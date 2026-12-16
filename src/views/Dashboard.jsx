import { useState, useEffect } from 'react'
import DateBlock from '../components/DateBlock'
import EventModal from '../components/EventModal'
import EventDetail from '../components/EventDetail'
import UpdateDetail from '../components/UpdateDetail'
import { useEvents } from '../hooks/useEvents'
import { useUpdates } from '../hooks/useUpdates'
import { promptDemoSignup } from '../lib/demo'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProject } from '../contexts/ProjectContext'
import { useAuth } from '../contexts/AuthContext'
import { useRoadmap } from '../hooks/useRoadmap'
import { ROLE_LABELS, timeAgo } from '../lib/constants'
import { canDo } from '../lib/permissions'
import { safeStorage } from '../lib/safeStorage'
import Skeleton from '../components/Skeleton'
import MemberWelcome from '../components/MemberWelcome'
import { useSignatureRequestCount } from '../hooks/useSignatureRequestCount'
import { useToast } from '../components/Toast'
import { friendlyError } from '../lib/logger'
import { navColor } from '../lib/navigation'
import { useTheme } from '../contexts/ThemeContext'
import { useSidebarSignals } from '../hooks/useSidebarSignals'
import { usePendingProposals } from '../hooks/useProposals'
import { timeLeft } from '../lib/decisions'
import FrisGreeting from '../components/FrisGreeting'
import MyActions from '../components/MyActions'
import PageSearch from '../components/PageSearch'
import PageBell from '../components/PageBell'
import FrisWeek from '../components/FrisWeek'
import { InstallCard } from '../components/AppInstall'

export default function Dashboard() {
  const { project, role, loading, basePath, onboardingActive, readOnly, featureEnabled } = useProject()
  // An event or update tapped on the dashboard opens here, over the dashboard,
  // instead of first jumping to its own page and opening there.
  const [openEventId, setOpenEventId] = useState(null)
  const [openUpdateId, setOpenUpdateId] = useState(null)
  const eventsApi = useEvents()
  const [editingEvent, setEditingEvent] = useState(null)
  const updatesApi = useUpdates()
  const openEvent = openEventId ? eventsApi.events.find(e => e.id === openEventId) : null
  const openUpdate = openUpdateId ? updatesApi.updates.find(u => u.id === openUpdateId) : null
  // If the list has loaded and the item is not in it (another filter or rights),
  // fall back to its own page.
  useEffect(() => {
    if (openEventId && !eventsApi.loading && !openEvent) { setOpenEventId(null); navigate(`${basePath}/events?open=${openEventId}`) }
  }, [openEventId, eventsApi.loading, openEvent]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (openUpdateId && !updatesApi.loading && !openUpdate) { setOpenUpdateId(null); navigate(`${basePath}/community?filter=team&item=${openUpdateId}`) }
  }, [openUpdateId, updatesApi.loading, openUpdate]) // eslint-disable-line react-hooks/exhaustive-deps
  const { profile, isPlatformAdmin } = useAuth()
  const navigate = useNavigate()

  // Verse group-admins gaan één keer vanzelf naar "Aan de slag". Zodra ze de
  // checklist hebben gezien (de pagina zet zelf de seen-sleutel) is het
  // dashboard gewoon het dashboard, met bovenaan een kaart die naar de
  // checklist verwijst tot die klaar of weggeklikt is.
  // Alleen als onboarding voor dit project actief is (light-groepen; pro/MO-
  // projecten worden door de org begeleid en krijgen geen checklist).
  // Platform admins die rondkijken slaan we over.
  useEffect(() => {
    if (loading || !project || role !== 'admin' || isPlatformAdmin) return
    if (!onboardingActive) return
    if (project.onboarding_dismissed) return
    if (safeStorage.getItem(`buuur-onboarding-skip-${project.id}`)) return
    if (safeStorage.getItem(`buuur-onboarding-seen-${project.id}`)) return
    navigate(`${basePath}/aan-de-slag`, { replace: true })
  }, [loading, project, role, isPlatformAdmin, onboardingActive, basePath, navigate])
  const { activePhase } = useRoadmap(project?.id)
  const signatureCount = useSignatureRequestCount()
  const { look } = useTheme()
  const { unread } = useSidebarSignals()
  const pendingProposals = usePendingProposals()
  const toast = useToast()
  const [feed, setFeed] = useState({ nextEvent: null, latestUpdate: null, latestPosts: [], newMembers: [], intakePending: 0, docRequests: 0, intakeRequest: null, paymentRequests: [], stats: { members: 0, updates: 0 } })
  const [infoOpen, setInfoOpen] = useState(false)
  const [showAllActions, setShowAllActions] = useState(false)

  async function dismissPaymentRequest(id) {
    setFeed(prev => ({ ...prev, paymentRequests: prev.paymentRequests.filter(p => p.id !== id) }))
    const { error } = await supabase.rpc('dismiss_payment_request', { request_id: id })
    if (error) {
      // Rollback: RPC afgeslagen (bv. RLS / netwerk). Nieuwe fetch trekt de rij weer terug.
      toast.error(friendlyError(error))
    }
  }

  useEffect(() => {
    if (!project?.id) return
    let stale = false

    async function loadFeed() {
      const queries = [
        supabase.from('meetings').select('*').eq('project_id', project.id).gte('date', new Date().toISOString()).order('date', { ascending: true }).limit(1),
        supabase.from('updates').select('*, author:profiles(id, full_name, avatar_url)').eq('project_id', project.id).order('created_at', { ascending: false }).limit(1),
        supabase.from('posts').select('*, author:profiles(id, full_name, avatar_url)').eq('project_id', project.id).eq('is_hidden', false).order('created_at', { ascending: false }).limit(3),
        supabase.from('memberships').select('*, profile:profiles(id, full_name, avatar_url)').eq('project_id', project.id).order('joined_at', { ascending: false }).limit(readOnly ? 30 : 5),
        supabase.from('memberships').select('id', { count: 'exact', head: true }).eq('project_id', project.id).neq('role', 'guest'),
        supabase.from('updates').select('id', { count: 'exact', head: true }).eq('project_id', project.id),
        supabase.from('intake_responses').select('id', { count: 'exact', head: true }).eq('project_id', project.id).eq('status', 'pending'),
        profile?.id ? supabase.from('document_requests').select('id', { count: 'exact', head: true }).eq('project_id', project.id).eq('profile_id', profile.id).eq('status', 'pending') : Promise.resolve({ count: 0 }),
        profile?.id ? supabase.from('profile_intake_requests').select('token').eq('project_id', project.id).eq('profile_id', profile.id).eq('status', 'open').order('sent_at', { ascending: false }).limit(1) : Promise.resolve({ data: [] }),
        profile?.id ? supabase.from('payment_requests')
          .select('id, title, amount_cents, currency, reference, status, expires_at, access_token, dismissed_by_recipient_at')
          .eq('project_id', project.id)
          .eq('recipient_profile_id', profile.id)
          .in('status', ['sent', 'viewed', 'agreed'])
          .is('dismissed_by_recipient_at', null)
          .order('sent_at', { ascending: false }) : Promise.resolve({ data: [] }),
      ]

      const [eventRes, updateRes, postsRes, membersRes, memberCount, updateCount, intakeRes, docReqRes, intakeReqRes, payReqRes] = await Promise.all(queries)
      if (stale) return

      setFeed({
        nextEvent: eventRes.data?.[0] || null,
        latestUpdate: updateRes.data?.[0] || null,
        latestPosts: postsRes.data || [],
        // In de demo staan testaccounts zonder foto tussen de nieuwste leden;
        // daar tonen we alleen de demo-personen met een foto.
        newMembers: readOnly
          ? (membersRes.data || []).filter((m) => m.profile?.avatar_url).slice(0, 8)
          : (membersRes.data || []),
        intakePending: intakeRes.count || 0,
        docRequests: docReqRes.count || 0,
        intakeRequest: intakeReqRes.data?.[0] || null,
        paymentRequests: payReqRes.data || [],
        stats: { members: memberCount.count || 0, updates: updateCount.count || 0 },
      })
    }

    loadFeed()
    return () => { stale = true }
  }, [project?.id, readOnly])

  // Realtime: verwijder een betaalverzoek-banner zodra 'ie paid/refunded/cancelled/expired
  // wordt (bv. Mollie webhook update de status). Zonder deze subscription bleef
  // de banner staan tot page-refresh.
  useEffect(() => {
    if (!project?.id || !profile?.id) return
    const channel = supabase
      .channel(`dash-payments:${profile.id}:${project.id}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'payment_requests',
        filter: `recipient_profile_id=eq.${profile.id}`,
      }, (payload) => {
        const next = payload.new
        setFeed(prev => {
          const open = ['sent', 'viewed', 'agreed'].includes(next.status) && !next.dismissed_by_recipient_at
          if (open) {
            // Insert of update-in-place
            const idx = prev.paymentRequests.findIndex(p => p.id === next.id)
            const updated = { ...next }
            const list = idx >= 0
              ? prev.paymentRequests.map(p => p.id === next.id ? { ...p, ...updated } : p)
              : [updated, ...prev.paymentRequests]
            return { ...prev, paymentRequests: list }
          }
          // Niet meer open (of weggeklikt door lid) → drop uit lijst
          return { ...prev, paymentRequests: prev.paymentRequests.filter(p => p.id !== next.id) }
        })
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [project?.id, profile?.id])

  if (loading) return <Skeleton.Page rows={5} />
  if (!project) return <div className="empty-state"><p>Project niet gevonden</p></div>


  // Alle "actie vereist" items in één geordende lijst zodat ze samen bovenaan
  // renderen. Volgorde = urgentie: geld eerst, dan profiel/documenten, dan
  // admin-taken.
  const actionItems = []
  // Inrichten nog niet af: verwijs naar de checklist in plaats van door te sturen.
  if (role === 'admin' && onboardingActive && !project.onboarding_dismissed
      && !safeStorage.getItem(`buuur-onboarding-skip-${project.id}`)) {
    actionItems.push({
      id: 'onboarding',
      iconClass: 'fa-rocket',
      iconStyle: { background: 'var(--tag-green-bg)', color: 'var(--accent-green)' },
      title: 'Maak je groep af',
      subtitle: 'Nog een paar stappen in Aan de slag: logo, pagina, aanmeldformulier en je eerste leden',
      onClick: () => navigate(`${basePath}/aan-de-slag`),
    })
  }
  feed.paymentRequests.forEach((pr) => {
    const isAgreed = pr.status === 'agreed'
    const href = `/verzoeken/${pr.id}${pr.access_token ? `?t=${pr.access_token}` : ''}`
    actionItems.push({
      id: `pay-${pr.id}`,
      iconClass: 'fa-euro-sign',
      iconStyle: { background: 'var(--tag-orange-bg)', color: 'var(--accent-orange)' },
      title: `${isAgreed ? 'Rond je betaling af' : 'Openstaand betaalverzoek'}: ${(pr.amount_cents / 100).toLocaleString('nl-NL', { style: 'currency', currency: pr.currency || 'EUR' })}`,
      subtitle: `${pr.title}${pr.reference ? ` · ref ${pr.reference}` : ''}`,
      onClick: () => { window.location.href = href },
      onDismiss: () => dismissPaymentRequest(pr.id),
    })
  })
  // Besluiten die op jouw reactie wachten (deadline dichtstbij eerst)
  pendingProposals.forEach((pp) => {
    actionItems.push({
      id: `proposal-${pp.id}`,
      iconClass: 'fa-check-to-slot',
      iconStyle: { background: 'var(--tag-blue-bg)', color: 'var(--accent-primary)' },
      title: `Reageer op: ${pp.title}`,
      subtitle: `${pp.form === 'vote' ? 'Stemming' : 'Consentvoorstel'} · ${timeLeft(pp.deadline)}`,
      onClick: () => navigate(`${basePath}/besluiten/${pp.id}`),
    })
  })
  if (feed.intakeRequest) {
    actionItems.push({
      id: 'intake-req',
      iconClass: 'fa-clipboard-user',
      iconStyle: { background: 'var(--tag-blue-bg)', color: 'var(--accent-primary)' },
      title: 'Vul je gegevens aan',
      subtitle: 'De initiatiefnemers vragen je een paar profielvelden in te vullen',
      onClick: () => navigate(`${basePath}/profiel-intake/${feed.intakeRequest.token}`),
    })
  }
  if (feed.docRequests > 0) {
    actionItems.push({
      id: 'doc-req',
      iconClass: 'fa-file-circle-question',
      iconStyle: { background: 'var(--tag-blue-bg)', color: 'var(--accent-primary)' },
      title: `${feed.docRequests} ${feed.docRequests === 1 ? 'documentverzoek' : 'documentverzoeken'}`,
      subtitle: 'wacht op jouw actie',
      onClick: () => navigate(`${basePath}/documenten?tab=mijn`),
    })
  }
  if (signatureCount > 0) {
    actionItems.push({
      id: 'sig-req',
      iconClass: 'fa-signature',
      iconStyle: { background: 'rgba(245, 166, 35, 0.12)', color: 'var(--accent-orange, #F5A623)' },
      title: `${signatureCount} ${signatureCount === 1 ? 'tekenverzoek' : 'tekenverzoeken'}`,
      subtitle: 'wacht op jouw handtekening',
      onClick: () => navigate(`${basePath}/documenten?tab=mijn`),
    })
  }
  if (feed.intakePending > 0 && canDo(role, 'manage_intake')) {
    actionItems.push({
      id: 'admin-intake',
      iconClass: 'fa-clipboard-list',
      iconStyle: null,
      title: `${feed.intakePending} nieuwe ${feed.intakePending === 1 ? 'aanmelding' : 'aanmeldingen'}`,
      subtitle: 'via het aanmeldformulier',
      onClick: () => navigate(`${basePath}/members?tab=werving`),
    })
  }
  const COLLAPSE_THRESHOLD = 3
  const visibleActions = showAllActions ? actionItems : actionItems.slice(0, COLLAPSE_THRESHOLD)
  const hiddenCount = actionItems.length - COLLAPSE_THRESHOLD

  return (
    <div className="view-dashboard">
      {!readOnly && <InstallCard />}
      {look === 'fris' && (
        <FrisGreeting
          projectName={project.name}
          firstName={(profile?.full_name || '').split(' ')[0]}
          basePath={basePath}
          signatureCount={signatureCount}
          docRequests={feed.docRequests}
          paymentCount={feed.paymentRequests.length}
          unread={unread}
          nextEvent={feed.nextEvent}
          onOpenEvent={setOpenEventId}
        />
      )}
      {look === 'fris' && <FrisWeek projectId={project.id} basePath={basePath} onOpenEvent={setOpenEventId} />}

      {/* Header with project info */}
      {look !== 'fris' && <div className="dash-header">
        <div className="dash-header__info">
          {project.logo_url && <img src={project.logo_url} alt={project.name + ' logo'} className="dash-header__logo" />}
          <div>
            <h1>{project.name}</h1>
            {project.tagline && <p className="dash-header__tagline">{project.tagline}</p>}
          </div>
        </div>
        {project.description && (
          <button className="btn-secondary btn-sm" onClick={() => setInfoOpen(true)}>
            <i className="fa-solid fa-circle-info" /> Over dit project
          </button>
        )}
        <div className="view-header__tools dash-header__tools">
          <PageSearch />
          <PageBell />
        </div>
      </div>}

      {/* Stats row — meteen onder de header voor projectcontext in één oogopslag */}
      <div className="dash-stats">
        <div className="dash-stat" onClick={() => navigate(`${basePath}/members`)} role="button" tabIndex={0}>
          <i className="fa-solid fa-user-tag dash-stat__icon" style={{ color: navColor('mijn-dossier') }} />
          <span className="dash-stat__value">{ROLE_LABELS[role] || role}</span>
          <span className="dash-stat__label">Jouw rol</span>
        </div>
        <div className="dash-stat" onClick={() => navigate(`${basePath}/members`)} role="button" tabIndex={0}>
          <i className="fa-solid fa-users dash-stat__icon" style={{ color: navColor('members') }} />
          <span className="dash-stat__value">{feed.stats.members}</span>
          <span className="dash-stat__label">Leden</span>
        </div>
        <div className="dash-stat" onClick={() => navigate(`${basePath}/community?filter=team`)} role="button" tabIndex={0}>
          <i className="fa-solid fa-bullhorn dash-stat__icon" style={{ color: navColor('updates') }} />
          <span className="dash-stat__value">{feed.stats.updates}</span>
          <span className="dash-stat__label">Nieuws</span>
        </div>
        {featureEnabled('roadmap') && (
          <div className="dash-stat" onClick={() => navigate(`${basePath}/roadmap`)} role="button" tabIndex={0}>
            <i className="fa-solid fa-road dash-stat__icon" style={{ color: navColor('roadmap') }} />
            <span className="dash-stat__value">{activePhase?.subtitle || activePhase?.name || ''}</span>
            <span className="dash-stat__label">Fase</span>
          </div>
        )}
      </div>

      {/* Guest/aspirant statusstrip — passieve info, compact zodat het niet
          concurreert met de actie-sectie eronder. */}
      {role === 'guest' && (
        <div className="dash-status-strip">
          <i className="fa-solid fa-clock dash-status-strip__icon" />
          <span>Je aanvraag wordt beoordeeld. Openbaar nieuws en documenten kun je alvast bekijken.</span>
        </div>
      )}
      {role === 'aspirant' && (
        <div className="dash-status-strip">
          <i className="fa-solid fa-seedling dash-status-strip__icon" style={{ color: 'var(--accent-green)' }} />
          <span>Welkom als aspirant-lid. Kijk gerust rond en maak kennis met de groep.</span>
        </div>
      )}

      {/* Alle "actie vereist" items in één sectie zodat het dashboard rustiger
          leest. Volgorde staat in actionItems hierboven; > COLLAPSE_THRESHOLD
          items wordt de rest ingeklapt achter "Toon alle". */}
      {actionItems.length > 0 && (
        <div className="dash-actions">
          <div className="dash-actions__header">
            <h3 className="dash-actions__title">Wat wacht op jou</h3>
            <span className="dash-actions__count">{actionItems.length}</span>
          </div>
          {visibleActions.map((item) => (
            <div key={item.id} className="dash-intake-alert" onClick={item.onClick} role="button" tabIndex={0}>
              <div className="dash-intake-alert__icon" style={item.iconStyle || undefined}>
                <i className={`fa-solid ${item.iconClass}`} />
              </div>
              <div className="dash-intake-alert__text">
                <strong>{item.title}</strong>
                <span>{item.subtitle}</span>
              </div>
              {item.onDismiss && (
                <button
                  type="button"
                  className="dash-intake-alert__dismiss"
                  onClick={(e) => { e.stopPropagation(); item.onDismiss() }}
                  aria-label="Verzoek verbergen"
                  title="Verbergen"
                >
                  <i className="fa-solid fa-xmark" />
                </button>
              )}
              <i className="fa-solid fa-arrow-right dash-intake-alert__arrow" />
            </div>
          ))}
          {!showAllActions && hiddenCount > 0 && (
            <button className="dash-actions__more" onClick={() => setShowAllActions(true)}>
              <i className="fa-solid fa-chevron-down" /> Toon alle {actionItems.length}
            </button>
          )}
          {showAllActions && actionItems.length > COLLAPSE_THRESHOLD && (
            <button className="dash-actions__more" onClick={() => setShowAllActions(false)}>
              <i className="fa-solid fa-chevron-up" /> Toon minder
            </button>
          )}
        </div>
      )}

      {/* Welkomststappen voor nieuwe leden (profiel afmaken, prikbord, roadmap) */}
      {/* In de klik-demo geen welkomstchecklist: een bezoeker kan de stappen
          toch niet afvinken, en het leidt af van waar de demo over gaat. */}
      {!readOnly && <MemberWelcome />}

      {/* What is going on: the same rows as on the board and Events, each group
          under a plain grey heading. A row opens the item, a heading its page. */}
      <div className="dash-list">
        <MyActions
          projectId={project.id}
          onOpenMeeting={setOpenEventId}
          onHead={() => navigate(`${basePath}/events?tab=vergaderingen`)}
        />

        {feed.nextEvent && (
          <section className="dash-list__sec">
            <button type="button" className="dash-list__head" onClick={() => navigate(`${basePath}/events`)}>
              Binnenkort <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </button>
            <button type="button" className="feed-event dash-list__row" onClick={() => setOpenEventId(feed.nextEvent.id)}>
              <DateBlock date={feed.nextEvent.date} />
              <span className="feed-event__body">
                <strong>{feed.nextEvent.title}</strong>
                <span>
                  {new Date(feed.nextEvent.date).toLocaleDateString('nl-NL', { weekday: 'short' })} {new Date(feed.nextEvent.date).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}
                  {feed.nextEvent.location ? ` · ${feed.nextEvent.location.split(',')[0].trim()}` : ''}
                </span>
              </span>
              <i className="fa-solid fa-chevron-right feed-event__chev" aria-hidden="true" />
            </button>
          </section>
        )}

        {feed.latestUpdate && (
          <section className="dash-list__sec">
            <button type="button" className="dash-list__head" onClick={() => navigate(`${basePath}/community?filter=team`)}>
              Laatste update <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </button>
            <button type="button" className="feed-event dash-list__row" onClick={() => setOpenUpdateId(feed.latestUpdate.id)}>
              <span className="dash-list__tile" style={{ '--tile-c': 'var(--accent-blue)' }}><i className="fa-solid fa-bullhorn" aria-hidden="true" /></span>
              <span className="feed-event__body">
                <strong>{feed.latestUpdate.title}</strong>
                <span>{feed.latestUpdate.author?.full_name} · {timeAgo(feed.latestUpdate.created_at)}</span>
              </span>
              <i className="fa-solid fa-chevron-right feed-event__chev" aria-hidden="true" />
            </button>
          </section>
        )}

        {feed.latestPosts.length > 0 && (
          <section className="dash-list__sec">
            <button type="button" className="dash-list__head" onClick={() => navigate(`${basePath}/community`)}>
              Prikbord <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </button>
            {feed.latestPosts.map(p => (
              <button key={p.id} type="button" className="dash-list__post" onClick={() => navigate(`${basePath}/community`)}>
                {p.author?.avatar_url
                  ? <img src={p.author.avatar_url} alt="" className="dash-list__avatar" />
                  : <span className="dash-list__avatar dash-list__avatar--placeholder">{(p.author?.full_name || 'U')[0]}</span>}
                <span className="dash-list__post-body">
                  <span className="dash-list__post-text">{p.text}</span>
                  <span className="dash-list__post-meta">{p.author?.full_name}{p.tag ? ` · ${p.tag}` : ''}</span>
                </span>
              </button>
            ))}
          </section>
        )}

        {feed.newMembers.length > 0 && (
          <section className="dash-list__sec">
            <button type="button" className="dash-list__head" onClick={() => navigate(`${basePath}/members`)}>
              Nieuwste leden <i className="fa-solid fa-chevron-right" aria-hidden="true" />
            </button>
            <button type="button" className="dash-list__members" onClick={() => navigate(`${basePath}/members`)}>
              <span className="dash-list__stack">
                {feed.newMembers.slice(0, 6).map(m => (
                  m.profile?.avatar_url
                    ? <img key={m.id} src={m.profile.avatar_url} alt="" className="dash-list__avatar" title={m.profile.full_name} />
                    : <span key={m.id} className="dash-list__avatar dash-list__avatar--placeholder" title={m.profile?.full_name}>{(m.profile?.full_name || '?')[0]}</span>
                ))}
              </span>
              <span className="dash-list__members-text">
                {feed.newMembers.slice(0, 2).map(m => (m.profile?.full_name || '').split(' ')[0]).filter(Boolean).join(', ')}
                {feed.newMembers.length > 2 ? ` en ${feed.newMembers.length - 2} anderen` : ''}
              </span>
            </button>
          </section>
        )}
      </div>

      {openEvent && (
        <EventDetail event={openEvent} onClose={() => setOpenEventId(null)} onRsvp={readOnly ? () => promptDemoSignup() : eventsApi.rsvp}
          onEdit={readOnly ? undefined : (ev) => { setOpenEventId(null); setEditingEvent(ev) }}
          onDelete={async (ev) => { await eventsApi.deleteEvent(ev.id); setOpenEventId(null) }} />
      )}
      {editingEvent && (
        <EventModal
          event={editingEvent}
          onSave={async (data) => { await eventsApi.updateEvent(editingEvent.id, data); setEditingEvent(null) }}
          onClose={() => setEditingEvent(null)}
        />
      )}
      {openUpdate && (
        <UpdateDetail
          update={openUpdate}
          onClose={() => setOpenUpdateId(null)}
          onReaction={readOnly ? () => promptDemoSignup() : updatesApi.toggleReaction}
          canEdit={false}
        />
      )}

      {/* Project info modal */}
      {infoOpen && (
        <div className="modal-overlay" onClick={() => setInfoOpen(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Over {project.name}</h2>
              <button className="modal-close" onClick={() => setInfoOpen(false)} aria-label="Sluiten"><i className="fa-solid fa-xmark" /></button>
            </div>
            <div className="dash-info-modal">
              {project.cover_image_url && (
                <img src={project.cover_image_url} alt={project.name + ' cover'} className="dash-info-modal__cover" />
              )}
              {project.location && (
                <p className="dash-info-modal__location">
                  <i className="fa-solid fa-location-dot" /> {project.location}
                </p>
              )}
              <p className="dash-info-modal__desc">{project.description}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
