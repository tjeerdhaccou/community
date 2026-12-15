import { useState, useEffect, useRef, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { useProject } from '../contexts/ProjectContext'
import { useAuth } from '../contexts/AuthContext'
import { useConfirm } from './ConfirmDialog'
import FilePickSheet from './FilePickSheet'
import { fileIcon, fileIconColor } from '../lib/constants'
import { openProjectFile } from '../lib/storage'
import { sameSeries } from '../lib/meetings'

const short = d => new Date(d).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })

/**
 * The body of a meeting (ALV, group meeting): before it the agenda, documents
 * and open actions from earlier meetings; after it the minutes, decisions and
 * actions. Minutes are uploaded, never written here.
 */
export default function MeetingBody({ event, detail, canManage, isPast, onRsvp }) {
  const { project } = useProject()
  const { user } = useAuth()
  const earlier = useEarlierOpenActions(event, project?.id)

  const minutes = detail.files.filter(f => f.category === 'minutes')
  const docs = detail.files.filter(f => f.category !== 'minutes')

  async function toggle(item, done) {
    const err = await detail.toggleAction(item.id, done)
    if (!err) earlier.setItems(prev => prev.map(a => a.id === item.id ? { ...a, is_done: done } : a))
  }
  const canToggle = a => canManage || (a.assignee_id && a.assignee_id === user?.id)

  const agenda = (
    <AgendaSection items={detail.agenda} canManage={canManage} onAdd={detail.addAgendaItem} onRemove={detail.removeAgendaItem} />
  )
  const documents = (docs.length > 0 || canManage) && (
    <FilesSection title="Stukken" files={docs} canManage={canManage} category="attachment" onUpload={detail.uploadFile} onRemove={detail.removeFile} />
  )

  if (!isPast) {
    return (
      <div className="mtg">
        {event.description && <p className="event-detail-desc">{event.description}</p>}
        {event.online_url && (
          <a href={event.online_url} target="_blank" rel="noopener noreferrer" className="event-online-link">
            <i className="fa-solid fa-video" /><span>Deelnemen</span><i className="fa-solid fa-arrow-up-right-from-square" />
          </a>
        )}
        {agenda}
        {documents}
        {earlier.items.length > 0 && (
          <Section title="Nog open">
            <div className="mtg-list">
              {earlier.items.map(a => (
                <ActionRow key={a.id} item={a} from={a.meeting} canToggle={canToggle(a)} onToggle={toggle} />
              ))}
            </div>
          </Section>
        )}
        <Rsvp event={event} onRsvp={onRsvp} />
      </div>
    )
  }

  return (
    <div className="mtg">
      {(minutes.length > 0 || canManage) && (
        <FilesSection title="Verslag" files={minutes} canManage={canManage} category="minutes" onUpload={detail.uploadFile} onRemove={detail.removeFile} />
      )}
      <DecisionsSection items={detail.decisions} canManage={canManage} onAdd={detail.addDecision} onRemove={detail.removeDecision} />
      <ActionsSection
        items={detail.actions}
        carried={earlier.items}
        canManage={canManage}
        canToggle={canToggle}
        onToggle={toggle}
        onAdd={detail.addAction}
        onRemove={detail.removeAction}
      />
      {detail.agenda.length > 0 && agenda}
      {docs.length > 0 && documents}
    </div>
  )
}

/* Open actions from earlier meetings of the same group (or earlier ALVs). */
function useEarlierOpenActions(event, projectId) {
  const [items, setItems] = useState([])
  const { id, date, event_type, workgroup_id } = event
  const load = useCallback(async () => {
    if (!projectId) return
    const self = { id, event_type, workgroup_id }
    const { data } = await supabase
      .from('action_items')
      .select('*, assignee:profiles(id, full_name, avatar_url), meeting:meetings!inner(id, title, date, event_type, workgroup_id, project_id)')
      .eq('is_done', false)
      .eq('meeting.project_id', projectId)
      .lt('meeting.date', date)
      .order('created_at')
    setItems((data || []).filter(a => a.meeting_id !== self.id && sameSeries(a.meeting, self)))
  }, [projectId, id, date, event_type, workgroup_id])
  useEffect(() => { load() }, [load])
  return { items, setItems }
}

function Section({ title, action, children }) {
  return (
    <section className="mtg-sec">
      <div className="mtg-sec__head">
        <h4>{title}</h4>
        {action}
      </div>
      {children}
    </section>
  )
}

function AddButton({ label, onClick }) {
  return (
    <button type="button" className="mtg-add" onClick={onClick} aria-label={label} title={label}>
      <i className="fa-solid fa-plus" />
    </button>
  )
}

