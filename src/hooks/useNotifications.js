import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../lib/supabase'
import { logger } from '../lib/logger'
import { showNotification as showBrowserNotification } from '../lib/browserNotifications'
import { useAuth } from '../contexts/AuthContext'

// Meldingen horen bij één project: wie lid is van meerdere projecten ziet in
// elk project alleen de meldingen van dát project (ook de teller en 'Alles gelezen').
export function useNotifications(projectId) {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState([])
  const [loading, setLoading] = useState(true)

  const userId = user?.id

  const fetchNotifications = useCallback(async () => {
    if (!userId || !projectId) {
      setNotifications([])
      return
    }
    setLoading(true)

    const { data, error } = await supabase
      .from('notifications')
      .select('*, actor:profiles!actor_id(id, full_name, avatar_url)')
      .eq('recipient_id', userId)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .limit(50)

    if (!error) setNotifications(data || [])
    setLoading(false)
  }, [userId, projectId])

  useEffect(() => { fetchNotifications() }, [fetchNotifications])

  // Realtime subscription
  useEffect(() => {
    if (!userId || !projectId) return

    const channel = supabase
      .channel(`notifications:${userId}:${projectId}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`,
      }, (payload) => {
        // Realtime kan maar op één kolom filteren; het project checken we hier.
        if (payload.new.project_id !== projectId) return
        // Fetch the full record with actor join
        supabase
          .from('notifications')
          .select('*, actor:profiles!actor_id(id, full_name, avatar_url)')
          .eq('id', payload.new.id)
          .single()
          .then(({ data }) => {
            if (data) {
              setNotifications(prev => [data, ...prev])
              // Toon browser notification (helper checkt zelf permission + tab-visibility)
              showBrowserNotification({
                title: data.title || 'Nieuwe melding',
                body: data.body || '',
                tag: data.id,
                onClick: () => { window.location.href = '/' },
              })
            }
          })
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`,
      }, (payload) => {
        if (payload.new.project_id !== projectId) return
        setNotifications(prev =>
          prev.map(n => n.id === payload.new.id ? { ...n, ...payload.new } : n)
        )
      })
      // DELETE-events: notif kan server-side verwijderd worden (bv. mollie-webhook
      // ruimt de 'payment_request_sent'-melding op zodra betaling binnen is).
      .on('postgres_changes', {
        event: 'DELETE',
        schema: 'public',
        table: 'notifications',
        filter: `recipient_id=eq.${userId}`,
      }, (payload) => {
        setNotifications(prev => prev.filter(n => n.id !== payload.old.id))
      })
      .subscribe()

    return () => supabase.removeChannel(channel)
  }, [userId, projectId])

  const unreadCount = useMemo(() =>
    notifications.filter(n => !n.is_read).length,
  [notifications])

  async function markAsRead(notificationId) {
    // Optimistic update
    setNotifications(prev =>
      prev.map(n => n.id === notificationId ? { ...n, is_read: true } : n)
    )
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
  }

  async function markAllAsRead() {
    if (!projectId) return
    // Optimistic update
    setNotifications(prev => prev.map(n => ({ ...n, is_read: true })))
    await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('recipient_id', userId)
      .eq('project_id', projectId)
      .eq('is_read', false)
  }

  return {
    notifications,
    unreadCount,
    loading,
    markAsRead,
    markAllAsRead,
    refetch: fetchNotifications,
  }
}
