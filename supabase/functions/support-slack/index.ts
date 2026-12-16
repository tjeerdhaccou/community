// support-slack
// Cron-invoked (elke 2 min, migratie 143) met een eenmalig kaartje. Verwerkt de
// wachtrij support_slack_queue en post per gesprek hooguit één bericht in het
// Slack-kanaal van Buuur-support via een incoming webhook.
//
// Wat erin staat: project of organisatie, of het een nieuw gesprek, een
// doorgestuurd gesprek of een nieuw bericht is, en een link naar het gesprek in
// buuur-admin. Bewust NIET: de tekst van het bericht of de naam van het lid.
// Slack valt buiten onze verwerkersafspraken voor ledengegevens.
//
// Debounce:
//   * alle wachtende momenten van één gesprek worden één post (new gaat voor
//     forwarded, forwarded voor reply);
//   * een reply wacht tot er COOLDOWN_MIN minuten geen post over dat gesprek is
//     geweest, en vervalt als het team de berichten van het lid al gelezen heeft;
//   * momenten ouder dan MAX_AGE_HOURS vervallen zonder post (geen stortvloed na
//     een storing of als de functie pas later wordt uitgerold).
//
// Zonder secret SLACK_SUPPORT_WEBHOOK_URL: niets posten, alleen loggen. De
// wachtrij wordt dan wel afgehandeld, zodat er later geen oude stapel uitgaat.
//
// Gedeployed met --no-verify-jwt (pg_cron stuurt geen JWT); daarom het kaartje.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || ''
const SERVICE_ROLE_KEY =
  (Deno.env.get('SUPABASE_SECRET_KEYS') || '').match(/sb_secret_[A-Za-z0-9_-]+/)?.[0] ||
  Deno.env.get('SB_SECRET_KEY') ||
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const WEBHOOK_URL = Deno.env.get('SLACK_SUPPORT_WEBHOOK_URL') || ''
const MAIN_DOMAIN = Deno.env.get('MAIN_DOMAIN') || 'buuur.nl'
const ADMIN_URL = Deno.env.get('ADMIN_URL') || `https://admin.${MAIN_DOMAIN}`
const COOLDOWN_MIN = Number(Deno.env.get('SUPPORT_SLACK_COOLDOWN_MIN') || '10')
const MAX_AGE_HOURS = 24

type Kind = 'new' | 'forwarded' | 'reply'
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>

const RANK: Record<Kind, number> = { new: 3, forwarded: 2, reply: 1 }

// Zie support-notify-email: zonder geldig kaartje van hooguit vijf minuten oud
// doen we niets.
// deno-lint-ignore no-explicit-any
async function kaartjeGeldig(sb: any, req: Request, doel: string): Promise<boolean> {
  let ticket: unknown = null
  try { ticket = (await req.json())?.ticket } catch { /* geen body */ }
  if (typeof ticket !== 'string' || !/^[0-9a-f-]{36}$/i.test(ticket)) return false
  const { data, error } = await sb.from('cron_tickets').delete()
    .eq('id', ticket).eq('doel', doel)
    .gt('created_at', new Date(Date.now() - 5 * 60_000).toISOString())
    .select('id')
  return !error && (data?.length ?? 0) === 1
}

function headline(kind: Kind): string {
  if (kind === 'new') return 'Nieuwe vraag over de app'
  if (kind === 'forwarded') return 'Gesprek doorgestuurd naar Buuur-support'
  return 'Nieuw bericht in een supportgesprek'
}

// Slack mrkdwn: alleen <, > en & ontsnappen.
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function slackPayload(kind: Kind, conv: Row): Row {
  const where = [conv.project?.name, conv.org?.name].filter(Boolean).map((s: string) => esc(s)).join(' · ') || 'Zonder project'
  const link = `${ADMIN_URL}/platform/support?c=${conv.id}`
  const title = headline(kind)
  return {
    text: `${title}: ${where}`,
    blocks: [
      { type: 'section', text: { type: 'mrkdwn', text: `*${title}*\n${where}` } },
      {
        type: 'actions',
        elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open in buuur-admin' }, url: link }],
      },
    ],
  }
}

Deno.serve(async (req) => {
  if (!SUPABASE_URL || !SERVICE_ROLE_KEY) return new Response('missing config', { status: 500 })
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  if (!(await kaartjeGeldig(admin, req, 'support-slack'))) return new Response('forbidden', { status: 403 })

  const { data: pending, error } = await admin
    .from('support_slack_queue')
    .select('id, conversation_id, kind, created_at')
    .is('processed_at', null)
    .order('created_at', { ascending: true })
    .limit(500)
  if (error) {
    console.error('[support-slack] wachtrij ophalen mislukt', error)
    return new Response('query failed', { status: 500 })
  }
  if (!pending || pending.length === 0) return Response.json({ ok: true, posted: 0 })

  if (!WEBHOOK_URL) console.warn('[support-slack] SLACK_SUPPORT_WEBHOOK_URL ontbreekt; wachtrij afgehandeld zonder post')

  const byConv = new Map<string, Row[]>()
  for (const r of pending) {
    if (!byConv.has(r.conversation_id)) byConv.set(r.conversation_id, [])
    byConv.get(r.conversation_id)!.push(r)
  }

  const cutoff = Date.now() - MAX_AGE_HOURS * 3600_000
  let posted = 0, dropped = 0, waiting = 0

  for (const [convId, rows] of byConv) {
    const ids = rows.map((r) => r.id)
    const done = async (didPost: boolean) => {
      await admin.from('support_slack_queue')
        .update({ processed_at: new Date().toISOString(), posted: didPost })
        .in('id', ids)
    }

    const fresh = rows.filter((r) => new Date(r.created_at).getTime() >= cutoff)
    if (fresh.length === 0) { await done(false); dropped++; continue }

    const kind = fresh.map((r) => r.kind as Kind).sort((a, b) => RANK[b] - RANK[a])[0]

    const { data: conv } = await admin
      .from('support_conversations')
      .select('id, channel, project:projects(name), org:organizations(name)')
      .eq('id', convId).maybeSingle()
    // Teruggezet naar de org of verwijderd: niets meer te melden.
    if (!conv || conv.channel !== 'platform') { await done(false); dropped++; continue }

    if (kind === 'reply') {
      // Al gelezen door het team? Dan hoeft niemand gepord te worden.
      const { count: unread } = await admin.from('support_messages')
        .select('id', { count: 'exact', head: true })
        .eq('conversation_id', convId).eq('sender_role', 'user').is('read_at', null)
      if (!unread) { await done(false); dropped++; continue }

      // Kort geleden al gepost over dit gesprek? Dan wachten en later bundelen.
      const since = new Date(Date.now() - COOLDOWN_MIN * 60_000).toISOString()
      const { count: recent } = await admin.from('support_slack_queue')
        .select('id', { count: 'exact', head: true })
        .eq('conversation_id', convId).eq('posted', true).gt('processed_at', since)
      if (recent) { waiting++; continue }
    }

    if (!WEBHOOK_URL) { await done(false); dropped++; continue }

    try {
      const res = await fetch(WEBHOOK_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(slackPayload(kind, conv as Row)),
      })
      if (!res.ok) {
        // Laten staan: de volgende ronde probeert het opnieuw (tot MAX_AGE_HOURS).
        console.error('[support-slack] Slack weigerde', res.status, await res.text().catch(() => ''))
        continue
      }
      await done(true)
      posted++
    } catch (err) {
      console.error('[support-slack] versturen mislukt', (err as Error)?.message)
    }
  }

  return Response.json({ ok: true, posted, dropped, waiting })
})
