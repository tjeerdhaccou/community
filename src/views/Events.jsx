import { useState, useMemo, useEffect } from 'react'
import PageSearch from '../components/PageSearch'
import { useSearchParams } from 'react-router-dom'
import { useProject } from '../contexts/ProjectContext'
import { useAuth } from '../contexts/AuthContext'
import { useEvents } from '../hooks/useEvents'
import { markSeen } from '../hooks/useUnreadIndicators'
import { canDo } from '../lib/permissions'
import { promptDemoSignup } from '../lib/demo'
import { EVENT_TYPES } from '../lib/constants'
import EventCard from '../components/EventCard'
import EventModal from '../components/EventModal'
import EventDetail from '../components/EventDetail'
import ConfirmModal from '../components/ConfirmModal'
import { useToast } from '../components/Toast'
import CollapsibleTagFilter from '../components/CollapsibleTagFilter'
import { useWorkgroups } from '../hooks/useWorkgroups'
import { isMeeting, meetingLabel, organiserChoices } from '../lib/meetings'

const FILTER_TYPES = [{ key: 'alles', label: 'Alles' }, ...EVENT_TYPES]

function groupByDate(events) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const tomorrow = new Date(today.getTime() + 86400000)
  const nextWeek = new Date(today.getTime() + 7 * 86400000)
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1)

  const groups = []
  const buckets = {
    'Vandaag': [],
    'Morgen': [],
    'Deze week': [],
    'Volgende week': [],
  }
  const monthBuckets = {}

  events.forEach(e => {
    const d = new Date(e.date)
    if (d >= today && d < tomorrow) {
      buckets['Vandaag'].push(e)
    } else if (d >= tomorrow && d < new Date(tomorrow.getTime() + 86400000)) {
      buckets['Morgen'].push(e)
    } else if (d < nextWeek) {
      buckets['Deze week'].push(e)
    } else if (d < new Date(nextWeek.getTime() + 7 * 86400000)) {
      buckets['Volgende week'].push(e)
    } else {
      const monthKey = d.toLocaleDateString('nl-NL', { month: 'long', year: 'numeric' })
      if (!monthBuckets[monthKey]) monthBuckets[monthKey] = []
      monthBuckets[monthKey].push(e)
    }
  })

  Object.entries(buckets).forEach(([label, items]) => {
    if (items.length > 0) groups.push({ label, events: items })
  })
  Object.entries(monthBuckets).forEach(([label, items]) => {
    groups.push({ label: label.charAt(0).toUpperCase() + label.slice(1), events: items })
  })

  return groups
}

