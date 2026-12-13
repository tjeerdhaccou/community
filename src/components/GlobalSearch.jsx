import { useState, useCallback, useRef, useEffect } from 'react'
import { flushSync } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProject } from '../contexts/ProjectContext'
import { useAuth } from '../contexts/AuthContext'
import { canDo } from '../lib/permissions'
import { timeAgo, fileIcon, fileIconColor } from '../lib/constants'
import { openProjectFile } from '../lib/storage'

const LIMIT = 5

// Characters that would break a PostgREST or() filter or act as wildcards.
function cleanTerm(q) {
  return q.trim().replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim()
}

// A short piece of text around the first match, so you see why it matched.
function snippet(text, q, size = 90) {
  if (!text) return ''
  const flat = text.replace(/\s+/g, ' ').trim()
  const i = flat.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0 || flat.length <= size) return flat.slice(0, size)
  const from = Math.max(0, i - 30)
  return (from > 0 ? '…' : '') + flat.slice(from, from + size) + (from + size < flat.length ? '…' : '')
}

// Which filter chip each result list belongs to.
const KINDS = [
  { key: 'prikbord', label: 'Prikbord', lists: ['posts', 'comments', 'updates', 'proUpdates'] },
  { key: 'events', label: 'Events', lists: ['events', 'decisions'] },
  { key: 'leden', label: 'Leden', lists: ['members'] },
  { key: 'chats', label: 'Chats', lists: ['groups', 'messages'] },
  { key: 'documenten', label: 'Documenten', lists: ['documents', 'meetingFiles'] },
]

const EMPTY = { data: [] }
const none = Promise.resolve(EMPTY)