function RemoveButton({ label, onRemove }) {
  const confirm = useConfirm()
  return (
    <button
      type="button"
      className="item-remove"
      aria-label={label}
      onClick={async () => { if (await confirm(`${label}?`, { danger: true })) onRemove() }}
    >
      <i className="fa-solid fa-xmark" />
    </button>
  )
}

/** One-line input that adds on Enter; Escape or an empty blur closes it. */
function InlineAdd({ placeholder, onAdd, onDone }) {
  const [text, setText] = useState('')
  async function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    const err = await onAdd(text.trim())
    if (!err) setText('')
  }
  return (
    <form className="mtg-inline-add" onSubmit={submit}>
      <input
        autoFocus
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') onDone() }}
        onBlur={() => { if (!text.trim()) onDone() }}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      <button type="submit" className="btn-primary btn-sm" disabled={!text.trim()}>Toevoegen</button>
    </form>
  )
}

function AgendaSection({ items, canManage, onAdd, onRemove }) {
  const [adding, setAdding] = useState(false)
  if (!items.length && !canManage) return null
  return (
    <Section title="Agenda" action={canManage && !adding && <AddButton label="Agendapunt toevoegen" onClick={() => setAdding(true)} />}>
      {items.length > 0 && (
        <ol className="mtg-list mtg-agenda">
          {items.map((a, i) => (
            <li key={a.id}>
              <span className="mtg-agenda__n">{i + 1}</span>
              <span className="mtg-row__main">{a.title}</span>
              {canManage && <RemoveButton label="Agendapunt verwijderen" onRemove={() => onRemove(a.id)} />}
            </li>
          ))}
        </ol>
      )}
      {adding && <InlineAdd placeholder="Agendapunt" onAdd={t => onAdd(t)} onDone={() => setAdding(false)} />}
    </Section>
  )
}

function FilesSection({ title, files, canManage, category, onUpload, onRemove }) {
  const inputRef = useRef(null)
  const [picked, setPicked] = useState(null)
  const [busy, setBusy] = useState(false)

  function pick(e) {
    const chosen = Array.from(e.target.files || [])
    e.target.value = ''
    if (chosen.length) setPicked(prev => [...(prev || []), ...chosen])
  }
  async function confirmUpload(list) {
    setBusy(true)
    for (const f of list) await onUpload(f, category)
    setBusy(false)
    setPicked(null)
  }

  return (
    <Section title={title} action={canManage && <AddButton label={`${title} toevoegen`} onClick={() => inputRef.current?.click()} />}>
      {files.length > 0 && (
        <div className="mtg-list">
          {files.map(f => (
            <div key={f.id} className="mtg-file">
              <i className={fileIcon(f.file_type)} style={{ color: fileIconColor(f.file_type) }} />
              <a
                href={f.file_path}
                className="mtg-row__main"
                onClick={e => { e.preventDefault(); openProjectFile(f.file_path) }}
              >
                {f.file_name}
              </a>
              {canManage && <RemoveButton label="Bestand verwijderen" onRemove={() => onRemove(f.id, f.file_path)} />}
            </div>
          ))}
        </div>
      )}
      <input ref={inputRef} type="file" multiple onChange={pick} hidden />
      {picked && (
        <FilePickSheet
          files={picked}
          onChange={setPicked}
          onCancel={() => setPicked(null)}
          onConfirm={confirmUpload}
          onPickMore={() => inputRef.current?.click()}
          busy={busy}
          title={`${title} toevoegen`}
        />
      )}
    </Section>
  )
}

function DecisionsSection({ items, canManage, onAdd, onRemove }) {
  const [adding, setAdding] = useState(false)
  if (!items.length && !canManage) return null
  return (
    <Section title="Besluiten" action={canManage && !adding && <AddButton label="Besluit toevoegen" onClick={() => setAdding(true)} />}>
      {items.length > 0 && (
        <div className="mtg-list">
          {items.map(d => (
            <div key={d.id} className="mtg-row">
              <span className="mtg-row__main">{d.text}</span>
              {canManage && <RemoveButton label="Besluit verwijderen" onRemove={() => onRemove(d.id)} />}
            </div>
          ))}
        </div>
      )}
      {adding && <InlineAdd placeholder="Besluit" onAdd={t => onAdd(t)} onDone={() => setAdding(false)} />}
    </Section>
  )
}

