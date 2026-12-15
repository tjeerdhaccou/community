import { useEffect, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useProject } from '../contexts/ProjectContext'
import { useToast } from './Toast'
import { safeStorage } from '../lib/safeStorage'
import { installState, onInstallChange, promptInstall, isTouchDevice } from '../lib/install'
import {
  pushSupported, permissionState, currentSubscription, enablePush, disablePush, touchSubscription,
} from '../lib/push'
import './AppInstall.css'

const DISMISS_KEY = 'buuur.install-card.dismissed'
const DISMISS_DAYS = 30

function useInstallState() {
  const [state, setState] = useState(() => installState())
  useEffect(() => onInstallChange(() => setState(installState())), [])
  return state
}

/** Heeft deze browser een push-abonnement? null zolang we het niet weten. */
function usePushSubscribed(userId) {
  const [subscribed, setSubscribed] = useState(null)
  useEffect(() => {
    let active = true
    if (!userId || !pushSupported()) { setSubscribed(false); return undefined }
    currentSubscription()
      .then((sub) => {
        if (!active) return
        if (sub) touchSubscription(userId)
        setSubscribed(!!sub)
      })
      .catch(() => { if (active) setSubscribed(false) })
    return () => { active = false }
  }, [userId])
  return [subscribed, setSubscribed]
}

function IosSteps({ name }) {
  return (
    <ol className="app-install__steps">
      <li>Tik onderin of bovenin je browser op <i className="fa-solid fa-arrow-up-from-bracket" aria-hidden="true" /> <b>Delen</b>.</li>
      <li>Kies <b>Zet op beginscherm</b>.</li>
      <li>Open {name} daarna vanaf je beginscherm.</li>
    </ol>
  )
}

/**
 * Kaart op het dashboard, alleen op telefoon en tablet. Nodigt eerst uit om de
 * app te installeren; draait hij eenmaal als app, dan om meldingen aan te
 * zetten. Wegklikken geldt dertig dagen; de vaste plek is het profiel.
 */
