import { useState, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useNotifications } from '../hooks/useNotifications'
import { useProject } from '../contexts/ProjectContext'
import { NOTIFICATION_CONFIG, timeAgo, accentColor } from '../lib/constants'

export default function NotificationBell() {
  const { project, basePath } = useProject()
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications(project?.id)
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()

  // Close on outside click
  useEffect(() => {
    if (!open) return
    function handleClick(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [open])

  // The phone has no bell in the top bar: the More sheet opens the list and
  // shows the unread count, which it reads from this event.
  useEffect(() => {
    const onOpen = () => setOpen(true)
    window.addEventListener('open-notifications', onOpen)
    return () => window.removeEventListener('open-notifications', onOpen)
  }, [])
  useEffect(() => {
    window.__unreadNotifications = unreadCount
    window.dispatchEvent(new CustomEvent('notifications-unread', { detail: unreadCount }))
  }, [unreadCount])

  // Phone: the backdrop cannot reach the status bar strip, which iOS paints in
  // the page colour. While the sheet is open, give that strip the dimmed colour
  // so it does not stay a light bar above a grey page.
  useEffect(() => {
    if (!open || !window.matchMedia('(max-width: 768px)').matches) return
    const html = document.documentElement
    const body = document.body
    const meta = document.querySelector('meta[name="theme-color"]')
    const prev = { html: html.style.backgroundColor, body: body.style.backgroundColor, meta: meta?.content }
    const bg = getComputedStyle(body).backgroundColor
    const rgb = (bg.match(/[\d.]+/g) || [255, 255, 255]).slice(0, 3).map(Number)
    const dim = `rgb(${rgb.map((v) => Math.round(v * 0.6)).join(', ')})`
    body.style.backgroundColor = bg
    html.style.backgroundColor = dim
    if (meta) meta.content = dim
    return () => {
      html.style.backgroundColor = prev.html
      body.style.backgroundColor = prev.body
      if (meta && prev.meta) meta.content = prev.meta
    }
  }, [open])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  function handleClick(notification) {
    markAsRead(notification.id)
    setOpen(false)

    // Navigate to related content
    const { related_type, related_id } = notification
    if (related_type === 'proposal') navigate(`${basePath}/besluiten/${related_id}`)
    else if (related_type === 'post') navigate(`${basePath}/community`)
    else if (related_type === 'update') navigate(`${basePath}/updates`)
    else if (related_type === 'event') navigate(`${basePath}/events`)
    else if (related_type === 'document') navigate(`${basePath}/documenten`)
    else if (related_type === 'document_request' && notification.type === 'document_request_submitted') navigate(`${basePath}/members`)
    else if (related_type === 'document_request') navigate(`${basePath}/documenten?tab=mijn`)
    else if (related_type === 'signature_request') navigate(`${basePath}/mijn-documenten`)
    else if (related_type === 'comment') navigate(`${basePath}/community`)
    else if (related_type === 'payment_request' && notification.type === 'payment_request_sent') navigate(`/verzoeken/${related_id}`)
    else navigate(basePath)
  }

  function handleMarkAll() {
    markAllAsRead()
  }

  return (
    <div className="notification-bell" ref={ref}>
      <button
        className={`notification-bell__trigger ${unreadCount > 0 ? 'notification-bell__trigger--has-unread' : ''}`}
        onClick={() => setOpen(!open)}
        title="Meldingen"
        aria-label="Meldingen"
      >
        <i className="fa-solid fa-bell" />
        {unreadCount > 0 && (
          <span className="notification-bell__badge">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Phone: a dimmed backdrop behind the list, which there is a sheet from the bottom. */}
      {open && <div className="notification-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      {open && (
        <div className="notification-dropdown" role="dialog" aria-label="Meldingen">
          <div className="notification-dropdown__header">
            <h3>Meldingen</h3>
            {unreadCount > 0 && (
              <button className="notification-dropdown__mark-all" onClick={handleMarkAll}>
                Alles gelezen
              </button>
            )}
            <button className="notification-dropdown__close" onClick={() => setOpen(false)} aria-label="Sluiten">
              <i className="fa-solid fa-xmark" />
            </button>
          </div>

          <div className="notification-dropdown__list">
            {notifications.length === 0 ? (
              <div className="notification-dropdown__empty">
                <i className="fa-regular fa-bell-slash" />
                <p>Geen meldingen</p>
              </div>
            ) : (
              notifications.slice(0, 20).map(n => (
                <NotificationItem key={n.id} notification={n} onClick={() => handleClick(n)} />
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function NotificationItem({ notification, onClick }) {
  const config = NOTIFICATION_CONFIG[notification.type] || NOTIFICATION_CONFIG.comment
  const initials = (notification.actor?.full_name || '?').split(' ').map(w => w[0]).join('').slice(0, 2)

  return (
    <div
      className={`notification-item ${!notification.is_read ? 'notification-item--unread' : ''}`}
      onClick={onClick}
      role="button"
      tabIndex={0}
    >
      <div className="notification-item__avatar">
        {notification.actor?.avatar_url ? (
          <img src={notification.actor.avatar_url} alt={notification.actor.full_name || ''} />
        ) : (
          <div className="notification-item__avatar-placeholder" style={{ background: accentColor(config.color) }}>
            {notification.actor ? initials : <i className={config.icon} />}
          </div>
        )}
      </div>

      <div className="notification-item__content">
        <p className="notification-item__text">{notification.title}</p>
        {notification.body && (
          <p className="notification-item__body">{notification.body}</p>
        )}
        <span className="notification-item__time">{timeAgo(notification.created_at)}</span>
      </div>

      <div className="notification-item__indicator">
        <i className={config.icon} style={{ color: accentColor(config.color) }} />
        {!notification.is_read && <span className="notification-item__dot" />}
      </div>
    </div>
  )
}
