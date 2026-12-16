import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProject } from '../contexts/ProjectContext'
import { canDo } from '../lib/permissions'
import { useWorkgroups } from '../hooks/useWorkgroups'
import { useMembers } from '../hooks/useMembers'
import { useToast } from '../components/Toast'
import { useConfirm } from '../components/ConfirmDialog'
import DateBlock from '../components/DateBlock'
import { WorkgroupModal, TYPE_LABELS } from './Beheer/Groepen'

const RECENT = 3
const shortDate = d => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
const when = d => `${new Date(d).toLocaleDateString('nl-NL', { weekday: 'short' })} ${new Date(d).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`

/**
 * The page of one group: who is in it, its meetings and the open actions from
 * those meetings, with links to the group chat and the group's documents.
 * An overview: everything opens where it already lives; only the members are
 * managed here. For the members of the group and for moderators.
 */
export default function GroupPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { project, role, basePath, featureEnabled } = useProject()
  const { allWorkgroups, myWorkgroupIds, workgroupIdsByProfile, loading, updateWorkgroup, deleteWorkgroup, addMember, removeMember } = useWorkgroups()
  const { members: allMembers } = useMembers()
  const toast = useToast()
  const confirm = useConfirm()
  const [editing, setEditing] = useState(false)
  const [extra, setExtra] = useState({ meetings: [], actions: [], threadId: null, mapId: null })

  const wg = allWorkgroups.find(w => w.id === id) || null
  const canManage = canDo(role, 'manage_workgroups')
  const canDelete = canDo(role, 'remove_members')
  const allowed = canManage || myWorkgroupIds.has(id)

  const members = useMemo(
    () => allMembers.filter(m => m.profile?.id && workgroupIdsByProfile[m.profile.id]?.has(id)),
    [allMembers, workgroupIdsByProfile, id],
  )
  const addable = canManage ? allMembers.filter(m => m.profile?.id && !workgroupIdsByProfile[m.profile.id]?.has(id)) : []

  useEffect(() => {
    if (!project?.id || !wg || !allowed) return
    let on = true
    Promise.all([
      supabase.from('meetings').select('id, title, date, location').eq('project_id', project.id).eq('workgroup_id', id).order('date', { ascending: true }),
      supabase.from('action_items')
        .select('id, text, due_date, assignee_name, assignee:profiles(full_name), meeting:meetings!inner(id, title, workgroup_id)')
        .eq('meeting.workgroup_id', id).eq('is_done', false).order('due_date', { ascending: true, nullsFirst: false }),
      supabase.from('chat_threads').select('id').eq('workgroup_id', id).limit(1),
      supabase.from('document_maps').select('id').eq('owner_workgroup_id', id).order('position').limit(1),
    ]).then(([m, a, t, d]) => {
      if (!on) return
      setExtra({ meetings: m.data || [], actions: a.data || [], threadId: t.data?.[0]?.id || null, mapId: d.data?.[0]?.id || null })
    })
    return () => { on = false }
  }, [project?.id, wg?.id, allowed]) // eslint-disable-line react-hooks/exhaustive-deps

  const back = () => navigate(canManage ? `${basePath}/organisatie?tab=groepen` : `${basePath}/members`)

  if (loading) return <div className="loading-inline"><p>Groep laden...</p></div>
  if (!wg || !allowed) {
    return (
      <div className="empty-inline">
        <i className="fa-solid fa-people-group" />
        <p>{wg ? 'Deze pagina is voor de leden van de groep.' : 'Deze groep bestaat niet meer.'}</p>
      </div>
    )
  }

  const now = new Date()
  const upcoming = extra.meetings.filter(m => new Date(m.date) >= now)
  const past = extra.meetings.filter(m => new Date(m.date) < now).reverse().slice(0, RECENT)
  const today = new Date(now.toDateString())
  const openMeeting = mid => navigate(`${basePath}/events?open=${mid}`)
  const chatOn = featureEnabled('chat') && extra.threadId
  const docsOn = featureEnabled('documents') && extra.mapId

  async function remove(pid) {
    if (!(await confirm('Dit lid uit de groep halen?', { danger: true, confirmLabel: 'Uit groep halen' }))) return
    try { await removeMember(id, pid) } catch (e) { toast.error(e.message) }
  }
  async function del() {
    if (!(await confirm(`Groep "${wg.name}" verwijderen? De documenten die met deze groep gedeeld zijn blijven bestaan, maar de leden van de groep zien ze daarna niet meer.`, { danger: true, confirmLabel: 'Verwijderen' }))) return
    try { await deleteWorkgroup(id); toast.success('Groep verwijderd'); back() } catch (e) { toast.error(e.message) }
  }

  const meetingRow = m => (
    <button key={m.id} type="button" className="feed-event" onClick={() => openMeeting(m.id)}>
      <DateBlock date={m.date} />
      <span className="feed-event__body">
        <strong>{m.title}</strong>
        <span>{when(m.date)}{m.location ? ` · ${m.location.split(',')[0].trim()}` : ''}</span>
      </span>
      <i className="fa-solid fa-chevron-right feed-event__chev" aria-hidden="true" />
    </button>
  )

  return (
    <div className="view-groep">
      <div className="besluit-top">
        <button className="besluit-back" onClick={back}><i className="fa-solid fa-arrow-left" /> {canManage ? 'Groepen' : 'Leden'}</button>
        {canManage && (
          <div className="besluit-actions">
            <button onClick={() => setEditing(true)} title="Bewerken" aria-label="Bewerken"><i className="fa-solid fa-pen" /></button>
            {canDelete && <button className="modal-detail-actions__danger" onClick={del} title="Verwijderen" aria-label="Verwijderen"><i className="fa-solid fa-trash" /></button>}
          </div>
        )}
      </div>

      <div className="view-header">
        <h1 className="page-title">{wg.name}</h1>
      </div>
      <div className="groep-kop">
        <span className="feed-card__tag" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)' }}>{TYPE_LABELS[wg.type] || wg.type}</span>
        {wg.description && <p className="groep-kop__tekst">{wg.description}</p>}
        {(chatOn || docsOn) && (
          <div className="groep-kop__links">
            {chatOn && <button className="btn-secondary btn-sm" onClick={() => navigate(`${basePath}/chat?thread=${extra.threadId}`)}><i className="fa-solid fa-comments" /> Groepschat</button>}
            {docsOn && <button className="btn-secondary btn-sm" onClick={() => navigate(`${basePath}/documenten?map=${extra.mapId}`)}><i className="fa-solid fa-folder-open" /> Documenten</button>}
          </div>
        )}
      </div>

      {upcoming.length > 0 && (
        <section className="dash-list__sec">
          <h2 className="groep-label">Komende vergaderingen</h2>
          {upcoming.map(meetingRow)}
        </section>
      )}

      {extra.actions.length > 0 && (
        <section className="dash-list__sec">
          <h2 className="groep-label">Open acties</h2>
          <div className="mtg-list">
            {extra.actions.map(a => (
              <div key={a.id} className="mtg-action">
                <button type="button" className="mtg-row__main my-actions__open" onClick={() => openMeeting(a.meeting.id)}>
                  <span>{a.text}</span>
                  <span className="mtg-action__meta">
                    {(a.assignee?.full_name || a.assignee_name) && <span>{a.assignee?.full_name || a.assignee_name}</span>}
                    {a.due_date && <span className={new Date(a.due_date) < today ? 'mtg-late' : ''}>{shortDate(a.due_date)}</span>}
                    <span className="mtg-from">{a.meeting.title}</span>
                  </span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {past.length > 0 && (
        <section className="dash-list__sec">
          <h2 className="groep-label">Laatste vergaderingen</h2>
          {past.map(meetingRow)}
        </section>
      )}

      <section className="dash-list__sec">
        <h2 className="groep-label">Leden ({members.length})</h2>
        {members.length === 0 ? (
          <p className="group-card__empty">Nog geen leden</p>
        ) : (
          <div className="group-card__members">
            {members.map(m => (
              <div key={m.profile.id} className="group-card__member">
                {m.profile.avatar_url
                  ? <img src={m.profile.avatar_url} alt="" className="group-card__avatar" />
                  : <div className="group-card__avatar group-card__avatar--placeholder">{(m.profile.full_name || '?')[0]}</div>}
                <span className="group-card__member-name">{m.profile.full_name || 'Onbekend'}</span>
                {canManage && (
                  <button className="item-remove" onClick={() => remove(m.profile.id)} title="Uit groep halen" aria-label="Uit groep halen">
                    <i className="fa-solid fa-xmark" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
        {addable.length > 0 && (
          <div className="form-group groep-toevoegen">
            <label htmlFor="groep-lid">Lid toevoegen</label>
            <select id="groep-lid" value="" onChange={async e => { if (e.target.value) { try { await addMember(id, e.target.value) } catch (err) { toast.error(err.message) } } }}>
              <option value="">Kies een lid</option>
              {addable.map(m => <option key={m.profile.id} value={m.profile.id}>{m.profile.full_name || m.profile.email}</option>)}
            </select>
          </div>
        )}
      </section>

      {editing && (
        <WorkgroupModal
          workgroup={wg}
          decisionsOn={featureEnabled('decisions')}
          onClose={() => setEditing(false)}
          onSave={async (data) => {
            try { await updateWorkgroup(id, data); toast.success('Groep bijgewerkt'); setEditing(false) } catch (e) { toast.error(e.message) }
          }}
        />
      )}
    </div>
  )
}
