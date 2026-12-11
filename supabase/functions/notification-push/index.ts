// notification-push
// Aangeroepen door de DB-trigger notifications_notify_push (migratie 134) met
// { notification_ids: [...] }: stuurt voor elke nieuwe melding in de bel ook een
// Web Push naar de telefoon van de ontvanger. Eén plek voor alle bronnen
// (dispatch-notification, decision-notify, betaalverzoeken, documenten), zodat
// een nieuwe soort melding vanzelf meedoet. Chat heeft zijn eigen functie
// (chat-push) en schrijft niet naar notifications.
//
// Gedeployed met --no-verify-jwt (pg_net stuurt geen JWT); daarom:
//   * alleen meldingen jonger dan 2 minuten worden verwerkt (replay-bescherming);
//   * per melding hooguit één push, gelogd in notification_log.
//
// Voorkeuren: push volgt de e-mail. Bij 'Alles' altijd, bij 'Vermeldingen'
// alleen wat persoonlijk aan je gericht is, bij 'Uit' of vakantiemodus niets.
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
const MAX_IDS = 500
const LOG_TYPE = 'notification_push'

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>
type PrefCol = 'pref_updates' | 'pref_prikbord' | 'pref_events' | 'pref_documents'

// Welke voorkeur uit het profiel hoort bij welke soort melding. Een soort die
// hier niet staat (betaalverzoek, rolwijziging) is altijd persoonlijk en gaat
// alleen niet door bij vakantiemodus.
const PREF_COLUMN: Record<string, PrefCol> = {
  new_update: 'pref_updates',
  new_update_comment: 'pref_updates',
  proposal_published: 'pref_updates',
  proposal_new_version: 'pref_updates',
  proposal_reminder: 'pref_updates',
  proposal_question: 'pref_updates',
  proposal_answered: 'pref_updates',
  proposal_objection: 'pref_updates',
  proposal_closed: 'pref_updates',
  new_post: 'pref_prikbord',
  new_comment: 'pref_prikbord',
  new_reply: 'pref_prikbord',
  comment: 'pref_prikbord',
  reply: 'pref_prikbord',
  new_event: 'pref_events',
  event_reminder: 'pref_events',
  new_document: 'pref_documents',
  document_request: 'pref_documents',
  signature_request: 'pref_documents',
  signature_countersigned: 'pref_documents',
}

// Persoonlijk aan de ontvanger gericht: ook bij voorkeur 'Vermeldingen'.
const DIRECT = new Set([
  'new_reply', 'reply', 'document_request', 'signature_request', 'signature_countersigned',
  'proposal_reminder', 'proposal_question', 'proposal_answered', 'proposal_objection',
])

// Alleen in de bel, nooit als push: te veel of niet de moeite van een melding
// op je telefoon.
const NO_PUSH = new Set(['like', 'document_request_submitted'])

function baseUrl(project: Row | null): string {
  if (project?.custom_domain) return `https://${project.custom_domain}`
  if (project?.slug) return `https://${MAIN_DOMAIN}/p/${project.slug}`
  return `https://${MAIN_DOMAIN}`
}

// Zelfde bestemmingen als NotificationBell.jsx.
function linkFor(n: Row, project: Row | null): string {
  const base = baseUrl(project)
  const id = n.related_id
  switch (n.related_type) {
    case 'proposal': return `${base}/besluiten/${id}`
    case 'post':
    case 'comment': return `${base}/community`
    case 'update': return `${base}/updates`
    case 'event': return `${base}/events`
    case 'document': return `${base}/documenten`
    case 'document_request': return `${base}/documenten?tab=mijn`
    case 'signature_request': return `${base}/mijn-documenten`
    case 'payment_request':
      if (n.type === 'payment_request_sent' && project?.custom_domain) return `https://${project.custom_domain}/verzoeken/${id}`
      if (n.type === 'payment_request_sent') return `https://${MAIN_DOMAIN}/verzoeken/${id}`
      return base
    default: return base
  }
}