export default function Events() {
  const { project, role, readOnly } = useProject()
  const { user } = useAuth()

  // Sidebar-dot uitschakelen zodra het lid deze pagina heeft geopend.
  const { upcoming, past, loading, createEvent, updateEvent, deleteEvent, rsvp, refetch } = useEvents()
  // Again when the list grows while open (an event you just made yourself).
  useEffect(() => {
    if (project?.id) markSeen(project.id, 'events')
  }, [project?.id, upcoming.length])
  const { allWorkgroups, myWorkgroups } = useWorkgroups()
  // Moderators create every event; board and group members their own meetings.
  const canCreate = canDo(role, 'create_meeting') || organiserChoices(role, myWorkgroups, allWorkgroups).length > 0
  const [meetingFilter, setMeetingFilter] = useState('alle')
  // In de demo is RSVP'en read-only: toon in plaats daarvan de prompt.
  const onRsvp = readOnly ? () => promptDemoSignup() : rsvp
  const [searchParams, setSearchParams] = useSearchParams()
  // Re-open modal automatically if there's a saved draft (user navigated away mid-edit)
  const [modalOpen, setModalOpen] = useState(() => {
    try { return !!localStorage.getItem('ev-draft-new') } catch { return false }
  })
  const [editingEvent, setEditingEvent] = useState(null)
  const [selectedEvent, setSelectedEvent] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null) // event being deleted
  const [typeFilter, setTypeFilter] = useState('alles')
  const [tab, setTab] = useState(() => searchParams.get('tab') === 'vergaderingen' ? 'meetings' : 'upcoming') // upcoming | past | meetings
  const toast = useToast()

  const allEvents = [...upcoming, ...past]
  const activeSelected = selectedEvent ? allEvents.find(e => e.id === selectedEvent.id) || selectedEvent : null

  // Auto-open event from ?open= query param
  useEffect(() => {
    const openId = searchParams.get('open')
    if (openId && allEvents.length > 0 && !selectedEvent) {
      const found = allEvents.find(e => e.id === openId)
      if (found) {
        setSelectedEvent(found)
        setSearchParams({}, { replace: true })
      }
    }
  }, [searchParams, allEvents, selectedEvent, setSearchParams])

  // Filter by visibility — public is voor iedereen, members vereist aspirant+
  const visibleUpcoming = useMemo(() => {
    return upcoming.filter(e => {
      if (!e.visibility || e.visibility === 'public') return true
      return canDo(role, 'view_events')
    })
  }, [upcoming, role])

  const visiblePast = useMemo(() => {
    return past.filter(e => {
      if (!e.visibility || e.visibility === 'public') return true
      return canDo(role, 'view_events')
    })
  }, [past, role])

  const filteredUpcoming = useMemo(() =>
    typeFilter === 'alles' ? visibleUpcoming : visibleUpcoming.filter(e => e.event_type === typeFilter)
  , [visibleUpcoming, typeFilter])

  const filteredPast = useMemo(() =>
    typeFilter === 'alles' ? visiblePast : visiblePast.filter(e => e.event_type === typeFilter)
  , [visiblePast, typeFilter])

  const dateGroups = useMemo(() => groupByDate(filteredUpcoming), [filteredUpcoming])

  // Meetings tab: coming and past meetings, filtered by who holds them.
  const meetingLabels = useMemo(() => {
    const all = [...visibleUpcoming, ...visiblePast].filter(isMeeting).map(meetingLabel)
    return [...new Set(all)]
  }, [visibleUpcoming, visiblePast])
  const byMeetingFilter = e => isMeeting(e) && (meetingFilter === 'alle' || meetingLabel(e) === meetingFilter)
  const meetingsComing = visibleUpcoming.filter(byMeetingFilter)
  const meetingsPast = visiblePast.filter(byMeetingFilter).reverse()

  // Switching tab drops a type filter that has nothing in the other tab.
  function switchTab(next) {
    if (next === 'meetings') { setTab(next); return }
    const inTab = next === 'past' ? visiblePast : visibleUpcoming
    if (typeFilter !== 'alles' && !inTab.some(e => e.event_type === typeFilter)) setTypeFilter('alles')
    setTab(next)
  }

  // Only the types that occur in the open tab (Aankomend or Afgelopen), plus the
  // active one so it can still be left.
  const filterTypes = useMemo(() => {
    const inTab = tab === 'past' ? visiblePast : visibleUpcoming
    return FILTER_TYPES.filter(t => t.key === 'alles' || t.key === typeFilter || inTab.some(e => e.event_type === t.key))
  }, [tab, visiblePast, visibleUpcoming, typeFilter])

  function handleEdit(event) {
    setSelectedEvent(null)
    setEditingEvent(event)
  }

  async function handleSaveEdit(data) {
    await updateEvent(editingEvent.id, data)
    setEditingEvent(null)
  }

  function handleDelete(event) {
    // Close edit modal first so the confirm dialog isn't stacked on top
    setEditingEvent(null)
    setConfirmDelete(event)
  }

  async function confirmDeleteEvent() {
    if (!confirmDelete) return
    try {
      await deleteEvent(confirmDelete.id)
      if (selectedEvent?.id === confirmDelete.id) setSelectedEvent(null)
      toast.success('Event verwijderd')
    } catch (err) {
      toast.error(err.message || 'Verwijderen mislukt')
    } finally {
      setConfirmDelete(null)
    }
  }

  return (
    <div className="view-events">
      <div className="view-header">
        <div className="view-header__row">
          <h1>Events</h1>
          <div className="view-header__tools">
            <PageSearch />
            {canCreate && (
              <button className="btn-primary" onClick={() => setModalOpen(true)}>
                <i className="fa-solid fa-plus" /> Nieuw event
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabs + type filter on one row */}
      <div className="events-filter-row">
        <div className={`seg-tabs${meetingLabels.length > 0 ? ' seg-tabs--three' : ''}`}>
          <button className={`seg-tab ${tab === 'upcoming' ? 'seg-tab--active' : ''}`} onClick={() => switchTab('upcoming')}>
            Aankomend {visibleUpcoming.length > 0 && <span className="seg-tab__count">{visibleUpcoming.length}</span>}
          </button>
          <button className={`seg-tab ${tab === 'past' ? 'seg-tab--active' : ''}`} onClick={() => switchTab('past')}>
            Afgelopen
          </button>
          {meetingLabels.length > 0 && (
            <button className={`seg-tab ${tab === 'meetings' ? 'seg-tab--active' : ''}`} onClick={() => switchTab('meetings')}>
              Vergaderingen
            </button>
          )}
        </div>

        {tab === 'meetings' ? (meetingLabels.length > 1 && (
          <CollapsibleTagFilter>
            {['alle', ...meetingLabels].map(l => (
              <button
                key={l}
                className={`tag-filter__pill ${meetingFilter === l ? 'tag-filter__pill--active' : ''}`}
                onClick={() => setMeetingFilter(l)}
              >
                {l === 'alle' ? 'Alles' : l}
              </button>
            ))}
          </CollapsibleTagFilter>
        )) : filterTypes.length > 1 && (
          <CollapsibleTagFilter>
            {filterTypes.map(t => (
              <button
                key={t.key}
                className={`tag-filter__pill ${typeFilter === t.key ? 'tag-filter__pill--active' : ''}`}
                onClick={() => setTypeFilter(t.key)}
              >
                {t.label}
              </button>
            ))}
          </CollapsibleTagFilter>
        )}
      </div>

      {loading ? (
        <div className="loading-inline"><p>Events laden...</p></div>
      ) : tab === 'meetings' ? (
        <div className="events-feed">
          {meetingsComing.length > 0 && (
            <div className="events-feed__group">
              <h3 className="events-feed__group-label">Komend</h3>
              {meetingsComing.map(event => (
                <EventCard key={event.id} event={event} onRsvp={onRsvp} onClick={() => setSelectedEvent(event)} />
              ))}
            </div>
          )}
          {meetingsPast.length > 0 && (
            <div className="events-feed__group">
              <h3 className="events-feed__group-label">Geweest</h3>
              {meetingsPast.map(event => (
                <EventCard key={event.id} event={event} onClick={() => setSelectedEvent(event)} />
              ))}
            </div>
          )}
        </div>
      ) : tab === 'upcoming' ? (
        dateGroups.length === 0 ? (
          <div className="empty-inline">
            <i className="fa-solid fa-calendar-check" />
            <p>{typeFilter === 'alles' ? 'Geen aankomende events' : 'Geen events van dit type'}</p>
            {canCreate && typeFilter === 'alles' && (
              <button className="btn-secondary" onClick={() => setModalOpen(true)}>Eerste event aanmaken</button>
            )}
          </div>
        ) : (
          <div className="events-feed">
            {dateGroups.map(group => (
              <div key={group.label} className="events-feed__group">
                <h3 className="events-feed__group-label">{group.label}</h3>
                {group.events.map(event => (
                  <EventCard
                    key={event.id}
                    event={event}
                    onRsvp={onRsvp}
                    onClick={() => setSelectedEvent(event)}
                  />
                ))}
              </div>
            ))}
          </div>
        )
      ) : (
        filteredPast.length === 0 ? (
          <div className="empty-inline">
            <i className="fa-solid fa-clock-rotate-left" />
            <p>Geen afgelopen events</p>
          </div>
        ) : (
          <div className="events-feed">
            {filteredPast.map(event => (
              <EventCard key={event.id} event={event} onClick={() => setSelectedEvent(event)} />
            ))}
          </div>
        )
      )}

      {modalOpen && (
        <EventModal onSave={createEvent} onClose={() => setModalOpen(false)} />
      )}

      {editingEvent && (
        <EventModal
          event={editingEvent}
          onSave={handleSaveEdit}
          onClose={() => setEditingEvent(null)}
          onDelete={canDo(role, 'delete_meeting') || (editingEvent?.created_by && editingEvent.created_by === user?.id) ? handleDelete : undefined}
        />
      )}

      {activeSelected && (
        <EventDetail
          event={activeSelected}
          onClose={() => { if (isMeeting(activeSelected)) refetch(); setSelectedEvent(null) }}
          onRsvp={onRsvp}
          onEdit={handleEdit}
          onDelete={async (ev) => { await deleteEvent(ev.id); setSelectedEvent(null) }}
        />
      )}

      {confirmDelete && (
        <ConfirmModal
          message={`Weet je zeker dat je het event "${confirmDelete.title}" wilt verwijderen? Deze actie kan niet ongedaan worden gemaakt.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={confirmDeleteEvent}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}
