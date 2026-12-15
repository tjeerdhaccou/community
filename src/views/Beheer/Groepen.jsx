import { useState, useMemo, useEffect, useRef } from 'react'
import PageSearch from '../../components/PageSearch'
import { useSearchParams } from 'react-router-dom'
import HeaderAction from '../../components/HeaderAction'
import { useProject } from '../../contexts/ProjectContext'
import { canDo } from '../../lib/permissions'
import { useWorkgroups } from '../../hooks/useWorkgroups'
import { useMembers } from '../../hooks/useMembers'
import { useToast } from '../../components/Toast'
import ConfirmModal from '../../components/ConfirmModal'
import { useConfirm } from '../../components/ConfirmDialog'

// Korte icoonnamen (consistent met bestaande workgroup-data in de DB).
const ICON_OPTIONS = [
  'people-group', 'hammer', 'coins', 'scale-balanced', 'seedling',
  'bullhorn', 'palette', 'leaf', 'handshake', 'users',
]

const TYPE_LABELS = { commissie: 'Commissie', doelgroep: 'Doelgroep' }

// Legacy korte namen die afwijken van Font Awesome 6.
const ICON_ALIAS = { megaphone: 'bullhorn' }

// Ondersteunt zowel korte namen ("building") als volledige FA-classes.
function wgIcon(icon) {
  if (!icon) return 'fa-solid fa-people-group'
  if (icon.includes('fa-')) return icon
  return `fa-solid fa-${ICON_ALIAS[icon] || icon}`
}

/**
 * "Groepen" — beheerview voor werkgroepen (commissies & doelgroepen).
 * Commissieleden krijgen via RLS (migratie 064) document-uploadrechten binnen
 * hun commissie; doelgroepen zijn segmenten zonder extra rechten.
 * Zichtbaar voor moderator+ (manage_workgroups).
 */