function ok(body: Row) {
  return new Response(JSON.stringify({ ok: true, ...body }), { headers: { 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return new Response('missing config', { status: 500 })
  if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) return new Response('vapid not configured', { status: 500 })

  let ids: string[] = []
  try {
    const body = await req.json()
    if (Array.isArray(body?.notification_ids)) ids = body.notification_ids.filter((x: unknown) => typeof x === 'string')
  } catch { /* leeg */ }
  if (ids.length === 0) return new Response('notification_ids required', { status: 400 })
  ids = ids.slice(0, MAX_IDS)

  webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })

  const { data: rows, error } = await admin
    .from('notifications')
    .select('id, recipient_id, actor_id, project_id, type, title, body, related_type, related_id, created_at')
    .in('id', ids)
  if (error) {
    console.error('[notification-push] meldingen ophalen mislukt', error)
    return new Response('query failed', { status: 500 })
  }

  const now = Date.now()
  let fresh = (rows ?? []).filter((n: Row) =>
    !NO_PUSH.has(n.type) && now - new Date(n.created_at).getTime() <= MAX_AGE_MS)
  if (fresh.length === 0) return ok({ sent: 0, skipped: 'none fresh' })

  // Al gepusht? (replay)
  const { data: logged } = await admin.from('notification_log').select('reference_id')
    .eq('notification_type', LOG_TYPE).eq('channel', 'push').in('reference_id', fresh.map((n: Row) => n.id))
  const done = new Set((logged ?? []).map((l: Row) => l.reference_id as string))
  fresh = fresh.filter((n: Row) => !done.has(n.id))
  if (fresh.length === 0) return ok({ sent: 0, skipped: 'already' })

  const recipientIds = [...new Set(fresh.map((n: Row) => n.recipient_id as string))]
  const projectIds = [...new Set(fresh.map((n: Row) => n.project_id).filter(Boolean) as string[])]

  const [{ data: subs }, { data: prefs }, { data: projects }] = await Promise.all([
    admin.from('push_subscriptions').select('id, profile_id, endpoint, p256dh, auth').in('profile_id', recipientIds),
    admin.from('notification_preferences')
      .select('profile_id, pref_updates, pref_prikbord, pref_events, pref_documents, mute_until')
      .in('profile_id', recipientIds),
    projectIds.length > 0
      ? admin.from('projects').select('id, name, slug, custom_domain').in('id', projectIds)
      : Promise.resolve({ data: [] as Row[] }),
  ])
  if (!subs || subs.length === 0) return ok({ sent: 0, skipped: 'no subs' })

  const subsByUser = new Map<string, Row[]>()
  for (const s of subs) subsByUser.set(s.profile_id, [...(subsByUser.get(s.profile_id) ?? []), s])
  const prefsByUser = new Map<string, Row>()
  for (const p of prefs ?? []) prefsByUser.set(p.profile_id, p)
  const projectById = new Map<string, Row>()
  for (const p of projects ?? []) projectById.set(p.id, p)

  function wantsPush(n: Row): boolean {
    const pref = prefsByUser.get(n.recipient_id)
    if (pref?.mute_until && new Date(pref.mute_until).getTime() > now) return false
    const col = PREF_COLUMN[n.type]
    if (!col) return true
    const value = pref?.[col] ?? 'all'
    return value === 'all' || (value === 'mentions' && DIRECT.has(n.type))
  }

  let sent = 0
  const stale = new Set<string>()
  const logRows: Row[] = []

  await Promise.all(fresh.map(async (n: Row) => {
    const userSubs = subsByUser.get(n.recipient_id)
    if (!userSubs || !wantsPush(n)) return
    const project = n.project_id ? projectById.get(n.project_id) ?? null : null
    const payload = JSON.stringify({
      title: n.title || project?.name || 'Nieuwe melding',
      body: n.body || project?.name || '',
      url: linkFor(n, project),
      tag: `melding-${n.id}`,
    })
    let delivered = false
    await Promise.all(userSubs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 24 * 60 * 60, urgency: 'normal' },
        )
        delivered = true
        sent++
      } catch (err) {
        const code = (err as { statusCode?: number })?.statusCode
        if (code === 404 || code === 410) stale.add(s.id)
        else console.error('[notification-push] send failed', code, (err as Error)?.message)
      }
    }))
    if (delivered) {
      logRows.push({
        user_id: n.recipient_id, project_id: n.project_id, notification_type: LOG_TYPE,
        reference_id: n.id, channel: 'push', status: 'sent',
      })
    }
  }))

  if (stale.size > 0) await admin.from('push_subscriptions').delete().in('id', [...stale])
  if (logRows.length > 0) await admin.from('notification_log').insert(logRows)

  return ok({ sent, stale: stale.size })
})
