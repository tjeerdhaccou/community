// support-push
// Aangeroepen door de DB-trigger support_messages_notify_push (migratie 135) met
// { message_id }. Stuurt een Web Push naar het lid als het team antwoordt in de
// supportchat. Tot nu toe kreeg het lid alleen een mail (support-notify-email,
// na tien minuten) en een teller in de app.
//
// Alleen team → lid. Berichten van het lid zelf gaan naar de support-inbox in de
// beheeromgeving en de digest-mail; beheerders hebben daar geen push voor.
//
// Gedeployed met --no-verify-jwt (pg_net stuurt geen JWT); daarom:
//   * alleen berichten jonger dan 2 minuten worden verwerkt (replay-bescherming);
//   * per bericht hooguit één push, gelogd in notification_log.
//
// Geen push bij vakantiemodus, en niet voor light-groepen: die hebben geen
// supportchat in de app, dus het lid zou het bericht nergens kunnen openen.
// Verlopen abonnementen (404/410) worden opgeruimd.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SERVICE_ROLE_KEY =
  (Deno.env.get('SUPABASE_SECRET_KEYS') || '').match(/sb_secret_[A-Za-z0-9_-]+/)?.[0] ||
  Deno.env.get('SB_SECRET_KEY') ||
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const MAIN_DOMAIN = Deno.env.get('MAIN_DOMAIN') || 'buuur.nl'
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY') || ''
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY') || ''
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || `mailto:noreply@${MAIN_DOMAIN}`
const MAX_AGE_MS = 2 * 60_000
const LOG_TYPE = 'support_push'

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>

// Zelfde link als de mail: ?support opent het chatvenster.
function supportLink(project: Row | null, convId: string): string {
  if (project?.custom_domain) return `https://${project.custom_domain}/?support=${convId}`
  if (project?.slug) return `https://${MAIN_DOMAIN}/p/${project.slug}?support=${convId}`
  return `https://${MAIN_DOMAIN}/?support=${convId}`
}

function ok(body: Row) {
  return new Response(JSON.stringify({ ok: true, ...body }), { headers: { 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return new Response('missing config', { status: 500 })
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return new Response('vapid not configured', { status: 500 })

  let messageId: string | null = null
  try {
    const body = await req.json()
    messageId = typeof body?.message_id === 'string' ? body.message_id : null
  } catch { /* leeg */ }
  if (!messageId) return new Response('message_id required', { status: 400 })

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data: msg, error } = await admin
    .from('support_messages')
    .select(`
      id, body, sender_role, read_at, attachment_path, created_at,
      conversation:support_conversations!inner(
        id, user_id, project_id,
        project:projects(name, slug, custom_domain, features, organization:organizations(kind))
      )
    `)
    .eq('id', messageId).maybeSingle()
  if (error) {
    console.error('[support-push] bericht ophalen mislukt', error)
    return new Response('query failed', { status: 500 })
  }
  if (!msg || msg.sender_role !== 'agent' || msg.read_at) return ok({ sent: 0, skipped: 'no message' })
  if (Date.now() - new Date(msg.created_at).getTime() > MAX_AGE_MS) return ok({ sent: 0, skipped: 'too old' })

  const conv = msg.conversation as Row
  const project = (conv?.project ?? null) as Row | null
  const recipient = conv?.user_id as string | undefined
  if (!recipient) return ok({ sent: 0, skipped: 'no recipient' })
  if (project?.organization?.kind === 'personal' || project?.features?.support === false) {
    return ok({ sent: 0, skipped: 'support off' })
  }

  // Al gepusht voor dit bericht? (replay)
  const { data: logged } = await admin.from('notification_log').select('id')
    .eq('notification_type', LOG_TYPE).eq('channel', 'push').eq('reference_id', msg.id).limit(1)
  if (logged && logged.length > 0) return ok({ sent: 0, skipped: 'already' })

  const [{ data: subs }, { data: pref }] = await Promise.all([
    admin.from('push_subscriptions').select('id, endpoint, p256dh, auth').eq('profile_id', recipient),
    admin.from('notification_preferences').select('mute_until').eq('profile_id', recipient).maybeSingle(),
  ])
  if (pref?.mute_until && new Date(pref.mute_until).getTime() > Date.now()) return ok({ sent: 0, skipped: 'muted' })
  if (!subs || subs.length === 0) return ok({ sent: 0, skipped: 'no subs' })

  const text = msg.body?.trim() ? msg.body.trim() : '📎 Bijlage'
  const payload = JSON.stringify({
    title: project?.name ? `Team ${project.name}` : 'Support',
    body: text.length > 180 ? text.slice(0, 180) + '…' : text,
    url: supportLink(project, conv.id),
    tag: `support-${conv.id}`,
  })

  let sent = 0
  const stale: string[] = []
  await Promise.all(subs.map(async (s: Row) => {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
        { TTL: 60 * 60, urgency: 'high' },
      )
      sent++
    } catch (err) {
      const code = (err as { statusCode?: number })?.statusCode
      if (code === 404 || code === 410) stale.push(s.id)
      else console.error('[support-push] send failed', code, (err as Error)?.message)
    }
  }))

  if (stale.length > 0) await admin.from('push_subscriptions').delete().in('id', stale)
  if (sent > 0) {
    await admin.from('notification_log').insert({
      user_id: recipient, project_id: conv.project_id, notification_type: LOG_TYPE,
      reference_id: msg.id, channel: 'push', status: 'sent',
    })
  }

  return ok({ sent, stale: stale.length })
})
