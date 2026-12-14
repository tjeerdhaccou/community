import { supabase } from './supabase'

// Writes an error from the app to client_fouten, so we can see what goes wrong
// on a member's device. Fire-and-forget: never throws, never blocks the UI.
export function logClientFout(plek, err, { projectId = null, details = null } = {}) {
  try {
    const melding = typeof err === 'string' ? err : (err?.message || err?.name || String(err ?? ''))
    supabase.auth.getUser().then(({ data }) => {
      if (!data?.user) return
      supabase.from('client_fouten').insert({
        plek: String(plek).slice(0, 100),
        melding: melding ? melding.slice(0, 2000) : null,
        details,
        project_id: projectId,
        user_agent: (typeof navigator !== 'undefined' ? navigator.userAgent : '').slice(0, 500),
      }).then(() => {}, () => {})
    }, () => {})
  } catch { /* logging must never break the app */ }
}
