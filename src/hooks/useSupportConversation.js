import { useState, useEffect, useCallback, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { logger, friendlyError } from '../lib/logger'
import { useAuth } from '../contexts/AuthContext'
import { useProject } from '../contexts/ProjectContext'

/**
 * Support-chat vanuit de lid-kant. Eén open gesprek per gebruiker; bij het eerste
 * bericht wordt het gesprek aangemaakt met de huidige project/org als context, zodat
 * de juiste moderator/admin het in de agent-inbox ziet (zie SUPPORT_CHAT_SPEC.md).
 */
export function useSupportConversation() {
  const { user } = useAuth()
  const { project } = useProject()
  const [conversation, setConversation] = useState(null)
  const [messages, setMessages] = useState([])
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  // Kanaal voor een nieuw gesprek: 'org' (vraag aan je groep of begeleider) of
  // 'platform' (probleem met de app, naar Buuur-support). Zie migratie 143.
  const [newChannel, setNewChannel] = useState('org')
  // Deze hook draait meerdere keren tegelijk (widget, sidebar, mobiele balk).
  // Elk exemplaar heeft een eigen realtime-kanaal nodig, anders krijgt er maar
  // één de wijzigingen binnen.
  const instanceRef = useRef(Math.random().toString(36).slice(2, 8))

  const userId = user?.id

  const projectId = project?.id

  const fetchConversation = useCallback(async () => {
    if (!userId || !projectId) return
    setLoading(true)

    // Per project, niet per gebruiker. Zonder het project-filter pakte dit het
    // meest recente open gesprek van de gebruiker uit wélk project dan ook, dus
    // een bericht vanaf negen-kavels belandde in het vlinderhaven-gesprek — en
    // dook in het CMS op onder het verkeerde project.
    const { data: convs, error } = await supabase
      .from('support_conversations')
      .select('*')
      .eq('user_id', userId)
      .eq('project_id', projectId)
      .eq('status', 'open')
      .order('last_message_at', { ascending: false })
      .limit(1)

    if (error) {
      logger.error('support: gesprek laden mislukt', error)
      setLoading(false)
      return
    }

    const conv = convs?.[0] || null
    setConversation(conv)

    if (conv) {
      const { data: msgs } = await supabase
        .from('support_messages')
        .select('*')
        .eq('conversation_id', conv.id)
        .order('created_at', { ascending: true })
      setMessages(msgs || [])
    } else {
      setMessages([])
    }
    setLoading(false)
  }, [userId, projectId])

  useEffect(() => { fetchConversation() }, [fetchConversation])

  // Realtime: nieuwe berichten in het actieve gesprek (agent-antwoorden), en
  // wijzigingen daarop. Dat laatste is nodig voor 'gelezen': het bericht wordt
  // in het ene exemplaar van deze hook gelezen (widget of Chat-pagina), de
  // teller in de sidebar en de mobiele balk moet dan ook naar nul.
  useEffect(() => {
    const convId = conversation?.id
    if (!convId) return

    const channel = supabase
      .channel(`support:${convId}:${instanceRef.current}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'support_messages',
        filter: `conversation_id=eq.${convId}`,
      }, (payload) => {
        setMessages(prev =>
          prev.some(m => m.id === payload.new.id) ? prev : [...prev, payload.new]
        )
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'support_messages',
        filter: `conversation_id=eq.${convId}`,
      }, (payload) => {
        setMessages(prev => prev.map(m => (m.id === payload.new.id ? { ...m, ...payload.new } : m)))
      })
      // Doorgestuurd naar Buuur-support of gesloten: het gesprek zelf bijwerken.
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'support_conversations',
        filter: `id=eq.${convId}`,
      }, (payload) => {
        setConversation(prev => (prev && prev.id === payload.new.id ? { ...prev, ...payload.new } : prev))
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [conversation?.id])

  async function sendMessage(body, file = null) {
    const text = (body || '').trim()
    if ((!text && !file) || !userId || sending) return
    setSending(true)
    try {
      let conv = conversation
      if (!conv) {
        const { data, error } = await supabase
          .from('support_conversations')
          .insert({
            user_id: userId,
            project_id: project?.id ?? null,
            org_id: project?.organization_id ?? null,
            channel: newChannel,
          })
          .select()
          .single()
        if (error) throw error
        conv = data
        setConversation(conv)
      }

      // Optionele bijlage (afbeelding/PDF) uploaden naar de private bucket.
      let attachment = {}
      if (file) {
        const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, '_')
        const path = `${conv.id}/${Date.now()}_${safe}`
        const { error: upErr } = await supabase.storage
          .from('support-attachments')
          .upload(path, file, { contentType: file.type })
        if (upErr) throw upErr
        attachment = { attachment_path: path, attachment_name: file.name, attachment_type: file.type }
      }

      // sender_role wordt server-side door een trigger gezet.
      const { data: msg, error: msgErr } = await supabase
        .from('support_messages')
        .insert({ conversation_id: conv.id, sender_id: userId, body: text, ...attachment })
        .select()
        .single()
      if (msgErr) throw msgErr

      setMessages(prev => prev.some(m => m.id === msg.id) ? prev : [...prev, msg])
    } catch (err) {
      logger.error('support: versturen mislukt', err)
      throw new Error(friendlyError(err))
    } finally {
      setSending(false)
    }
  }

  // Markeer agent-berichten als gelezen (onderdrukt de e-mail-nudge + bubbel-badge).
  const markRead = useCallback(async () => {
    const convId = conversation?.id
    if (!convId) return
    const hasUnread = messages.some(m => m.sender_role === 'agent' && !m.read_at)
    if (!hasUnread) return

    const now = new Date().toISOString()
    setMessages(prev => prev.map(m =>
      m.sender_role === 'agent' && !m.read_at ? { ...m, read_at: now } : m
    ))
    await supabase
      .from('support_messages')
      .update({ read_at: now })
      .eq('conversation_id', convId)
      .eq('sender_role', 'agent')
      .is('read_at', null)
  }, [conversation?.id, messages])

  const unreadCount = messages.filter(m => m.sender_role === 'agent' && !m.read_at).length

  // Het kanaal van het lopende gesprek, of de keuze voor een nieuw gesprek.
  const channel = conversation?.channel ?? newChannel

  return { conversation, messages, loading, sending, sendMessage, markRead, unreadCount, channel, setChannel: setNewChannel }
}
