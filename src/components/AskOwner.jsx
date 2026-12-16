import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useProject } from '../contexts/ProjectContext'

/**
 * Shown when someone taps delete on something that is not theirs: who can do
 * it for them. The owner (if known) first, then the admins of the project.
 */
export default function AskOwner({ ownerId, onClose }) {
  const { project } = useProject()
  const [people, setPeople] = useState(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const [ownerRes, adminRes] = await Promise.all([
        ownerId
          ? supabase.from('profiles').select('id, full_name, avatar_url').eq('id', ownerId).maybeSingle()
          : Promise.resolve({ data: null }),
        project?.id
          ? supabase.from('memberships').select('profile:profiles(id, full_name, avatar_url)').eq('project_id', project.id).eq('role', 'admin')
          : Promise.resolve({ data: [] }),
      ])
      if (cancelled) return
      const list = []
      if (ownerRes.data) list.push({ ...ownerRes.data, label: 'Eigenaar' })
      for (const m of adminRes.data || []) {
        if (m.profile && !list.some(p => p.id === m.profile.id)) list.push({ ...m.profile, label: 'Beheerder' })
      }
      setPeople(list)
    }
    load()
    return () => { cancelled = true }
  }, [ownerId, project?.id])

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card modal-card--confirm ask-owner" role="dialog" aria-label="Verwijderen" onClick={e => e.stopPropagation()}>
        <p className="confirm-message">Alleen de eigenaar of een beheerder kan dit verwijderen</p>
        {people === null ? (
          <div className="loading-inline"><p>Laden...</p></div>
        ) : people.length > 0 && (
          <ul className="ask-owner__list">
            {people.map(p => (
              <li key={p.id} className="ask-owner__person">
                {p.avatar_url
                  ? <img src={p.avatar_url} alt="" className="comment-avatar ask-owner__avatar" />
                  : <span className="comment-avatar comment-avatar--placeholder ask-owner__avatar" aria-hidden="true">{(p.full_name || '?')[0]}</span>}
                <span className="ask-owner__name">{p.full_name || 'Onbekend'}</span>
                <span className="ask-owner__label">{p.label}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="confirm-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Sluiten</button>
        </div>
      </div>
    </div>
  )
}