export default function Groepen({ embedded = false, actionsEl = null }) {
  const { role, featureEnabled } = useProject()
  const {
    allWorkgroups, workgroupIdsByProfile, loading,
    createWorkgroup, updateWorkgroup, deleteWorkgroup, addMember, removeMember,
  } = useWorkgroups()
  const { members } = useMembers()
  const toast = useToast()
  const confirm = useConfirm()

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [expandedId, setExpandedId] = useState(null)
  const [confirmDel, setConfirmDel] = useState(null)
  // Deep link: ?groep=<id> (search) opens that group.
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    const id = searchParams.get('groep')
    if (!id || loading) return
    if (allWorkgroups.some(w => w.id === id)) setExpandedId(id)
    searchParams.delete('groep')
    setSearchParams(searchParams, { replace: true })
  }, [searchParams, loading, allWorkgroups, setSearchParams])

  const canManage = canDo(role, 'manage_workgroups')
  // Wat een commissie extra kan, hangt af van de module Besluiten.
  const decisionsOn = featureEnabled('decisions')

  // Leden per werkgroep afleiden uit workgroupIdsByProfile + members
  const membersByWg = useMemo(() => {
    const map = {}
    for (const wg of allWorkgroups) map[wg.id] = []
    for (const m of members) {
      const pid = m.profile?.id
      const ids = pid ? workgroupIdsByProfile[pid] : null
      if (!ids) continue
      for (const wgId of ids) { if (map[wgId]) map[wgId].push(m) }
    }
    return map
  }, [allWorkgroups, members, workgroupIdsByProfile])

  if (!canManage) {
    return (
      <div className="empty-inline">
        <i className="fa-solid fa-lock" />
        <p>Deze pagina is alleen voor beheerders en moderators.</p>
      </div>
    )
  }

  const commissies = allWorkgroups.filter(w => w.type === 'commissie')
  const doelgroepen = allWorkgroups.filter(w => w.type === 'doelgroep')

  async function handleDelete() {
    try {
      await deleteWorkgroup(confirmDel.id)
      toast.success('Groep verwijderd')
    } catch (e) {
      toast.error(e.message)
    }
    setConfirmDel(null)
  }

  function renderSection(title, list, hint) {
    if (list.length === 0) return null
    return (
      <section className="groepen-sectie">
        <div className="groepen-sectie__kop">
          <h2 className="groepen-sectie__titel">{title}</h2>
          <span className="groepen-sectie__uitleg">{hint}</span>
        </div>
        <div className="groepen-sectie__lijst">
          {list.map(wg => (
            <WorkgroupCard
              key={wg.id}
              wg={wg}
              members={membersByWg[wg.id] || []}
              allMembers={members}
              expanded={expandedId === wg.id}
              onToggle={() => setExpandedId(expandedId === wg.id ? null : wg.id)}
              onEdit={() => { setEditing(wg); setModalOpen(true) }}
              onDelete={() => setConfirmDel(wg)}
              onAddMember={async (pid) => {
                try { await addMember(wg.id, pid) } catch (e) { toast.error(e.message) }
              }}
              onRemoveMember={async (pid) => {
                if (!(await confirm('Dit lid uit de groep halen?', { danger: true, confirmLabel: 'Uit groep halen' }))) return
                try { await removeMember(wg.id, pid) } catch (e) { toast.error(e.message) }
              }}
              canDelete={canDo(role, 'remove_members')}
            />
          ))}
        </div>
      </section>
    )
  }

  return (
    <div className="view-groepen">
      <div className={`view-header ${embedded ? 'view-header--embedded' : ''}`}>
        <div className="view-header__row">
          {!embedded && <h1>Groepen</h1>}
          <div className="view-header__tools">
            {!embedded && <PageSearch />}
            <HeaderAction embedded={embedded} actionsEl={actionsEl}>
              <button className="btn-primary" onClick={() => { setEditing(null); setModalOpen(true) }}>
                <i className="fa-solid fa-plus" /> Nieuwe groep
              </button>
            </HeaderAction>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="loading-inline"><p>Groepen laden...</p></div>
      ) : allWorkgroups.length === 0 ? (
        <div className="empty-inline">
          <i className="fa-solid fa-people-group" />
          <p>Nog geen groepen</p>
        </div>
      ) : (
        <>
          {renderSection('Commissies', commissies, decisionsOn ? 'kunnen voorstellen indienen bij Besluiten' : 'werken samen aan een onderdeel van het project')}
          {renderSection('Doelgroepen', doelgroepen, 'om een deel van de leden apart te bereiken')}
        </>
      )}

      {modalOpen && (
        <WorkgroupModal
          workgroup={editing}
          decisionsOn={decisionsOn}
          onClose={() => { setModalOpen(false); setEditing(null) }}
          onSave={async (data) => {
            try {
              if (editing) await updateWorkgroup(editing.id, data)
              else await createWorkgroup(data)
              toast.success(editing ? 'Groep bijgewerkt' : 'Groep aangemaakt')
              setModalOpen(false); setEditing(null)
            } catch (e) {
              toast.error(e.message)
            }
          }}
        />
      )}

      {confirmDel && (
        <ConfirmModal
          message={`Groep "${confirmDel.name}" verwijderen? De documenten die met deze groep gedeeld zijn blijven bestaan, maar de leden van de groep zien ze daarna niet meer.`}
          confirmLabel="Verwijderen"
          danger
          onConfirm={handleDelete}
          onCancel={() => setConfirmDel(null)}
        />
      )}
    </div>
  )
}

