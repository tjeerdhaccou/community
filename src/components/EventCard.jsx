import { EVENT_TYPE_MAP } from '../lib/constants'
import DateBlock from './DateBlock'
import { isMeeting, meetingLabel } from '../lib/meetings'

const DAYS_SHORT = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za']

export default function EventCard({ event, onRsvp, onClick }) {
  const date = new Date(event.date)
  const dayName = DAYS_SHORT[date.getDay()]
  const startTime = date.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  const endDate = new Date(date.getTime() + (event.duration_hours || 2) * 60 * 60 * 1000)
  const endTime = endDate.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
  const isPast = date < new Date()
  const typeInfo = EVENT_TYPE_MAP[event.event_type]

  const shortLocation = event.location
    ? event.location.split(',').slice(0, 1).join('').trim()
    : null

  const goingRsvps = (event.event_rsvps || []).filter(r => r.status === 'going')
  const avatarsToShow = goingRsvps.slice(0, 4)
  const extraCount = goingRsvps.length - avatarsToShow.length
  const spotsLeft = event.max_attendees ? event.max_attendees - (event.going_count || 0) : null
  const almostFull = spotsLeft !== null && spotsLeft <= 3 && spotsLeft > 0

  function handleQuickRsvp(e) {
    e.stopPropagation()
    if (!onRsvp) return
    if (event.my_rsvp === 'going') {
      onRsvp(event.id, null)
    } else {
      onRsvp(event.id, 'going')
    }
  }

  // Everything about when, where and what on one grey line.
  const meeting = isMeeting(event)
  // A past meeting shows what came out of it instead of when and where.
  const meta = (meeting && isPast ? [
    meetingLabel(event),
    event.has_minutes ? 'Verslag' : 'Nog geen verslag',
    event.decision_count ? `${event.decision_count} ${event.decision_count === 1 ? 'besluit' : 'besluiten'}` : null,
    event.open_action_count ? `${event.open_action_count} open` : null,
  ] : [
    `${dayName} ${startTime}–${endTime}`,
    event.online_url ? 'Online' : shortLocation,
    meeting ? meetingLabel(event) : typeInfo?.label,
    event.visibility === 'public' ? 'Iedereen' : null,
  ]).filter(Boolean).join(' · ')
  const going = event.going_count || 0

  return (
    <article className={`event-card event-card--v2 ${isPast ? 'event-card--past' : ''}`} onClick={onClick} data-tour={isPast ? undefined : 'event-card'}>
      <DateBlock date={event.date} />

      <div className="event-card__body">
        <h3 className="event-card__title">{event.title}</h3>
        <p className="event-card__meta-line">{meta}</p>

        <div className="event-card__footer">
          <div className="event-card__footer-left">
            {avatarsToShow.length > 0 && (
              <div className="event-card__avatar-stack">
                {avatarsToShow.map((r, i) => (
                  r.profile?.avatar_url ? (
                    <img key={i} src={r.profile.avatar_url} alt="" className="event-card__avatar" />
                  ) : (
                    <div key={i} className="event-card__avatar event-card__avatar--placeholder">
                      {(r.profile?.full_name || '?')[0]}
                    </div>
                  )
                ))}
                {extraCount > 0 && (
                  <div className="event-card__avatar event-card__avatar--more">+{extraCount}</div>
                )}
              </div>
            )}
            <span className="event-card__count">
              {avatarsToShow.length === 0 && <i className="fa-solid fa-user" aria-hidden="true" />}
              {event.max_attendees ? `${going} van ${event.max_attendees}` : going}
            </span>
            {almostFull && (
              <span className="event-card__spots">Nog {spotsLeft} {spotsLeft === 1 ? 'plek' : 'plekken'}</span>
            )}
            {event.file_count > 0 && (
              <span className="event-card__docs">
                <i className="fa-solid fa-paperclip" /> {event.file_count}
              </span>
            )}
          </div>

          {!isPast && (
            <button
              className={`event-card__rsvp-btn ${event.my_rsvp === 'going' ? 'event-card__rsvp-btn--going' : ''}`}
              onClick={handleQuickRsvp}
            >
              {event.my_rsvp === 'going' ? (
                <><i className="fa-solid fa-check" /> Aangemeld</>
              ) : (
                'Aanmelden'
              )}
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