export function InstallCard() {
  const { user } = useAuth()
  const { project } = useProject()
  const toast = useToast()
  const install = useInstallState()
  const [subscribed, setSubscribed] = usePushSubscribed(user?.id)
  const [busy, setBusy] = useState(false)
  const [dismissed, setDismissed] = useState(() => {
    const at = Number(safeStorage.getItem(DISMISS_KEY) || 0)
    return !!at && Date.now() - at < DISMISS_DAYS * 86400000
  })

  if (dismissed || !user?.id || user.is_anonymous) return null

  const name = project?.name || 'buuur'
  let mode = null
  if (install === 'installed') {
    if (pushSupported() && subscribed === false && permissionState() === 'default') mode = 'push'
  } else if (isTouchDevice() && (install === 'prompt' || install === 'ios')) {
    mode = install
  }
  if (!mode) return null

  function dismiss() {
    safeStorage.setItem(DISMISS_KEY, String(Date.now()))
    setDismissed(true)
  }

  async function doInstall() {
    setBusy(true)
    const accepted = await promptInstall()
    setBusy(false)
    if (accepted) toast.success(`${name} staat op je beginscherm.`)
  }

  async function doPush() {
    setBusy(true)
    try {
      await enablePush(user.id)
      setSubscribed(true)
      toast.success('Meldingen staan aan op dit apparaat.')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="app-install-card" aria-label={mode === 'push' ? 'Meldingen aanzetten' : 'Installeer de app'}>
      <div className="app-install-card__head">
        <img className="app-install-card__icon" src="/icon-192.png" alt="" />
        <div className="app-install-card__title">
          <b>{mode === 'push' ? 'Meldingen op je telefoon' : `Zet ${name} op je beginscherm`}</b>
          <span>
            {mode === 'push'
              ? 'Krijg een melding bij nieuws, berichten en verzoeken.'
              : 'Dan open je het als een app, zonder adresbalk.'}
          </span>
        </div>
        <button type="button" className="app-install-card__x" onClick={dismiss} aria-label="Sluiten">
          <i className="fa-solid fa-xmark" aria-hidden="true" />
        </button>
      </div>
      {mode === 'ios' && <IosSteps name={name} />}
      {mode === 'prompt' && (
        <button type="button" className="app-install__btn" onClick={doInstall} disabled={busy}>
          {busy ? 'Even...' : 'Installeren'}
        </button>
      )}
      {mode === 'push' && (
        <button type="button" className="app-install__btn" onClick={doPush} disabled={busy}>
          {busy ? 'Even...' : 'Meldingen aanzetten'}
        </button>
      )}
    </section>
  )
}

/**
 * Vaste plek in het profiel: installeren en meldingen op dit apparaat. Staat er
 * altijd, ook op de computer, zodat je het terugvindt na het wegklikken van de
 * kaart.
 */
export function AppSettings() {
  const { user } = useAuth()
  const { project } = useProject()
  const toast = useToast()
  const install = useInstallState()
  const [subscribed, setSubscribed] = usePushSubscribed(user?.id)
  const [busy, setBusy] = useState(false)

  if (!user?.id || user.is_anonymous) return null

  const name = project?.name || 'buuur'
  const permission = permissionState()
  const needsInstallForPush = install === 'ios'

  async function doInstall() {
    setBusy(true)
    const accepted = await promptInstall()
    setBusy(false)
    if (accepted) toast.success(`${name} staat op je beginscherm.`)
  }

  async function togglePush(on) {
    setBusy(true)
    try {
      if (on) {
        await enablePush(user.id)
        setSubscribed(true)
        toast.success('Meldingen staan aan op dit apparaat.')
      } else {
        await disablePush()
        setSubscribed(false)
        toast.success('Meldingen staan uit op dit apparaat.')
      }
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  let pushDesc = 'Een melding op dit apparaat bij nieuws, berichten en verzoeken, ook als buuur dicht is. Wat je krijgt volgt je keuzes hierboven.'
  if (!pushSupported()) pushDesc = 'Deze browser ondersteunt geen meldingen.'
  else if (needsInstallForPush) pushDesc = 'Op iPhone en iPad kan dit zodra de app op je beginscherm staat.'
  else if (permission === 'denied') pushDesc = 'Geblokkeerd in je browser. Pas dit aan in de instellingen van je browser of telefoon.'

  return (
    <div className="profile-section" id="app-section">
      <h3 className="profile-section__title">
        <i className="fa-solid fa-mobile-screen-button" /> {name} als app
      </h3>

      <div className="notif-pref-row">
        <div className="notif-pref-row__info">
          <i className="fa-solid fa-download" />
          <div>
            <span className="notif-pref-row__label">Op je beginscherm</span>
            <span className="notif-pref-row__desc">
              {install === 'installed' && 'Je gebruikt de app.'}
              {install === 'prompt' && 'Open het als een app, met een eigen icoon en zonder adresbalk.'}
              {install === 'ios' && 'Open het als een app, met een eigen icoon en zonder adresbalk.'}
              {install === 'none' && 'Open deze pagina op je telefoon in Safari (iPhone) of Chrome (Android) om de app te installeren. Staat hij er al op, dan zie je dat hier niet.'}
            </span>
          </div>
        </div>
        {install === 'prompt' && (
          <button type="button" className="app-install__btn" onClick={doInstall} disabled={busy}>Installeren</button>
        )}
        {install === 'installed' && <span className="app-install__ok"><i className="fa-solid fa-check" aria-hidden="true" /> Geïnstalleerd</span>}
      </div>
      {install === 'ios' && <IosSteps name={name} />}

      <div className="notif-pref-row">
        <div className="notif-pref-row__info">
          <i className="fa-solid fa-bell" />
          <div>
            <span className="notif-pref-row__label">Meldingen op dit apparaat</span>
            <span className="notif-pref-row__desc">{pushDesc}</span>
          </div>
        </div>
        <input
          type="checkbox"
          aria-label="Meldingen op dit apparaat"
          checked={subscribed === true}
          disabled={busy || subscribed === null || !pushSupported() || needsInstallForPush || (permission === 'denied' && !subscribed)}
          onChange={(e) => togglePush(e.target.checked)}
          style={{ width: 20, height: 20, cursor: 'pointer' }}
        />
      </div>
    </div>
  )
}