function ActionsSection({ items, carried, canManage, canToggle, onToggle, onAdd, onRemove }) {
  const [adding, setAdding] = useState(false)
  const open = items.filter(a => !a.is_done)
  const done = items.filter(a => a.is_done)
  const carriedOpen = carried.filter(a => !a.is_done)
  if (!items.length && !carriedOpen.length && !canManage) return null
  return (
    <Section title="Acties" action={canManage && !adding && <AddButton label="Actie toevoegen" onClick={() => setAdding(true)} />}>
      {(open.length > 0 || carriedOpen.length > 0 || done.length > 0) && (
        <div className="mtg-list">
          {open.map(a => (
            <ActionRow key={a.id} item={a} canToggle={canToggle(a)} onToggle={onToggle} onRemove={canManage ? () => onRemove(a.id) : null} />
          ))}
          {carriedOpen.map(a => (
            <ActionRow key={a.id} item={a} from={a.meeting} canToggle={canToggle(a)} onToggle={onToggle} />
          ))}
          {done.map(a => (
            <ActionRow key={a.id} item={a} canToggle={canToggle(a)} onToggle={onToggle} onRemove={canManage ? () => onRemove(a.id) : null} />
          ))}
        </div>
      )}
      {adding && <ActionForm onAdd={onAdd} onDone={() => setAdding(false)} />}
    </Section>
  )
}

function ActionRow({ item, from, canToggle, onToggle, onRemove }) {
  const who = item.assignee?.full_name || item.assignee_name
  const late = item.due_date && !item.is_done && new Date(item.due_date) < new Date(new Date().toDateString())
  return (
    <div className={`mtg-action ${item.is_done ? 'mtg-action--done' : ''}`}>
      <button
        type="button"
        className="mtg-check"
        disabled={!canToggle}
        onClick={() => onToggle(item, !item.is_done)}
        aria-label={item.is_done ? 'Weer open zetten' : 'Afvinken'}
      >
        {item.is_done && <i className="fa-solid fa-check" />}
      </button>
      <div className="mtg-row__main">
        <span>{item.text}</span>
        {(who || item.due_date || from) && (
          <span className="mtg-action__meta">
            {who && <span>{who}</span>}
            {item.due_date && <span className={late ? 'mtg-late' : ''}>{short(item.due_date)}</span>}
            {from && <span className="mtg-from">{short(from.date)}</span>}
          </span>
        )}
      </div>
      {onRemove && <RemoveButton label="Actie verwijderen" onRemove={onRemove} />}
    </div>
  )
}

/* New action: what, who (a member or someone outside the group) and when. */
function ActionForm({ onAdd, onDone }) {
  const { project } = useProject()
  const [text, setText] = useState('')
  const [who, setWho] = useState('')
  const [name, setName] = useState('')
  const [due, setDue] = useState('')
  const [members, setMembers] = useState([])
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!project?.id) return
    supabase
      .from('memberships')
      .select('profile:profiles(id, full_name)')
      .eq('project_id', project.id)
      .in('role', ['aspirant', 'member', 'moderator', 'admin'])
      .then(({ data }) => setMembers(
        (data || []).map(m => m.profile).filter(p => p?.full_name).sort((a, b) => a.full_name.localeCompare(b.full_name, 'nl'))
      ))
  }, [project?.id])

  async function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    setSaving(true)
    const ext = who === 'other'
    const err = await onAdd(text.trim(), ext ? null : who || null, due || null, ext ? name.trim() : null)
    setSaving(false)
    if (!err) { setText(''); setWho(''); setName(''); setDue('') }
  }

  return (
    <form className="mtg-action-form" onSubmit={submit}>
      <input autoFocus value={text} onChange={e => setText(e.target.value)} placeholder="Actie" aria-label="Actie" />
      <div className="mtg-action-form__row">
        <select value={who} onChange={e => setWho(e.target.value)} aria-label="Wie">
          <option value="">Wie</option>
          {members.map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}
          <option value="other">Iemand anders</option>
        </select>
        <input type="date" value={due} onChange={e => setDue(e.target.value)} aria-label="Uiterlijk" />
      </div>
      {who === 'other' && (
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Naam" aria-label="Naam" />
      )}
      <div className="mtg-action-form__buttons">
        <button type="button" className="btn-secondary btn-sm" onClick={onDone}>Klaar</button>
        <button type="submit" className="btn-primary btn-sm" disabled={saving || !text.trim()}>Toevoegen</button>
      </div>
    </form>
  )
}

function Rsvp({ event, onRsvp }) {
  const buttons = [
    { status: 'going', label: 'Ik kom', icon: 'fa-check' },
    { status: 'maybe', label: 'Misschien', icon: 'fa-question' },
    { status: 'not_going', label: 'Niet', icon: 'fa-xmark' },
  ]
  return (
    <div className="rsvp-buttons mtg-rsvp">
      {buttons.map(b => (
        <button
          key={b.status}
          className={`rsvp-btn ${event.my_rsvp === b.status ? `rsvp-btn--${b.status}` : ''}`}
          onClick={() => onRsvp(event.id, event.my_rsvp === b.status ? null : b.status)}
        >
          <i className={`fa-solid ${b.icon}`} /> {b.label}
        </button>
      ))}
    </div>
  )
}
