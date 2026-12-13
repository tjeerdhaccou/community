import { useEffect, useState } from 'react'

// Phone only: the bell next to the search button on the start page. It opens
// the notifications sheet (NotificationBell stays mounted and listens) and
// shows the unread count it reports.
export default function PageBell() {
  const [unread, setUnread] = useState(() => (typeof window !== 'undefined' && window.__unreadNotifications) || 0)
  useEffect(() => {
    const onCount = (e) => setUnread(e.detail || 0)
    window.addEventListener('notifications-unread', onCount)
    return () => window.removeEventListener('notifications-unread', onCount)
  }, [])
  return (
    <button type="button" className="page-search-btn page-bell-btn"
      aria-label={unread > 0 ? `Meldingen, ${unread} nieuw` : 'Meldingen'}
      onClick={() => window.dispatchEvent(new CustomEvent('open-notifications'))}>
      <i className="fa-solid fa-bell" aria-hidden="true" />
      {unread > 0 && <span className="page-bell-btn__badge" aria-hidden="true">{unread > 9 ? '9+' : unread}</span>}
    </button>
  )
}
