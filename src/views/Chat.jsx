import { useState, useEffect, useRef, useMemo, Fragment } from 'react'
import PageSearch from '../components/PageSearch'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../contexts/AuthContext'
import { useProject } from '../contexts/ProjectContext'
import { useSupportChat } from '../hooks/useSupportChat'
import { useMemberChat } from '../hooks/useMemberChat'
import { useToast } from '../components/Toast'
import { canDo } from '../lib/permissions'
import ConfirmModal from '../components/ConfirmModal'
import NewDirectModal from '../components/Chat/NewDirectModal'
import NewGroupModal from '../components/Chat/NewGroupModal'
import GroupInfoModal from '../components/Chat/GroupInfoModal'
import Avatar from '../components/Chat/Avatar'
import PushBanner from '../components/Chat/PushBanner'
import { lockBodyScroll, isNarrowScreen } from '../lib/scrollLock'
import { promptDemoSignup } from '../lib/demo'
import { useTheme } from '../contexts/ThemeContext'
import { safeStorage } from '../lib/safeStorage'
import { DEMO_DM_SCRIPTS } from '../content/demoChats'
import './Chat.css'

const EMOJI = ['👍', '🙏', '😊', '🎉', '❤️', '👋', '😅', '🤔', '👌', '🙌', '✅', '🚀']

/* ── Kleine helpers ───────────────────────────────────────────────────────── */

function Attachment({ bucket, path, name, type }) {
  const [url, setUrl] = useState(null)
  useEffect(() => {
    let active = true
    supabase.storage
      .from(bucket)
      .createSignedUrl(path, 3600)
      .then(({ data }) => { if (active) setUrl(data?.signedUrl ?? null) })
    return () => { active = false }
  }, [bucket, path])

  const isImage = (type || '').startsWith('image/')
  if (!url) return <div className="chat-att chat-att--loading">Bijlage laden…</div>
  if (isImage) {
    return (
      <a href={url} target="_blank" rel="noreferrer">
        <img className="chat-att-img" src={url} alt={name || 'bijlage'} />
      </a>
    )
  }
  return (
    <a className="chat-att" href={url} target="_blank" rel="noreferrer">
      <i className="fa-solid fa-file-pdf" aria-hidden="true" /> {name || 'Bijlage'}
    </a>
  )
}

// True on touch screens, where a hover-only control cannot be reached.
function noHover() {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(hover: none)').matches
}

function formatTime(iso) {
  if (!iso) return ''
  try {
    const d = new Date(iso)
    const today = new Date()
    if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })
    const diffDays = Math.round((today - d) / 86400000)
    if (diffDays < 7) return d.toLocaleDateString('nl-NL', { weekday: 'short' })
    return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })
  } catch { return '' }
}

function formatClock(iso) {
  try { return new Date(iso).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) } catch { return '' }
}

function dayLabel(iso) {
  const d = new Date(iso)
  const today = new Date()
  const yest = new Date(); yest.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Vandaag'
  if (d.toDateString() === yest.toDateString()) return 'Gisteren'
  return d.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' })
}