// ===== Werkgroep-kaart =====
function WorkgroupCard({ wg, members, allMembers, expanded, onToggle, onEdit, onDelete, onAddMember, onRemoveMember, canDelete }) {
  const memberIds = new Set(members.map(m => m.profile?.id))
  const addable = allMembers.filter(m => m.profile?.id && !memberIds.has(m.profile.id))
  const [showMenu, setShowMenu] = useState(false)
  const menuRef = useRef(null)

  // Close the card menu on a click outside it (same as PostCard).
  useEffect(() => {
    if (!showMenu) return
    const close = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setShowMenu(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [showMenu])

  return (
    <div className="group-card">
      <div className="group-card__head">
        <div className="group-card__icon">
          <i className={wgIcon(wg.icon)} />
        </div>
        <div className="group-card__text">
          <div className="group-card__title">{wg.name}</div>
          {wg.description && <div className="group-card__desc">{wg.description}</div>}
        </div>
        <div className="group-card__meta">
          <span className="feed-card__tag" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>
            {TYPE_LABELS[wg.type] || wg.type}
          </span>
          <button className="btn-secondary btn-sm" onClick={onToggle} aria-expanded={expanded}>
            <i className="fa-solid fa-users" /> {members.length}
            <i className={`fa-solid fa-chevron-${expanded ? 'up' : 'down'} group-card__chevron`} />
          </button>
        </div>
        <div className="feed-card__menu-wrap" ref={menuRef}>
          <button className="feed-card__menu-btn" onClick={() => setShowMenu(!showMenu)} aria-label="Menu">
            <i className="fa-solid fa-ellipsis" />
          </button>
          {showMenu && (
            <div className="feed-card__menu">
              <button onClick={() => { onEdit(); setShowMenu(false) }}>
                <i className="fa-solid fa-pen" /> Bewerken
              </button>
              {canDelete && (
                <button className="feed-card__menu-danger" onClick={() => { onDelete(); setShowMenu(false) }}>
                  <i className="fa-solid fa-trash" /> Verwijderen
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {expanded && (
        <div className="group-card__body">
          {members.length === 0 ? (
            <p className="group-card__empty">Nog geen leden</p>
          ) : (
            <div className="group-card__members">
              {members.map(m => (
                <div key={m.profile?.id} className="group-card__member">
                  {m.profile?.avatar_url ? (
                    <img src={m.profile.avatar_url} alt="" className="group-card__avatar" />
                  ) : (
                    <div className="group-card__avatar group-card__avatar--placeholder">
                      {(m.profile?.full_name || '?')[0]}
                    </div>
                  )}
                  <span className="group-card__member-name">{m.profile?.full_name || 'Onbekend'}</span>
                  <button className="item-remove" onClick={() => onRemoveMember(m.profile.id)} title="Uit groep halen" aria-label="Uit groep halen">
                    <i className="fa-solid fa-xmark" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {addable.length > 0 && (
            <div className="form-group">
              <label htmlFor={`wg-add-${wg.id}`}>Lid toevoegen</label>
              <select
                id={`wg-add-${wg.id}`}
                value=""
                onChange={e => { if (e.target.value) onAddMember(e.target.value) }}
              >
                <option value="">Kies een lid</option>
                {addable.map(m => (
                  <option key={m.profile.id} value={m.profile.id}>{m.profile.full_name || m.profile.email}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ===== Aanmaak/bewerk-modal =====
function WorkgroupModal({ workgroup, decisionsOn, onClose, onSave }) {
  const isEdit = !!workgroup
  const [name, setName] = useState(workgroup?.name || '')
  const [description, setDescription] = useState(workgroup?.description || '')
  const [type, setType] = useState(workgroup?.type || 'commissie')
  const [icon, setIcon] = useState(workgroup?.icon || ICON_OPTIONS[0])
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    await onSave({ name, description, type, icon })
    setSaving(false)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <h2>{isEdit ? 'Groep bewerken' : 'Nieuwe groep'}</h2>
          <button className="modal-close" onClick={onClose} aria-label="Sluiten">
            <i className="fa-solid fa-xmark" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-form">
          <div className="form-group">
            <label>Naam *</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} placeholder="Bijv. Financiëncommissie" required autoFocus />
          </div>

          <div className="form-group">
            <label>Type</label>
            <select value={type} onChange={e => setType(e.target.value)}>
              <option value="commissie">{decisionsOn ? 'Commissie: kan voorstellen indienen bij Besluiten' : 'Commissie: werkt samen aan een onderdeel van het project'}</option>
              <option value="doelgroep">Doelgroep: om een deel van de leden apart te bereiken</option>
            </select>
          </div>

          <div className="form-group">
            <label>Beschrijving</label>
            <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} placeholder="Waar gaat deze groep over?" />
          </div>

          <div className="form-group">
            <label>Icoon</label>
            <div className="group-icons">
              {ICON_OPTIONS.map(opt => (
                <button
                  type="button"
                  key={opt}
                  onClick={() => setIcon(opt)}
                  className={`group-icons__btn ${icon === opt ? 'group-icons__btn--active' : ''}`}
                  aria-label={opt}
                  aria-pressed={icon === opt}
                >
                  <i className={`fa-solid fa-${opt}`} />
                </button>
              ))}
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Annuleren</button>
            <button type="submit" className="btn-primary" disabled={saving || !name.trim()}>
              {saving ? 'Opslaan...' : (isEdit ? 'Opslaan' : 'Groep aanmaken')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