export default function GlobalSearch() {
  const { project, basePath, role, featureEnabled } = useProject()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('alle')
  const inputRef = useRef(null)
  const timerRef = useRef(null)
  const seqRef = useRef(0)
  const rootRef = useRef(null)

  const projectId = project?.id
  const userId = user?.id

  const search = useCallback(async (raw) => {
    const q = cleanTerm(raw)
    if (q.length < 2 || !projectId) { setResults(null); return }
    const seq = ++seqRef.current
    setLoading(true)

    const term = `%${q}%`
    const boardOn = featureEnabled('board') && canDo(role, 'read_board') && role !== 'professional'
    const eventsOn = featureEnabled('events')
    const membersOn = featureEnabled('members') && canDo(role, 'view_members_list')
    const chatOn = featureEnabled('chat') && canDo(role, 'use_member_chat')

    // Messages: only from chats you take part in, not every group a moderator can read.
    let myThreadIds = []
    if (chatOn && userId) {
      const { data } = await supabase.from('chat_participants').select('thread_id').eq('profile_id', userId)
      myThreadIds = (data || []).map(r => r.thread_id)
    }

    const [updates, decisions, documents, meetingFiles, proUpdates, posts, comments, updateComments, events, members, workgroups, threads, messages] = await Promise.all([
      supabase.from('updates').select('id, title, body, tag, created_at').eq('project_id', projectId).or(`title.ilike.${term},body.ilike.${term}`).order('created_at', { ascending: false }).limit(LIMIT),
      supabase.from('decisions').select('id, text, created_at, meeting:meetings!inner(id, title, project_id)').eq('meeting.project_id', projectId).ilike('text', term).limit(LIMIT),
      supabase.from('documents').select('id, title, description, file_name, file_path, file_type, file_size, category, created_at').eq('project_id', projectId).or(`title.ilike.${term},description.ilike.${term},file_name.ilike.${term}`).limit(LIMIT),
      supabase.from('meeting_files').select('id, file_name, file_path, file_type, file_size, category, created_at, meeting:meetings!inner(id, title, project_id)').eq('meeting.project_id', projectId).ilike('file_name', term).limit(LIMIT),
      supabase.from('professional_updates').select('id, title, body, created_at').eq('project_id', projectId).or(`title.ilike.${term},body.ilike.${term}`).limit(LIMIT),
      boardOn ? supabase.from('posts').select('id, text, tag, created_at, author:profiles!posts_author_id_fkey(full_name)').eq('project_id', projectId).eq('is_hidden', false).ilike('text', term).order('created_at', { ascending: false }).limit(LIMIT) : none,
      boardOn ? supabase.from('comments').select('id, text, created_at, post_id, author:profiles!comments_author_id_fkey(full_name), post:posts!inner(project_id, is_hidden)').eq('post.project_id', projectId).eq('post.is_hidden', false).ilike('text', term).order('created_at', { ascending: false }).limit(LIMIT) : none,
      supabase.from('update_comments').select('id, text, created_at, update_id, author:profiles!update_comments_author_id_fkey(full_name), update:updates!inner(project_id, title)').eq('update.project_id', projectId).ilike('text', term).order('created_at', { ascending: false }).limit(LIMIT),
      eventsOn ? supabase.from('meetings').select('id, title, date, location, visibility').eq('project_id', projectId).or(`title.ilike.${term},description.ilike.${term},location.ilike.${term}`).order('date', { ascending: false }).limit(LIMIT) : none,
      membersOn ? supabase.from('memberships').select('id, role, profile:profiles!inner(id, full_name, company)').eq('project_id', projectId).or(`full_name.ilike.${term},company.ilike.${term}`, { referencedTable: 'profiles' }).limit(LIMIT) : none,
      supabase.from('workgroups').select('id, name, description').eq('project_id', projectId).or(`name.ilike.${term},description.ilike.${term}`).limit(LIMIT),
      chatOn ? supabase.from('chat_threads').select('id, title, topic, workgroup_id').eq('project_id', projectId).eq('kind', 'group').is('archived_at', null).or(`title.ilike.${term},topic.ilike.${term}`).limit(LIMIT) : none,
      myThreadIds.length ? supabase.from('chat_messages').select('id, body, created_at, thread_id, sender:profiles!chat_messages_sender_id_fkey(full_name), thread:chat_threads!inner(project_id, title, kind)').in('thread_id', myThreadIds).eq('thread.project_id', projectId).is('deleted_at', null).ilike('body', term).order('created_at', { ascending: false }).limit(LIMIT) : none,
    ])
    if (seq !== seqRef.current) return

    const visibleEvents = (events.data || []).filter(e => !e.visibility || e.visibility === 'public' || canDo(role, 'view_events'))
    // A workgroup and its group chat are one group: show it once.
    const groupChats = threads.data || []
    const groupWgIds = new Set(groupChats.map(t => t.workgroup_id).filter(Boolean))

    setResults({
      posts: posts.data || [],
      comments: [...(comments.data || []), ...(updateComments.data || [])].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')).slice(0, LIMIT),
      events: visibleEvents,
      members: members.data || [],
      groups: [...groupChats.map(t => ({ ...t, isChat: true })), ...(workgroups.data || []).filter(w => !groupWgIds.has(w.id))].slice(0, LIMIT),
      messages: messages.data || [],
      updates: updates.data || [],
      decisions: decisions.data || [],
      documents: documents.data || [],
      meetingFiles: meetingFiles.data || [],
      proUpdates: proUpdates.data || [],
    })
    setLoading(false)
  }, [projectId, userId, role, featureEnabled])

  function handleInput(e) {
    const val = e.target.value
    setQuery(val)
    clearTimeout(timerRef.current)
    if (val.trim().length >= 2) {
      timerRef.current = setTimeout(() => search(val), 300)
    } else {
      setResults(null)
    }
  }

  function handleOpen() {
    // Render the open state now and focus in the same tap, so iOS opens the keyboard.
    flushSync(() => setOpen(true))
    inputRef.current?.focus()
  }

  function handleClose() {
    setOpen(false)
    setQuery('')
    setResults(null)
    setKind('alle')
  }

  function clearQuery() {
    setQuery('')
    setResults(null)
    setKind('alle')
    inputRef.current?.focus()
  }

  function goTo(path) {
    handleClose()
    navigate(path)
  }

  // The phone has no search button in the top bar: the More sheet opens it.
  useEffect(() => {
    const onOpen = () => handleOpen()
    window.addEventListener('open-global-search', onOpen)
    return () => window.removeEventListener('open-global-search', onOpen)
  }, [])

  // Phone: search fills the visible screen, so the bar rests on the keyboard.
  // Fixed elements follow the layout viewport, so follow the visual one.
  useEffect(() => {
    if (!open) return
    const vv = window.visualViewport
    // The tallest visible height seen so far: well below it means the keyboard is up.
    let full = 0
    function place() {
      const el = rootRef.current
      if (!el || !vv) return
      full = Math.max(full, vv.height)
      el.toggleAttribute('data-keyboard', vv.height < full - 150)
      el.style.setProperty('--search-top', `${Math.round(vv.offsetTop)}px`)
      el.style.setProperty('--search-vvh', `${Math.round(Math.min(vv.height, window.innerHeight))}px`)
    }
    place()
    vv?.addEventListener('resize', place)
    vv?.addEventListener('scroll', place)
    return () => {
      vv?.removeEventListener('resize', place)
      vv?.removeEventListener('scroll', place)
    }
  }, [open])

  // Cleanup debounce timer on unmount
  useEffect(() => {
    return () => clearTimeout(timerRef.current)
  }, [])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function onKey(e) { if (e.key === 'Escape') handleClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const totalResults = results ? Object.values(results).reduce((sum, arr) => sum + arr.length, 0) : 0
  const kindsFound = results ? KINDS.filter(k => k.lists.some(l => results[l].length > 0)) : []
  // A chip only makes sense with more than one kind; a chosen chip stays.
  const activeKind = kindsFound.some(k => k.key === kind) ? kind : 'alle'
  const shown = (list) => results[list].length > 0 && (activeKind === 'alle' || KINDS.find(k => k.key === activeKind).lists.includes(list))
  const q = cleanTerm(query)
  const canManageGroups = canDo(role, 'manage_workgroups')
  const boardOn = featureEnabled('board') && canDo(role, 'read_board') && role !== 'professional'

  function groupPath(g) {
    if (g.isChat) return `${basePath}/chat?thread=${g.id}`
    if (canManageGroups) return `${basePath}/groepen?groep=${g.id}`
    if (boardOn) return `${basePath}/community?filter=wg:${g.id}`
    return `${basePath}/groepen?groep=${g.id}`
  }

  return (
    <div ref={rootRef} className={`global-search ${open ? 'global-search--open' : ''}`}>
      {open && (
        <div className={`global-search-dropdown ${results || loading ? '' : 'global-search-dropdown--hint'}`}>
          {!results && !loading && (
            <div className="global-search-hint">Zoek in het prikbord, events, leden, je chats en documenten.</div>
          )}
          {loading && !results && <div className="global-search-loading">Zoeken...</div>}

          {kindsFound.length > 1 && (
            <div className="global-search-kinds" role="group" aria-label="Soort">
              {[{ key: 'alle', label: 'Alles' }, ...kindsFound].map(k => (
                <button key={k.key} type="button"
                  className={`global-search-kind ${activeKind === k.key ? 'global-search-kind--active' : ''}`}
                  aria-pressed={activeKind === k.key}
                  onClick={() => setKind(k.key)}>{k.label}</button>
              ))}
            </div>
          )}

          {results && (
            <div className="global-search-results">
              {totalResults === 0 ? (
                <div className="global-search-empty">
                  <p>Geen resultaten voor "{q}"</p>
                </div>
              ) : (
                <>
                  {shown('posts') && (
                    <SearchSection title="Prikbord" icon="fa-solid fa-thumbtack">
                      {results.posts.map(p => (
                        <SearchItem key={p.id} title={snippet(p.text, q, 70)} subtitle={p.author?.full_name} time={p.created_at} onClick={() => goTo(`${basePath}/community?post=${p.id}`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('comments') && (
                    <SearchSection title="Reacties" icon="fa-solid fa-comment">
                      {results.comments.map(c => (
                        <SearchItem key={c.id} title={snippet(c.text, q, 70)}
                          subtitle={[c.author?.full_name, c.update?.title].filter(Boolean).join(' · ')}
                          time={c.created_at}
                          onClick={() => goTo(c.post_id ? `${basePath}/community?post=${c.post_id}` : `${basePath}/community?filter=team&item=${c.update_id}`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('events') && (
                    <SearchSection title="Events" icon="fa-solid fa-calendar">
                      {results.events.map(e => (
                        <SearchItem key={e.id} title={e.title} subtitle={e.location} meta={formatDate(e.date)} onClick={() => goTo(`${basePath}/events?open=${e.id}`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('members') && (
                    <SearchSection title="Leden" icon="fa-solid fa-user">
                      {results.members.map(m => (
                        <SearchItem key={m.id} title={m.profile?.full_name || 'Onbekend'} subtitle={m.profile?.company} onClick={() => goTo(`${basePath}/members?lid=${m.profile?.id}`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('groups') && (
                    <SearchSection title="Groepen en chats" icon="fa-solid fa-people-group">
                      {results.groups.map(g => (
                        <SearchItem key={g.id} title={g.isChat ? g.title : g.name} subtitle={snippet(g.isChat ? g.topic : g.description, q, 80)} meta={g.isChat ? 'Groepschat' : 'Groep'} onClick={() => goTo(groupPath(g))} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('messages') && (
                    <SearchSection title="Berichten in je chats" icon="fa-solid fa-message">
                      {results.messages.map(m => (
                        <SearchItem key={m.id} title={snippet(m.body, q, 70)}
                          subtitle={[m.sender?.full_name, m.thread?.kind === 'group' ? m.thread?.title : null].filter(Boolean).join(' · ')}
                          time={m.created_at} onClick={() => goTo(`${basePath}/chat?thread=${m.thread_id}`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('updates') && (
                    <SearchSection title="Projectnieuws" icon="fa-solid fa-bullhorn">
                      {results.updates.map(u => (
                        <SearchItem key={u.id} title={u.title} subtitle={snippet(u.body, q)} time={u.created_at} onClick={() => goTo(`${basePath}/updates?item=${u.id}`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('decisions') && (
                    <SearchSection title="Vergaderbesluiten" icon="fa-solid fa-gavel">
                      {results.decisions.map(d => (
                        <SearchItem key={d.id} title={d.text} subtitle={d.meeting?.title ? `Vergadering: ${d.meeting.title}` : ''} time={d.created_at} onClick={() => goTo(d.meeting?.id ? `${basePath}/events?open=${d.meeting.id}` : `${basePath}/events`)} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('documents') && (
                    <SearchSection title="Documenten" icon="fa-solid fa-folder">
                      {results.documents.map(d => (
                        <SearchItem key={d.id} title={d.title} subtitle={d.file_name}
                          time={d.created_at} onClick={() => openProjectFile(d.file_path)} fileType={d.file_type} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('meetingFiles') && (
                    <SearchSection title="Vergader-bestanden" icon="fa-solid fa-paperclip">
                      {results.meetingFiles.map(f => (
                        <SearchItem key={f.id} title={f.file_name}
                          subtitle={f.meeting?.title ? `Vergadering: ${f.meeting.title}` : ''}
                          time={f.created_at} onClick={() => openProjectFile(f.file_path)} fileType={f.file_type} />
                      ))}
                    </SearchSection>
                  )}
                  {shown('proUpdates') && (
                    <SearchSection title="Updates van adviseurs" icon="fa-solid fa-hard-hat">
                      {results.proUpdates.map(u => (
                        <SearchItem key={u.id} title={u.title} subtitle={snippet(u.body, q)} time={u.created_at} onClick={() => goTo(`${basePath}/pro-updates`)} />
                      ))}
                    </SearchSection>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      <div className="global-search-row">
        <button className="global-search-trigger" onClick={open ? handleClose : handleOpen} title="Zoeken (Ctrl+K)" aria-label={open ? 'Zoeken sluiten' : 'Zoeken'}>
          <i className={`fa-solid ${open ? 'fa-xmark' : 'fa-magnifying-glass'}`} />
        </button>
        <div className="global-search-bar">
          <i className="fa-solid fa-magnifying-glass global-search-bar__icon" aria-hidden="true" />
          <input ref={inputRef} type="search" enterKeyHint="search" value={query} onChange={handleInput}
            placeholder="Zoeken" aria-label="Zoeken" />
          {query && (
            <button type="button" className="global-search-clear" onClick={clearQuery} aria-label="Zoekterm wissen">
              <i className="fa-solid fa-circle-xmark" />
            </button>
          )}
        </div>
        {open && (
          <button type="button" className="global-search-close" onClick={handleClose} aria-label="Zoeken sluiten">
            <i className="fa-solid fa-xmark" />
          </button>
        )}
      </div>
    </div>
  )
}

function formatDate(d) {
  if (!d) return ''
  const date = new Date(d)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
}

function SearchSection({ title, icon, children }) {
  return (
    <div className="search-section">
      <h4 className="search-section__title"><i className={icon} /> {title}</h4>
      <div className="search-section__list">{children}</div>
    </div>
  )
}

function SearchItem({ title, subtitle, time, meta, href, fileType, onClick }) {
  const content = (
    <>
      <div className="search-item__left">
        {fileType && <i className={fileIcon(fileType)} style={{ color: fileIconColor(fileType) }} />}
        <div>
          <span className="search-item__title">{title}</span>
          {subtitle && <span className="search-item__subtitle">{subtitle}</span>}
        </div>
      </div>
      <span className="search-item__time">{meta || (time ? timeAgo(time) : '')}</span>
    </>
  )

  if (href) {
    return <a href={href} target="_blank" rel="noopener noreferrer" className="search-item">{content}</a>
  }
  if (onClick) {
    return <button type="button" className="search-item" onClick={onClick}>{content}</button>
  }
  return <div className="search-item">{content}</div>
}