function firstName(name) {
  return (name || '').split(' ')[0] || 'Lid'
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Splitst tekst in stukken en licht @Naam van deelnemers uit. */
function renderWithMentions(text, names) {
  if (!text || !names || names.length === 0) return text
  const re = new RegExp(`@(${names.map(escapeRe).join('|')})`, 'g')
  const out = []
  let last = 0, m
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(text.slice(last, m.index))
    out.push(<span key={m.index} className="chat-mention">@{m[1]}</span>)
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/* ── Support-gesprekken normaliseren naar dezelfde thread-vorm ─────────────── */

function normalizeSupport(c, teamName, logoUrl) {
  return {
    id: c.id,
    source: 'support',
    kind: 'support',
    // Naam uit het gesprek zelf, zodat een gesprek nooit het label van een
    // ander project kan dragen.
    title: c.project?.name ? `Team ${c.project.name}` : teamName,
    subtitle: 'Reageert meestal binnen één werkdag',
    // Team-avatar = het projectlogo; dat is identiteit, geen icoon. Zonder logo
    // een headset: leest overal als "support", waar de reddingsboei dat niet deed.
    avatarUrl: logoUrl || null,
    icon: 'fa-solid fa-headset',
    last: c.last
      ? { body: c.last.body || (c.last.attachment_path ? '📎 Bijlage' : ''), created_at: c.last.created_at, mine: c.last.sender_role === 'user', senderName: null }
      : null,
    last_message_at: c.last_message_at,
    unread: c.unread,
    muted: false,
    archived: false,
    messages: c.messages,
  }
}

/* ── Pagina ────────────────────────────────────────────────────────────────── */

export default function Chat() {
  const { user } = useAuth()
  const { project, role, featureEnabled, readOnly, basePath } = useProject()
  const toast = useToast()
  const me = user?.id

  // Ledenchat alleen voor leden (member+) en als de module aan staat.
  const chatOn = featureEnabled('chat') && canDo(role, 'use_member_chat')
  const canCreateGroup =
    chatOn && (project?.chat_group_creation === 'moderators' ? canDo(role, 'moderate_board') : true)
  const canModerate = canDo(role, 'moderate_board')

  // Supportchat met het team hoort bij buuur pro; een light-groep heeft alleen
  // ledenchat.
  const supportOn = featureEnabled('support')
  const support = useSupportChat()
  const chat = useMemberChat({ enabled: chatOn })

  const teamName = project?.name ? `Team ${project.name}` : 'Support'

  // Demo: voorbeeld-privégesprekken met demo-personen (zie content/demoChats.js).
  const [demoPeople, setDemoPeople] = useState([])
  const [demoReadIds, setDemoReadIds] = useState(() => new Set())
  useEffect(() => {
    if (!readOnly || !project?.id) return
    let stale = false
    supabase
      .from('memberships')
      .select('profile:profiles(id, full_name, avatar_url)')
      .eq('project_id', project.id)
      .order('joined_at', { ascending: true })
      .limit(40)
      .then(({ data }) => {
        if (stale) return
        const people = (data || []).map((m) => m.profile).filter((p) => p?.avatar_url && p?.full_name)
        setDemoPeople(people.slice(0, DEMO_DM_SCRIPTS.length))
      })
    return () => { stale = true }
  }, [readOnly, project?.id])
  const demoThreads = useMemo(() => {
    if (!readOnly) return []
    const now = Date.now()
    return demoPeople.map((p, i) => {
      const script = DEMO_DM_SCRIPTS[i]
      const id = `demo-dm-${p.id}`
      const messages = script.messages.map((m, j) => ({
        id: `${id}-${j}`,
        body: m.text,
        created_at: new Date(now - m.ago * 60000).toISOString(),
        mine: m.from === 'me',
        senderName: m.from === 'me' ? null : p.full_name,
        senderAvatar: m.from === 'me' ? null : p.avatar_url,
        attachment: null, deleted: false, edited: false, read: true,
      }))
      const last = messages[messages.length - 1]
      return {
        id, source: 'demo', kind: 'direct', title: p.full_name, avatarUrl: p.avatar_url,
        last: { body: last.body, created_at: last.created_at, mine: last.mine, senderName: null },
        last_message_at: last.created_at,
        unread: demoReadIds.has(id) ? 0 : script.unread,
        muted: false, archived: false, messages,
      }
    })
  }, [readOnly, demoPeople, demoReadIds])

  // Eén gesorteerde lijst per sectie.
  const directThreads = useMemo(() => {
    const s = supportOn ? support.conversations.map((c) => normalizeSupport(c, teamName, project?.logo_url)) : []
    const d = chat.threads.filter((t) => t.kind === 'direct')
    return [...s, ...d, ...demoThreads].sort((a, b) => (b.last_message_at || '').localeCompare(a.last_message_at || ''))
  }, [supportOn, support.conversations, chat.threads, teamName, project?.logo_url, demoThreads])

  const groupThreads = useMemo(
    () => chat.threads.filter((t) => t.kind === 'group'),
    [chat.threads],
  )

  const allThreads = useMemo(() => [...directThreads, ...groupThreads], [directThreads, groupThreads])

  const [selectedId, setSelectedId] = useState(null)
  // The list shows one kind at a time: direct conversations or groups. The demo
  // starts on groups, where its tour points.
  const [listTab, setListTab] = useState('alles') // 'alles' | 'direct' | 'groepen'
  const [mobileThread, setMobileThread] = useState(false)
  const [draft, setDraft] = useState('')
  const [file, setFile] = useState(null)
  const [showEmoji, setShowEmoji] = useState(false)
  const [modal, setModal] = useState(null) // 'direct' | 'group' | 'info' | null
  const [confirm, setConfirm] = useState(null) // { message, onConfirm }
  const [discoverOpen, setDiscoverOpen] = useState(true)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [highlightId, setHighlightId] = useState(null)
  // Touch only: the own message that was tapped, so its delete button shows.
  const [tappedId, setTappedId] = useState(null)
  const [mentionIds, setMentionIds] = useState(() => new Set())

  const bodyRef = useRef(null)
  // Fris-look op desktop: de gesprekkenlijst is een smalle iconenbalk die je
  // kunt uitklappen. De keuze wordt per browser onthouden.
  const { look } = useTheme()
  const [railOpen, setRailOpen] = useState(() => safeStorage.getItem('buuur-chat-rail') === 'open')
  const rail = look === 'fris' && !railOpen
  function setRail(open) {
    safeStorage.setItem('buuur-chat-rail', open ? 'open' : 'closed')
    setRailOpen(open)
  }

  // Demo: berichten verschijnen alleen lokaal in het gesprek, er wordt niets opgeslagen.
  const [demoSent, setDemoSent] = useState({})
  const fileRef = useRef(null)

  const selected = useMemo(() => allThreads.find((t) => t.id === selectedId) || null, [allThreads, selectedId])

  // Berichten van de geselecteerde thread (support: vooraf geladen; chat: lazy).
  const messages = useMemo(() => {
    if (!selected) return []
    const local = demoSent[selected.id] || []
    if (selected.source === 'demo') return [...selected.messages, ...local]
    if (selected.source === 'support') {
      return [...selected.messages.map((m) => ({
        id: m.id, body: m.body, created_at: m.created_at,
        mine: m.sender_role === 'user',
        senderName: m.sender_role === 'user' ? null : teamName,
        senderAvatar: null,
        attachment: m.attachment_path ? { bucket: 'support-attachments', path: m.attachment_path, name: m.attachment_name, type: m.attachment_type } : null,
        deleted: false, edited: false, read: !!m.read_at,
      })), ...local]
    }
    return [...(chat.messagesByThread[selected.id] || []).map((m) => ({
      id: m.id, body: m.body, created_at: m.created_at,
      mine: m.sender_id === me,
      senderId: m.sender_id,
      senderName: m.sender?.full_name || 'Lid',
      senderAvatar: m.sender?.avatar_url || null,
      attachment: m.attachment_path && !m.deleted_at ? { bucket: 'chat-attachments', path: m.attachment_path, name: m.attachment_name, type: m.attachment_type } : null,
      deleted: !!m.deleted_at, edited: !!m.edited_at, read: false,
    })), ...local]
  }, [selected, chat.messagesByThread, me, teamName, demoSent])

  // ?met=<profileId> (from a member's profile): start or reopen the direct conversation.
  const metHandled = useRef(false)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const other = params.get('met')
    if (!other || !chatOn || metHandled.current) return
    metHandled.current = true
    const url = new URL(window.location.href); url.searchParams.delete('met'); window.history.replaceState({}, '', url)
    chat.startDirect(other).then((id) => { if (id) openThread(id) }).catch((err) => toast.error(err.message))
  }, [chatOn]) // eslint-disable-line react-hooks/exhaustive-deps

  // ?thread=<id> deeplink (e-mails, notificaties) → selecteren.
  // Also reacts to the address changing while Chat is open (search from the chat page).
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const t = params.get('thread')
    if (t && allThreads.some((x) => x.id === t)) {
      setSelectedId(t); setMobileThread(true)
      params.delete('thread')
      const rest = params.toString()
      navigate({ search: rest ? `?${rest}` : '' }, { replace: true })
    }
  }, [allThreads, location.search]) // eslint-disable-line react-hooks/exhaustive-deps

  // Standaard het nieuwste gesprek kiezen zodra er data is (desktop).
  useEffect(() => {
    if (!selectedId && allThreads.length > 0) {
      setSelectedId(allThreads[0].id)
    }
  }, [allThreads, selectedId])

  // Berichten laden + als gelezen markeren zodra een thread in beeld is.
  useEffect(() => {
    if (!selected) return
    if (selected.source === 'chat') chat.loadMessages(selected.id)
    // On a phone the list is on screen until a conversation is opened: the
    // conversation that is selected in the background must keep its badge.
    const inView = mobileThread || !isNarrowScreen()
    if (inView && selected.unread > 0) {
      if (selected.source === 'demo') setDemoReadIds((prev) => new Set(prev).add(selected.id))
      else if (selected.source === 'support') support.markRead(selected.id)
      else chat.markRead(selected.id)
    }
  }, [selected?.id, selected?.unread, selected?.source, mobileThread]) // eslint-disable-line react-hooks/exhaustive-deps

  // Zoeken (gedebounced) over beide bronnen.
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults([]); return }
    let active = true
    const t = setTimeout(async () => {
      const [s, c] = await Promise.all([support.search(q), chat.search(q)])
      if (!active) return
      const sr = s.map((r) => ({ id: r.id, thread_id: r.conversation_id, source: 'support', body: r.body, created_at: r.created_at, mine: r.sender_role === 'user', senderName: r.sender_role === 'agent' ? teamName : null }))
      setResults([...sr, ...c].sort((a, b) => b.created_at.localeCompare(a.created_at)))
    }, 220)
    return () => { active = false; clearTimeout(t) }
  }, [query, support.search, chat.search, teamName])

  useEffect(() => { setTappedId(null) }, [selectedId])

  // Scroll naar onderen bij nieuw bericht / wisselen.
  useEffect(() => {
    if (highlightId) return
    if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
  }, [messages.length, selectedId, highlightId])

  useEffect(() => {
    if (!highlightId) return
    const el = document.getElementById(`chat-msg-${highlightId}`)
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    const t = setTimeout(() => setHighlightId(null), 2200)
    return () => clearTimeout(t)
  }, [highlightId, selectedId])

  // Mobiel: zodra een gesprek open staat, verdwijnt de onderbalk (zie Chat.css)
  // zodat de composer direct boven het toetsenbord zit, zoals in messenger-apps.
  useEffect(() => {
    document.body.classList.toggle('chat-thread-open', mobileThread)
    // Op mobiel: pagina-scroll vergrendelen zodat alleen de berichtenlijst scrolt
    // (geen rubber-banding van de hele pagina, geen verspringende composer).
    const unlock = mobileThread && isNarrowScreen() ? lockBodyScroll() : null

    // iOS laat het toetsenbord over de pagina schuiven in plaats van hem te
    // verkleinen, en schuift dan de hele pagina omhoog: kop en berichten
    // verdwenen boven het scherm. Het gesprek volgt daarom precies het
    // zichtbare deel (visualViewport): hoogte, en waar Safari naartoe is
    // geschoven. Zo blijft de kop bovenin en de composer boven het toetsenbord.
    const vv = window.visualViewport
    const root = document.documentElement
    // In the installed iOS app innerHeight shrinks with the keyboard too, so
    // compare against the tallest viewport seen instead.
    let full = 0
    function fit() {
      if (!vv) return
      full = Math.max(full, vv.height, window.innerHeight)
      root.style.setProperty('--chat-vv-h', `${Math.round(vv.height)}px`)
      root.style.setProperty('--chat-vv-top', `${Math.round(vv.offsetTop)}px`)
      root.style.setProperty('--chat-vv-left', `${Math.round(vv.offsetLeft)}px`)
      root.style.setProperty('--chat-vv-w', `${Math.round(vv.width)}px`)
      // Toetsenbord open: het zichtbare deel is flink kleiner dan het venster.
      document.body.classList.toggle('chat-kb-open', vv.height < full - 120)
      const el = bodyRef.current
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 200) el.scrollTop = el.scrollHeight
    }
    const fitted = mobileThread && isNarrowScreen() && vv
    if (fitted) {
      fit()
      vv.addEventListener('resize', fit)
      vv.addEventListener('scroll', fit)
    }
    return () => {
      document.body.classList.remove('chat-thread-open'); unlock?.()
      if (fitted) {
        vv.removeEventListener('resize', fit)
        vv.removeEventListener('scroll', fit)
        ;['--chat-vv-h', '--chat-vv-top', '--chat-vv-left', '--chat-vv-w'].forEach((n) => root.style.removeProperty(n))
        document.body.classList.remove('chat-kb-open')
      }
    }
  }, [mobileThread])

  // Toetsenbord open/dicht (visualViewport verandert): onderaan blijven als we daar al waren.
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    function onResize() {
      const el = bodyRef.current
      if (!el) return
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160
      if (nearBottom) requestAnimationFrame(() => { el.scrollTop = el.scrollHeight })
    }
    vv.addEventListener('resize', onResize)
    return () => vv.removeEventListener('resize', onResize)
  }, [])

  // Composer groeit mee met de tekst (max-height via CSS), zoals in messenger-apps.
  const inputRef = useRef(null)
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    el.style.height = 'auto'
    // scrollHeight telt de randen niet mee, maar het veld is border-box. Zonder
    // die correctie komt het vakje 2px tekort en houdt het permanent een
    // schuifbalk, ook als het leeg is.
    const borderY = el.offsetHeight - el.clientHeight
    const max = 132
    const hoogte = Math.min(el.scrollHeight + borderY, max)
    el.style.height = `${hoogte}px`
    // Zelf bepalen of er een schuifbalk mag zijn, in plaats van het aan de
    // browser overlaten: bij gebroken regelhoogtes kan scrollHeight een pixel
    // boven clientHeight uitkomen en verschijnt er alsnog een balk in een veld
    // dat gewoon past. Scrollen hoeft alleen als we tegen de maxhoogte zitten.
    el.style.overflowY = hoogte < max ? 'hidden' : 'auto'
  }, [draft])


  function openThread(id) {
    setSelectedId(id)
    setMobileThread(true)
    setShowEmoji(false)
    setMentionIds(new Set())
  }

  function openResult(res) {
    openThread(res.thread_id)
    setQuery('')
    setResults([])
    setHighlightId(res.id)
  }

  async function handleSend(e) {
    e.preventDefault()
    if (readOnly) {
      const demoText = draft.trim()
      if (!demoText || !selected) { promptDemoSignup(); return }
      const first = Object.keys(demoSent).length === 0
      setDemoSent((prev) => ({
        ...prev,
        [selected.id]: [...(prev[selected.id] || []), {
          id: `demo-${Date.now()}`, body: demoText, created_at: new Date().toISOString(),
          mine: true, senderName: null, senderAvatar: null, attachment: null,
          deleted: false, edited: false, read: false,
        }],
      }))
      setDraft(''); setFile(null); setShowEmoji(false)
      if (first) toast.success('Dit is een demo: je bericht is alleen voor jou zichtbaar.')
      return
    }
    const text = draft.trim()
    if (!text && !file) return
    const sentFile = file
    setDraft(''); setFile(null); setShowEmoji(false)
    if (!selected && !supportOn) return
    try {
      if (!selected || selected.source === 'support') {
        const id = await support.sendMessage(selected?.id ?? null, text, sentFile)
        if (id) openThread(id)
      } else {
        await chat.sendMessage(selected.id, text, sentFile, activeMentions(text))
        setMentionIds(new Set())
      }
    } catch (err) {
      toast.error(err.message)
      setDraft(text); setFile(sentFile)
    }
  }

  function pickFile(e) {
    const f = e.target.files?.[0]
    if (!f) return
    if (f.size > 10 * 1024 * 1024) { toast.error('Bestand is te groot (max 10MB).'); return }
    setFile(f)
    if (fileRef.current) fileRef.current.value = ''
  }

  async function handleJoin(threadId) {
    if (readOnly) { promptDemoSignup(); return }
    try { await chat.joinGroup(threadId); openThread(threadId); toast.success('Je bent aangesloten bij de groep.') }
    catch (err) { toast.error(err.message) }
  }

  // Nieuwe gesprekken starten kan niet in de demo: de RLS zou het toch weigeren,
  // dus vragen we meteen om aan te melden i.p.v. een foutmelding te tonen.
  function openChatModal(name) {
    if (readOnly) { promptDemoSignup(); return }
    setModal(name)
  }

  async function handleStartDirect(otherId) {
    try { const id = await chat.startDirect(otherId); setModal(null); openThread(id) }
    catch (err) { toast.error(err.message) }
  }

  async function handleCreateGroup(payload) {
    try { const id = await chat.createGroup(payload); setModal(null); openThread(id); toast.success('Groep aangemaakt.') }
    catch (err) { toast.error(err.message) }
  }

  function askLeave(thread) {
    if (readOnly) { promptDemoSignup(); return }
    setConfirm({
      message: `Groep "${thread.title}" verlaten? Je kunt later weer aansluiten als de groep open is.`,
      label: 'Verlaten',
      onConfirm: async () => {
        try { await chat.leaveGroup(thread.id); setSelectedId(null); setMobileThread(false); setModal(null) }
        catch (err) { toast.error(err.message) }
      },
    })
  }

  function askArchive(thread) {
    if (readOnly) { promptDemoSignup(); return }
    setConfirm({
      message: `Groep "${thread.title}" archiveren? Niemand kan er dan nog in schrijven.`,
      label: 'Archiveren',
      onConfirm: async () => {
        try { await chat.archiveGroup(thread.id); setSelectedId(null); setMobileThread(false); setModal(null); toast.success('Groep gearchiveerd.') }
        catch (err) { toast.error(err.message) }
      },
    })
  }

  function askHide(thread) {
    if (readOnly) { promptDemoSignup(); return }
    setConfirm({
      message: `Gesprek met ${firstName(thread.title)} verwijderen uit je lijst? Stuurt ${firstName(thread.title)} een nieuw bericht, dan komt het gesprek vanzelf terug.`,
      label: 'Verwijderen',
      onConfirm: async () => {
        try { await chat.hideThread(thread.id); setSelectedId(null); setMobileThread(false) }
        catch (err) { toast.error(err.message) }
      },
    })
  }

  function askDeleteMessage(msg) {
    if (readOnly) { promptDemoSignup(); return }
    setConfirm({
      message: 'Dit bericht verwijderen? Anderen zien dan "Bericht verwijderd".',
      label: 'Verwijderen',
      onConfirm: async () => {
        try { await chat.deleteMessage(msg.id) } catch (err) { toast.error(err.message) }
      },
    })
  }

  const searching = query.trim().length >= 2
  const isGroup = selected?.kind === 'group'
  const isDirect = selected?.kind === 'direct'

  // @-vermeldingen: alleen in groepen; suggesties op basis van de tekst achter de laatste '@'.
  const participantNames = useMemo(
    () => (selected?.source === 'chat' ? (selected.participants || []).map((p) => p.full_name).filter(Boolean) : []),
    [selected],
  )
  const mentionMatch = isGroup ? draft.match(/(?:^|\s)@([^\s@]{0,30})$/) : null
  const mentionOptions = useMemo(() => {
    if (!mentionMatch || !selected) return []
    const q = mentionMatch[1].toLowerCase()
    return (selected.others || [])
      .filter((p) => p.full_name && p.full_name.toLowerCase().includes(q))
      .slice(0, 6)
  }, [mentionMatch, selected])

  function pickMention(p) {
    setDraft((d) => d.replace(/@[^\s@]{0,30}$/, `@${p.full_name} `))
    setMentionIds((prev) => new Set(prev).add(p.id))
  }

  // Vermeldingen die nog echt in de tekst staan (gebruiker kan ze weer weghalen).
  function activeMentions(text) {
    if (!selected || selected.source !== 'chat') return []
    return [...mentionIds].filter((id) => {
      const p = selected.participants.find((x) => x.id === id)
      return p?.full_name && text.includes(`@${p.full_name}`)
    })
  }
  // Light zonder gekozen gesprek: er is geen team om aan te schrijven.
  const noThread = !selected && !supportOn
  const canPost = !!selected && (selected.source === 'support' || (!selected.archived && chatOn))
  const isNarrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 768px)').matches
  const composerPlaceholder = !selected ? 'Stel je vraag aan het team…'
    : selected.source === 'support' || isNarrow ? 'Typ een bericht…'
    : isGroup ? `Bericht aan ${selected.title}…` : `Bericht aan ${firstName(selected.title)}…`

  /* ── Render ─────────────────────────────────────────────────────────────── */

  function renderConv(t) {
    const snippet = t.last
      ? `${t.last.mine ? 'Jij: ' : t.kind === 'group' && t.last.senderName ? `${t.last.senderName}: ` : ''}${t.last.body}`
      : t.kind === 'group' ? (t.topic || 'Nog geen berichten') : 'Nog geen berichten'
    return (
      <button
        key={t.id}
        type="button"
        className={`chat-conv ${t.id === selectedId ? 'chat-conv--active' : ''} ${t.muted ? 'chat-conv--muted' : ''} ${t.unread > 0 ? 'chat-conv--unread' : ''}`}
        title={rail ? t.title : undefined}
        aria-label={rail ? `${t.title}${t.unread > 0 ? `, ${t.unread} ongelezen` : ''}` : undefined}
        data-tour={t.kind === 'group' ? 'chat-group' : undefined}
        onClick={() => openThread(t.id)}
      >
        <Avatar url={t.avatarUrl} name={t.title} emoji={t.emoji} icon={t.icon || (t.kind === 'group' ? 'fa-solid fa-hashtag' : null)} />
        <span className="chat-conv__mid">
          <span className="chat-conv__top">
            <span className="chat-conv__name">
              {t.title}
              {t.kind === 'group' && t.joinPolicy === 'invite' && <i className="fa-solid fa-lock chat-conv__ic" aria-label="Besloten groep" />}
              {t.muted && <i className="fa-solid fa-bell-slash chat-conv__ic" aria-label="Gedempt" />}
            </span>
            <span className="chat-conv__time">{t.last ? formatTime(t.last.created_at) : ''}</span>
          </span>
          <span className="chat-conv__snip">{snippet}</span>
        </span>
        {t.unread > 0 && <span className="chat-conv__badge">{t.unread > 9 ? '9+' : t.unread}</span>}
      </button>
    )
  }

  // Tabs only where there are two kinds to choose from and the list is not the
  // collapsed desktop rail, which shows avatars of both.
  // The rail only exists on desktop (see Chat.css): on a phone the list is always full.
  const tabbed = chatOn && (isNarrow || !rail)
  // Alles: every conversation in one list, the most recent first.
  const everything = [...directThreads, ...groupThreads].sort((a, b) => (b.last_message_at || '').localeCompare(a.last_message_at || ''))
  const directUnread = directThreads.reduce((n, t) => n + (t.unread || 0), 0)
  const groupUnread = groupThreads.reduce((n, t) => n + (t.unread || 0), 0)

  return (
    <div className={`view-chat ${mobileThread ? 'view-chat--thread' : ''}`}>
      {/* ── Gesprekkenlijst + zoeken ─────────────────────────────────────── */}
      <aside className={`chat-list ${rail ? 'chat-list--rail' : ''}`}>
        <div className="view-header chat-list__title">
          <div className="view-header__row">
            <h1>Chat</h1>
            <div className="view-header__tools">
              <PageSearch />
              {/* Phone: the + sits in the title row, as on every other page. */}
              {chatOn && (
                <button type="button" className="btn-primary chat-new-head" onClick={() => openChatModal('direct')}>
                  <i className="fa-solid fa-plus" aria-hidden="true" /> Nieuw gesprek
                </button>
              )}
            </div>
          </div>
        </div>
        {chatOn && !rail && <PushBanner />}
        <div className="chat-list__search">
          {rail && (
            <button type="button" className="chat-rail__btn" onClick={() => setRail(true)} aria-label="Zoek in gesprekken" title="Zoeken">
              <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            </button>
          )}
          <div className={`chat-search ${searching ? 'chat-search--active' : ''}`}>
            <i className="fa-solid fa-magnifying-glass" aria-hidden="true" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Zoek in gesprekken…"
              aria-label="Zoek in gesprekken"
            />
            {query && (
              <button type="button" className="chat-search__clear" onClick={() => setQuery('')} aria-label="Wis zoekopdracht">
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>
            )}
          </div>
          {chatOn && (
            <div className="chat-new">
              <button type="button" className="chat-new__btn" onClick={() => openChatModal('direct')} aria-label="Nieuw gesprek">
                <i className="fa-solid fa-plus" aria-hidden="true" />
              </button>
            </div>
          )}
          {look === 'fris' && (
            <button
              type="button"
              className="chat-rail__toggle"
              onClick={() => setRail(rail)}
              aria-label={rail ? 'Gesprekkenlijst uitklappen' : 'Gesprekkenlijst inklappen'}
              title={rail ? 'Uitklappen' : 'Inklappen'}
            >
              <i className={`fa-solid ${rail ? 'fa-angles-right' : 'fa-angles-left'}`} aria-hidden="true" />
            </button>
          )}
        </div>

        {searching ? (
          <div className="chat-results">
            <div className="chat-results__count">
              {results.length === 0 ? 'Geen resultaten' : `${results.length} ${results.length === 1 ? 'resultaat' : 'resultaten'}`}
            </div>
            {results.map((r) => (
              <button key={r.id} type="button" className="chat-result" onClick={() => openResult(r)}>
                <div className="chat-result__who">
                  <span>{r.mine ? 'Jij' : r.senderName || 'Lid'}</span>
                  <span className="chat-result__time">{new Date(r.created_at).toLocaleDateString('nl-NL', { day: 'numeric', month: 'short' })}</span>
                </div>
                <div className="chat-result__txt">{r.body}</div>
              </button>
            ))}
          </div>
        ) : (
          <div className="chat-convs">
            {tabbed && (
              <div className="chat-tabs">
                <div className="seg-tabs" role="tablist" aria-label="Soort gesprek">
                  {[['alles', 'Alles', 0], ['direct', 'Direct', directUnread], ['groepen', 'Groepen', groupUnread]].map(([key, label, n]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={listTab === key}
                      className={`seg-tab ${listTab === key ? 'seg-tab--active' : ''}`}
                      onClick={() => setListTab(key)}
                    >
                      {label}
                      {n > 0 && <span className="seg-tab__count">{n > 9 ? '9+' : n}</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {tabbed && listTab === 'alles' && (
              everything.length === 0
                ? <p className="chat-convs__empty">Nog geen gesprekken</p>
                : everything.map(renderConv)
            )}
            {(!tabbed || listTab === 'direct') && (
              <>
                {!tabbed && <div className="chat-convs__label">Direct</div>}
                {directThreads.length === 0 ? (
                  <p className="chat-convs__empty">{supportOn ? 'Je gesprek met het team verschijnt hier.' : 'Je privégesprekken verschijnen hier.'}</p>
                ) : directThreads.map(renderConv)}
              </>
            )}

            {chatOn && (!tabbed || listTab === 'groepen') && (
              <>
                {!tabbed && <div className="chat-convs__label">Groepen</div>}
                {groupThreads.length === 0 ? (
                  <p className="chat-convs__empty">
                    {canCreateGroup ? 'Nog geen groepen' : 'Je zit nog in geen groep.'}
                  </p>
                ) : groupThreads.map(renderConv)}
              </>
            )}

            {chatOn && (!tabbed || listTab !== 'direct') && (
              <>
                {chat.discover.length > 0 && (
                  <>
                    <button type="button" className="chat-convs__label chat-convs__label--btn" onClick={() => setDiscoverOpen((o) => !o)} aria-expanded={discoverOpen}>
                      <span>Ontdek groepen <span className="chat-convs__count">{chat.discover.length}</span></span>
                      <i className={`fa-solid fa-chevron-${discoverOpen ? 'up' : 'down'}`} aria-hidden="true" />
                    </button>
                    {discoverOpen && chat.discover.map((t) => (
                      <div key={t.id} className="chat-conv chat-conv--discover">
                        <Avatar emoji={t.emoji} name={t.title} icon={t.emoji ? null : 'fa-solid fa-hashtag'} />
                        <span className="chat-conv__mid">
                          <span className="chat-conv__top"><span className="chat-conv__name">{t.title}</span></span>
                          <span className="chat-conv__snip">{t.participants.length} {t.participants.length === 1 ? 'lid' : 'leden'}{t.topic ? ` · ${t.topic}` : ''}</span>
                        </span>
                        <button type="button" className="chat-join" onClick={() => handleJoin(t.id)}>Aansluiten</button>
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        )}
      </aside>

      {/* ── Thread ───────────────────────────────────────────────────────── */}
      <section className="chat-thread">
        <header className="chat-head">
          <button type="button" className="chat-head__back" onClick={() => setMobileThread(false)} aria-label="Terug naar gesprekken">
            <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          </button>
          <div className="chat-head__avwrap">
            <Avatar
              size={42}
              url={selected?.avatarUrl || (!noThread && (!selected || selected.source === 'support') ? project?.logo_url : null)}
              name={selected?.title || (noThread ? 'Chat' : teamName)}
              emoji={selected?.emoji}
              icon={noThread ? 'fa-regular fa-comments' : !selected || selected.source === 'support' ? 'fa-solid fa-headset' : isGroup ? 'fa-solid fa-hashtag' : null}
            />
            {!noThread && (!selected || selected.source === 'support') && <span className="chat-head__on" />}
          </div>
          <div className="chat-head__txt">
            <div className="chat-head__title">
              {selected?.title || (noThread ? 'Chat' : teamName)}
              {isGroup && selected.joinPolicy === 'invite' && <i className="fa-solid fa-lock chat-head__lock" aria-label="Besloten groep" />}
            </div>
            <div className="chat-head__sub">
              {noThread ? 'Kies een gesprek of begin een nieuw gesprek'
                : !selected || selected.source === 'support' ? 'Reageert meestal binnen één werkdag'
                : isGroup ? (
                  <>
                    <span className="chat-stack">
                      {selected.participants.slice(0, 4).map((p) => <Avatar key={p.id} size={18} url={p.avatar_url} name={p.full_name} />)}
                    </span>
                    {selected.participants.length} {selected.participants.length === 1 ? 'lid' : 'leden'} · {selected.workgroupId ? 'groepschat' : selected.joinPolicy === 'open' ? 'open groep' : 'besloten groep'}{selected.topic ? ` · ${selected.topic}` : ''}
                  </>
                ) : 'Privégesprek · alleen jullie twee kunnen dit lezen'}
            </div>
          </div>
          {isDirect && (
            <div className="chat-head__actions">
              <button type="button" className="chat-icon modal-detail-actions__danger" onClick={() => askHide(selected)} aria-label="Gesprek verwijderen uit je lijst" title="Verwijderen uit je lijst">
                <i className="fa-solid fa-trash" aria-hidden="true" />
              </button>
            </div>
          )}
          {isGroup && (
            <div className="chat-head__actions">
              {selected.workgroupId && (
                <button type="button" className="chat-icon" onClick={() => navigate(`${basePath}/groepen/${selected.workgroupId}`)} aria-label="Naar de pagina van de groep" title="Groepspagina">
                  <i className="fa-solid fa-people-group" aria-hidden="true" />
                </button>
              )}
              <button type="button" className="chat-icon" onClick={() => setModal('info')} aria-label="Groepsinformatie en leden" title="Leden">
                <i className="fa-solid fa-user-group" aria-hidden="true" />
              </button>
              <button type="button" className="chat-icon" onClick={() => chat.setMuted(selected.id, !selected.muted).catch((e) => toast.error(e.message))} aria-label={selected.muted ? 'Dempen opheffen' : 'Dempen'} title={selected.muted ? 'Dempen opheffen' : 'Dempen'}>
                <i className={`fa-solid ${selected.muted ? 'fa-bell-slash' : 'fa-bell'}`} aria-hidden="true" />
              </button>
            </div>
          )}
        </header>

        <div
          className="chat-body"
          ref={bodyRef}
          onClick={tappedId ? (e) => { if (!e.target.closest('.chat-bubble')) setTappedId(null) } : undefined}
        >
          {(support.loading || (chatOn && chat.loading)) && allThreads.length === 0 ? (
            <div className="chat-hint">Laden...</div>
          ) : !selected || messages.length === 0 ? (
            <div className="chat-empty">
              <div className="chat-empty__ic"><i className="fa-regular fa-comment-dots" aria-hidden="true" /></div>
              {noThread ? (
                <>
                  <div className="chat-empty__t">Nog geen gesprek gekozen</div>
                  <div className="chat-empty__s">Kies een gesprek</div>
                </>
              ) : !selected || selected.source === 'support' ? (
                <>
                  <div className="chat-empty__t">Waarmee kunnen we je helpen?</div>
                  <div className="chat-empty__s">Stel je vraag aan het team</div>
                </>
              ) : isGroup ? (
                <>
                  <div className="chat-empty__t">Welkom in {selected.title}</div>
                  <div className="chat-empty__s">{selected.topic || 'Zet het gesprek in gang met een eerste bericht.'}</div>
                </>
              ) : (
                <>
                  <div className="chat-empty__t">Nieuw gesprek met {firstName(selected.title)}</div>
                  <div className="chat-empty__s">Alleen jullie twee kunnen dit gesprek lezen.</div>
                </>
              )}
            </div>
          ) : (
            messages.map((m, i) => {
              const prev = messages[i - 1]
              const showDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString()
              const isLast = i === messages.length - 1
              // Opeenvolgende berichten van dezelfde afzender (binnen 5 min) groeperen.
              const cont = !showDay && prev && !m.mine && prev.senderId === m.senderId && !prev.mine
                && new Date(m.created_at) - new Date(prev.created_at) < 5 * 60000
              const showSender = isGroup && !m.mine && !cont
              const canDelete = !m.deleted && selected.source === 'chat' && (m.mine || (isGroup && canModerate))
              return (
                <Fragment key={m.id}>
                  {showDay && <div className="chat-datesep">{dayLabel(m.created_at)}</div>}
                  <div id={`chat-msg-${m.id}`} className={`chat-msg ${m.mine ? 'chat-msg--out' : 'chat-msg--in'} ${cont ? 'chat-msg--cont' : ''}`}>
                    {isGroup && !m.mine && (
                      <span className="chat-msg__av">{!cont && <Avatar size={28} url={m.senderAvatar} name={m.senderName} />}</span>
                    )}
                    <div className="chat-msg__col">
                      {showSender && <div className="chat-sender">{m.senderName}</div>}
                      <div
                        className={`chat-bubble ${m.mine ? 'chat-bubble--out' : 'chat-bubble--in'} ${highlightId === m.id ? 'chat-bubble--hit' : ''} ${m.deleted ? 'chat-bubble--deleted' : ''} ${canDelete && tappedId === m.id ? 'chat-bubble--sel' : ''}`}
                        onClick={canDelete ? (e) => {
                          // Touch has no hover: a tap on the bubble shows or hides the delete button.
                          if (!noHover() || e.target.closest('a, button')) return
                          setTappedId((id) => (id === m.id ? null : m.id))
                        } : undefined}
                      >
                        {m.deleted ? (
                          <div className="chat-bubble__text">Bericht verwijderd</div>
                        ) : (
                          <>
                            {m.attachment && <Attachment {...m.attachment} />}
                            {m.body && <div className="chat-bubble__text">{isGroup ? renderWithMentions(m.body, participantNames) : m.body}</div>}
                          </>
                        )}
                        {canDelete && (
                          <button type="button" className="chat-bubble__del" onClick={() => { setTappedId(null); askDeleteMessage(m) }} aria-label="Bericht verwijderen" title="Verwijderen">
                            <i className="fa-solid fa-trash" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <div className="chat-stamp">
                        {!m.mine && selected.source === 'support' ? `${teamName} · ` : ''}
                        {formatClock(m.created_at)}
                        {m.edited && !m.deleted ? ' · bewerkt' : ''}
                        {m.mine && isLast && selected.source === 'support' && m.read ? ' · Gelezen' : ''}
                      </div>
                    </div>
                  </div>
                </Fragment>
              )
            })
          )}
        </div>

        {canPost || (!selected && supportOn) ? (
          <form className="chat-foot" onSubmit={handleSend}>
            {file && (
              <div className="chat-filechip">
                <i className={`fa-solid ${file.type.startsWith('image/') ? 'fa-image' : 'fa-file-pdf'}`} aria-hidden="true" />
                <span className="chat-filechip__name">{file.name}</span>
                <button type="button" onClick={() => setFile(null)} aria-label="Bijlage verwijderen">
                  <i className="fa-solid fa-xmark" aria-hidden="true" />
                </button>
              </div>
            )}
            {mentionOptions.length > 0 && (
              <div className="chat-mentions" role="listbox" aria-label="Lid vermelden">
                {mentionOptions.map((p) => (
                  <button type="button" key={p.id} role="option" onClick={() => pickMention(p)}>
                    <Avatar size={24} url={p.avatar_url} name={p.full_name} /> {p.full_name}
                  </button>
                ))}
              </div>
            )}
            {showEmoji && (
              <div className="chat-emoji">
                {EMOJI.map((e) => (
                  <button type="button" key={e} onClick={() => { setDraft((d) => d + e); setShowEmoji(false) }}>{e}</button>
                ))}
              </div>
            )}
            <div className="chat-inputrow">
              <button type="button" className="chat-icon" onClick={() => setShowEmoji((s) => !s)} aria-label="Emoji">
                <i className="fa-regular fa-face-smile" aria-hidden="true" />
              </button>
              <button type="button" className="chat-icon" onClick={() => fileRef.current?.click()} aria-label="Bijlage toevoegen">
                <i className="fa-solid fa-paperclip" aria-hidden="true" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
                onChange={pickFile}
                hidden
              />
              <textarea
                ref={inputRef}
                className="chat-input"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === 'Tab') && mentionOptions.length > 0) { e.preventDefault(); pickMention(mentionOptions[0]); return }
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(e) }
                }}
                placeholder={composerPlaceholder}
                aria-label="Bericht"
                rows={1}
              />
              <button type="submit" className="chat-send" disabled={support.sending || chat.sending || (!draft.trim() && !file)} aria-label="Versturen">
                <i className="fa-solid fa-paper-plane" aria-hidden="true" />
              </button>
            </div>
          </form>
        ) : (
          <div className="chat-foot chat-foot--closed">
            {selected?.archived ? 'Deze groep is gearchiveerd. Je kunt de berichten nog lezen.' : 'Ledenchat is niet beschikbaar voor jouw rol.'}
          </div>
        )}
      </section>

      {/* ── Modals ─────────────────────────────────────────────────────────── */}
      {modal === 'direct' && (
        <NewDirectModal
          excludeIds={[me]}
          onPick={handleStartDirect}
          onClose={() => setModal(null)}
          onNewGroup={canCreateGroup ? () => setModal('group') : undefined}
        />
      )}
      {modal === 'group' && (
        <NewGroupModal
          onCreate={handleCreateGroup}
          onClose={() => setModal(null)}
        />
      )}
      {modal === 'info' && selected && isGroup && (
        <GroupInfoModal
          thread={selected}
          me={me}
          canManage={selected.myRole === 'owner' || canModerate}
          onAddMembers={(ids) => chat.addMembers(selected.id, ids).then((n) => toast.success(n === 1 ? '1 lid toegevoegd.' : `${n} leden toegevoegd.`)).catch((e) => toast.error(e.message))}
          onRemoveMember={(id) => chat.removeMember(selected.id, id).catch((e) => toast.error(e.message))}
          onUpdate={(patch) => chat.updateGroup(selected.id, patch).then(() => toast.success('Groep bijgewerkt.')).catch((e) => toast.error(e.message))}
          onToggleMute={() => chat.setMuted(selected.id, !selected.muted).catch((e) => toast.error(e.message))}
          onLeave={() => askLeave(selected)}
          onArchive={() => askArchive(selected)}
          onClose={() => setModal(null)}
        />
      )}
      {confirm && (
        <ConfirmModal
          message={confirm.message}
          confirmLabel={confirm.label}
          onConfirm={async () => { const fn = confirm.onConfirm; setConfirm(null); await fn() }}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  )
}
