import { useState, useEffect } from 'react'
import { startTour } from '../components/MemberTour'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { logAudit } from '../lib/audit'
import { exportUserData } from '../lib/dataExport'
import {
  isSupported as browserNotifSupported,
  getPermission as getBrowserNotifPermission,
  requestPermission as requestBrowserNotif,
  getUserPreference as getBrowserNotifPref,
  setUserPreference as setBrowserNotifPref,
} from '../lib/browserNotifications'
import { AppSettings } from '../components/AppInstall'
import { useTheme } from '../contexts/ThemeContext'
import { useToast } from '../components/Toast'

// Personal settings: notifications, appearance, this device and your data.
// Mijn profiel is only what other members see of you.
export default function MySettings() {
  const toast = useToast()
  const { profile: authProfile } = useAuth()
  const [exporting, setExporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)

  // Notification preferences
  const [notifPrefs, setNotifPrefs] = useState({
    pref_updates: 'all', pref_prikbord: 'all', pref_events: 'all', pref_documents: 'all', pref_chat: 'all', pref_chat_groups: 'weekly', mute_until: null,
  })
  const [prefsLoaded, setPrefsLoaded] = useState(false)

  // Desktop notifications: gecombineerde state (user-pref AAN + browser-permission GRANTED)
  const [desktopNotif, setDesktopNotif] = useState(false)
  useEffect(() => {
    if (!browserNotifSupported()) return
    setDesktopNotif(getBrowserNotifPref() && getBrowserNotifPermission() === 'granted')
  }, [])

  async function toggleDesktopNotif(enabled) {
    if (!enabled) {
      setBrowserNotifPref(false)
      setDesktopNotif(false)
      return
    }
    const result = await requestBrowserNotif()
    if (result === 'granted') {
      setBrowserNotifPref(true)
      setDesktopNotif(true)
    } else {
      setBrowserNotifPref(false)
      setDesktopNotif(false)
    }
  }


  // Scroll naar #notif-section als de welkomstkaart daarheen linkt.
  useEffect(() => {
    if (window.location.hash !== '#notif-section') return
    const t = setTimeout(() => {
      document.getElementById('notif-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 300)
    return () => clearTimeout(t)
  }, [])

  // Load notification preferences
  useEffect(() => {
    if (!authProfile?.id) return
    supabase.from('notification_preferences').select('*').eq('profile_id', authProfile.id).maybeSingle()
      .then(({ data }) => {
        if (data) setNotifPrefs(data)
        setPrefsLoaded(true)
      })
  }, [authProfile?.id])

  async function saveNotifPrefs(updates) {
    const newPrefs = { ...notifPrefs, ...updates }
    setNotifPrefs(newPrefs)
    const { error } = await supabase.from('notification_preferences').upsert({
      profile_id: authProfile.id,
      pref_updates: newPrefs.pref_updates,
      pref_prikbord: newPrefs.pref_prikbord,
      pref_events: newPrefs.pref_events,
      pref_documents: newPrefs.pref_documents,
      pref_chat: newPrefs.pref_chat,
      pref_chat_groups: newPrefs.pref_chat_groups,
      mute_until: newPrefs.mute_until,
    }, { onConflict: 'profile_id' })
    if (error) console.error('Error saving notification preferences:', error)
  }


  async function handleExportData() {
    setExporting(true)
    try {
      await exportUserData(authProfile.id)
      logAudit('user.data_exported', 'profile', { resourceId: authProfile.id })
    } catch (err) {
      console.error('Export failed:', err)
      toast.error('Data exporteren mislukt. Probeer het opnieuw.')
    } finally {
      setExporting(false)
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true)
    try {
      const userId = authProfile.id
      logAudit('user.account_deleted', 'profile', { resourceId: userId })

      // Delete all user content
      await Promise.all([
        supabase.from('comments').delete().eq('author_id', userId),
        supabase.from('posts').delete().eq('author_id', userId),
        supabase.from('updates').delete().eq('author_id', userId),
        supabase.from('memberships').delete().eq('profile_id', userId),
      ])

      // Delete profile
      await supabase.from('profiles').delete().eq('id', userId)

      // Sign out
      await supabase.auth.signOut()
      window.location.href = '/login'
    } catch (err) {
      console.error('Account deletion failed:', err)
      toast.error('Account verwijderen mislukt. Neem contact op met privacy@crowdbuilding.com.')
      setDeleting(false)
    }
  }


  return (
    <div className="view-profile view-settings-me">
      <div className="view-header">
        <h1>Instellingen</h1>
      </div>

      <div className="profile-form">
      {/* Notification preferences */}
      <div className="profile-section" id="notif-section">
        <h3 className="profile-section__title">
          <i className="fa-solid fa-bell" /> Meldingen
        </h3>

        {[
          { key: 'pref_updates', label: 'Projectnieuws', icon: 'fa-solid fa-bullhorn', desc: 'Nieuwe aankondigingen over het project' },
          { key: 'pref_prikbord', label: 'Prikbord', icon: 'fa-solid fa-thumbtack', desc: 'Nieuwe berichten en reacties' },
          { key: 'pref_events', label: 'Events', icon: 'fa-solid fa-calendar-check', desc: 'Nieuwe events' },
          { key: 'pref_documents', label: 'Documenten', icon: 'fa-solid fa-folder-open', desc: 'Nieuwe documenten' },
          { key: 'pref_chat', label: 'Chat', icon: 'fa-solid fa-comments', desc: 'Privéberichten en @vermeldingen die je niet gelezen hebt' },
        ].map(cat => (
          <div key={cat.key} className="notif-pref-row">
            <div className="notif-pref-row__info">
              <i className={cat.icon} />
              <div>
                <span className="notif-pref-row__label">{cat.label}</span>
                <span className="notif-pref-row__desc">{cat.desc}</span>
              </div>
            </div>
            <select
              value={notifPrefs[cat.key]}
              onChange={e => saveNotifPrefs({ [cat.key]: e.target.value })}
            >
              <option value="all">Alles</option>
              <option value="mentions">Vermeldingen</option>
              <option value="mute">Uit</option>
            </select>
          </div>
        ))}

        {/* Groepen apart: daar gaat het om meelezen, niet om iets dat aan jou
            persoonlijk gericht is. Vandaar een frequentie i.p.v. aan/uit. */}
        <div className="notif-pref-row">
          <div className="notif-pref-row__info">
            <i className="fa-solid fa-user-group" />
            <div>
              <span className="notif-pref-row__label">Groepsberichten</span>
              <span className="notif-pref-row__desc">
                Overzicht van nieuwe berichten in je groepen. Je krijgt alleen mail als er iets nieuws is.
              </span>
            </div>
          </div>
          <select
            value={notifPrefs.pref_chat_groups}
            onChange={e => saveNotifPrefs({ pref_chat_groups: e.target.value })}
          >
            <option value="direct">Direct</option>
            <option value="daily">Dagelijks</option>
            <option value="weekly">Wekelijks</option>
            <option value="never">Nooit</option>
          </select>
        </div>

        {browserNotifSupported() && (
          <div className="notif-pref-row">
            <div className="notif-pref-row__info">
              <i className="fa-solid fa-desktop" />
              <div>
                <span className="notif-pref-row__label">Desktop-meldingen</span>
                <span className="notif-pref-row__desc">
                  {getBrowserNotifPermission() === 'denied'
                    ? 'Geblokkeerd in je browser. Pas dit aan in je browserinstellingen'
                    : 'Pop-up in je browser bij nieuwe activiteit (tab moet open zijn)'}
                </span>
              </div>
            </div>
            <input
              type="checkbox"
              checked={desktopNotif}
              disabled={getBrowserNotifPermission() === 'denied'}
              onChange={e => toggleDesktopNotif(e.target.checked)}
              style={{ width: 20, height: 20, cursor: 'pointer' }}
            />
          </div>
        )}

        <div className="notif-pref-row notif-pref-row--mute">
          <div className="notif-pref-row__info">
            <i className="fa-solid fa-moon" />
            <div>
              <span className="notif-pref-row__label">Vakantie-modus</span>
              <span className="notif-pref-row__desc">Pauzeer alle notificaties tot een datum</span>
            </div>
          </div>
          <input
            type="date"
            value={notifPrefs.mute_until ? new Date(notifPrefs.mute_until).toISOString().split('T')[0] : ''}
            onChange={e => saveNotifPrefs({ mute_until: e.target.value ? new Date(e.target.value).toISOString() : null })}
            min={new Date().toISOString().split('T')[0]}
          />
        </div>

        {notifPrefs.mute_until && new Date(notifPrefs.mute_until) > new Date() && (
          <div className="notif-mute-active">
            <i className="fa-solid fa-moon" />
            <span>Meldingen gepauzeerd tot {new Date(notifPrefs.mute_until).toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })}</span>
            <button className="btn-secondary btn-sm" onClick={() => saveNotifPrefs({ mute_until: null })}>
              Hervatten
            </button>
          </div>
        )}
      </div>

      <WeergaveSection />

      <div className="profile-section">
        <h3 className="profile-section__title"><i className="fa-solid fa-route" /> Rondleiding</h3>
        <button type="button" className="btn-secondary" onClick={startTour}>
          Rondleiding starten
        </button>
      </div>

      {/* Installeren als app en meldingen op dit apparaat */}
      <AppSettings />

      {/* Privacy & Data */}
      <div className="profile-section">
        <h3 className="profile-section__title">
          <i className="fa-solid fa-shield-halved" /> Privacy & gegevens
        </h3>
        <p style={{ fontSize: 'var(--type-text)', color: 'var(--text-secondary)', marginBottom: 16 }}>
          Op grond van de AVG heb je recht op inzage en verwijdering van je gegevens.
          Lees onze <a href="/privacy">privacyverklaring</a>.
        </p>

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-secondary"
            onClick={handleExportData}
            disabled={exporting}
          >
            <i className="fa-solid fa-download" />
            {exporting ? 'Exporteren...' : 'Mijn gegevens downloaden'}
          </button>

          <button
            type="button"
            className="btn-danger"
            onClick={() => setShowDeleteConfirm(true)}
          >
            <i className="fa-solid fa-trash" /> Account verwijderen
          </button>
        </div>

        {showDeleteConfirm && (
          <div className="cl-card" style={{
            marginTop: 16, padding: 16, border: '1px solid var(--accent-red)', borderRadius: 'var(--radius-md)',
            // anders tekent de Fris-tegelrand (outline) grijs over de rode rand
            outline: 'none',
          }}>
            <p style={{ fontWeight: 600, color: 'var(--accent-red)', marginBottom: 8 }}>
              Weet je het zeker?
            </p>
            <p style={{ fontSize: 'var(--type-text)', color: 'var(--text-secondary)', marginBottom: 16 }}>
              Al je berichten, reacties, nieuwsberichten en lidmaatschappen worden permanent verwijderd.
              Dit kan niet ongedaan worden gemaakt.
            </p>
            <div style={{ display: 'flex', gap: 12 }}>
              <button
                type="button"
                className="btn-danger"
                onClick={handleDeleteAccount}
                disabled={deleting}
              >
                {deleting ? 'Verwijderen...' : 'Definitief verwijderen'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setShowDeleteConfirm(false)}
              >
                Annuleren
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

// Light or dark: by default the app follows the device. Saved per project on this device.
function WeergaveSection() {
  const { mode, setMode, scoped } = useTheme()
  if (!scoped) return null
  const options = [['auto', 'Automatisch'], ['light', 'Licht'], ['dark', 'Donker']]
  return (
    <div className="profile-section">
      <h3 className="profile-section__title"><i className="fa-solid fa-circle-half-stroke" /> Weergave</h3>
      <div className="seg-tabs profile-weergave" role="radiogroup" aria-label="Weergave">
        {options.map(([key, label]) => (
          <button key={key} type="button" role="radio" aria-checked={mode === key}
            className={`seg-tab ${mode === key ? 'seg-tab--active' : ''}`} onClick={() => setMode(key)}>
            {label}
          </button>
        ))}
      </div>
      <p className="profile-weergave__hint">Automatisch volgt de instelling van je telefoon of computer.</p>
    </div>
  )
}
