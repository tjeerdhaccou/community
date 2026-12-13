import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

/**
 * Unsaved changes. A page with a form reports whether it has changes that are
 * not saved yet (useUnsavedChanges); the menus navigate through
 * useGuardedNavigate, which first asks: save, do not save, or keep editing.
 * Closing or reloading the tab gets the browser's own warning. The browser's
 * back button is not intercepted (the app uses BrowserRouter, which has no
 * blocker).
 */
const UnsavedContext = createContext(null)

export function UnsavedProvider({ children }) {
  const formRef = useRef(null) // { dirty, save } of the page that is open
  const [pending, setPending] = useState(null) // the navigation that is waiting for an answer
  const [saving, setSaving] = useState(false)

  const register = useCallback((form) => { formRef.current = form }, [])
  const confirmLeave = useCallback((proceed) => {
    if (formRef.current?.dirty) setPending(() => proceed)
    else proceed()
  }, [])

  function leave() {
    const go = pending
    setPending(null)
    // The page is left on purpose: its changes no longer block anything.
    formRef.current = null
    go?.()
  }

  async function saveAndLeave() {
    setSaving(true)
    const ok = await formRef.current?.save?.()
    setSaving(false)
    if (ok) leave()
    else setPending(null) // saving failed and the page said why: stay there
  }

  return (
    <UnsavedContext.Provider value={{ register, confirmLeave }}>
      {children}
      {pending && (
        <div className="modal-overlay" onClick={() => !saving && setPending(null)}>
          <div className="modal-card modal-card--confirm" role="alertdialog" aria-label="Wijzigingen niet opgeslagen" onClick={e => e.stopPropagation()}>
            <p className="confirm-message">Je hebt wijzigingen die nog niet zijn opgeslagen.</p>
            <div className="confirm-actions confirm-actions--stack">
              <button className="btn-primary" onClick={saveAndLeave} disabled={saving}>{saving ? 'Opslaan...' : 'Opslaan'}</button>
              <button className="btn-secondary" onClick={leave} disabled={saving}>Niet opslaan</button>
              <button className="btn-ghost" onClick={() => setPending(null)} disabled={saving}>Verder bewerken</button>
            </div>
          </div>
        </div>
      )}
    </UnsavedContext.Provider>
  )
}

/** navigate() that first asks about unsaved changes. Outside the provider it is plain navigate. */
export function useGuardedNavigate() {
  const navigate = useNavigate()
  const ctx = useContext(UnsavedContext)
  return useCallback((...args) => {
    if (ctx) ctx.confirmLeave(() => navigate(...args))
    else navigate(...args)
  }, [ctx, navigate])
}

/**
 * For a page with a form. `values` are the fields as they are now; `loadTick`
 * is a counter the page raises in the same effect that fills the fields from
 * the database, so the snapshot is taken from the render that shows the loaded
 * values. `save` stores the form and resolves to true when that worked.
 */
export function useUnsavedChanges(values, loadTick, save) {
  const ctx = useContext(UnsavedContext)
  const json = JSON.stringify(values)
  const [baseline, setBaseline] = useState(null)
  useEffect(() => { if (loadTick > 0) setBaseline(json) }, [loadTick]) // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = baseline !== null && baseline !== json

  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    ctx?.register({ dirty, save: () => saveRef.current() })
  }, [ctx, dirty])
  useEffect(() => () => ctx?.register(null), [ctx])

  // Closing or reloading the tab: the browser shows its own "leave site?" question.
  useEffect(() => {
    if (!dirty) return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  return dirty
}
