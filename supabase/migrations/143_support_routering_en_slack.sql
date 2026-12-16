-- ============================================================================
-- 143_support_routering_en_slack.sql
-- Supportvragen krijgen een kanaal: 'org' (de groep of begeleider, zoals tot nu
-- toe) of 'platform' (Buuur-support, voor problemen met de app). Zie
-- SUPPORT_CHAT_SPEC.md §11.
--
--   * Het lid kiest bij een nieuw gesprek in het widget. Standaard 'org'.
--   * Een beheerder of moderator stuurt een gesprek door met de RPC
--     support_forward_to_platform. Dat zet het kanaal op 'platform' en zet een
--     gebeurtenis in de thread (kind 'forwarded', met een optionele notitie die
--     alleen beheerders zien, niet het lid).
--   * De org houdt toegang tot het gesprek: can_handle_support verandert niet.
--     Platformbeheerders zagen al alles en beantwoorden 'platform'-gesprekken in
--     buuur-admin onder Platform > Buuur-support.
--   * Slack: elk 'platform'-moment (nieuw gesprek, doorgestuurd, nieuw bericht
--     van het lid) komt in de wachtrij support_slack_queue. De edge function
--     support-slack (cron elke 2 minuten, met kaartje) bundelt die per gesprek
--     tot hooguit één Slack-bericht, zonder inhoud en zonder naam van het lid.
--   * De e-maildigest van de org slaat 'platform'-gesprekken over (aanpassing in
--     support-notify-email): Buuur pakt ze op, de org hoeft niet te antwoorden.
--
-- Idempotent. Raakt bestaande gesprekken niet: die blijven 'org'.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Kolommen
-- ----------------------------------------------------------------------------

alter table public.support_conversations
  add column if not exists channel      text not null default 'org',
  add column if not exists forwarded_at timestamptz,
  add column if not exists forwarded_by uuid references public.profiles(id) on delete set null;

alter table public.support_conversations
  drop constraint if exists support_conversations_channel_check;
alter table public.support_conversations
  add constraint support_conversations_channel_check check (channel in ('org', 'platform'));

comment on column public.support_conversations.channel is
  'Wie de vraag oppakt: org (groep of begeleider) of platform (Buuur-support). Lid kiest bij een nieuw gesprek; de org kan doorsturen met support_forward_to_platform.';

create index if not exists support_conversations_channel_idx
  on public.support_conversations (channel, last_message_at desc);

-- Een gebeurtenis in de thread is geen gewoon bericht. 'forwarded' = doorgestuurd
-- naar Buuur-support; body is de optionele notitie van de beheerder.
alter table public.support_messages
  add column if not exists kind text not null default 'message';

alter table public.support_messages
  drop constraint if exists support_messages_kind_check;
alter table public.support_messages
  add constraint support_messages_kind_check check (kind in ('message', 'forwarded'));

-- Gebeurtenissen krijgen sender_role 'system': zo tellen ze nergens mee als
-- ongelezen, gaan ze niet als push of mail naar het lid (die kijken naar
-- 'agent') en staan ze niet in de digest (die kijkt naar 'user').
alter table public.support_messages
  drop constraint if exists support_messages_sender_role_check;
alter table public.support_messages
  add constraint support_messages_sender_role_check check (sender_role in ('user', 'agent', 'system'));

create or replace function public.support_set_sender_role()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_owner uuid;
begin
  if coalesce(new.kind, 'message') <> 'message' then
    new.sender_role := 'system';
    return new;
  end if;
  select user_id into v_owner from public.support_conversations where id = new.conversation_id;
  new.sender_role := case when new.sender_id = v_owner then 'user' else 'agent' end;
  return new;
end;
$$;

revoke execute on function public.support_set_sender_role() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2. RLS op berichten: het lid ziet alleen gewone berichten. Gebeurtenissen
--    (met de notitie van de org aan Buuur) zien alleen beheerders. Gebeurtenissen
--    maken gaat alleen via de RPC hieronder, niet met een gewone insert.
-- ----------------------------------------------------------------------------

drop policy if exists "support_msg_select" on public.support_messages;
create policy "support_msg_select" on public.support_messages for select
  using (exists (
    select 1 from public.support_conversations c
    where c.id = support_messages.conversation_id
    and (
      (c.user_id = auth.uid() and support_messages.kind = 'message')
      or public.can_handle_support(c.project_id, c.org_id)
    )
  ));

drop policy if exists "support_msg_insert" on public.support_messages;
create policy "support_msg_insert" on public.support_messages for insert
  with check (
    sender_id = auth.uid()
    and kind = 'message'
    and exists (
      select 1 from public.support_conversations c
      where c.id = support_messages.conversation_id
      and (c.user_id = auth.uid() or public.can_handle_support(c.project_id, c.org_id))
    )
  );

drop policy if exists "support_msg_update" on public.support_messages;
create policy "support_msg_update" on public.support_messages for update
  using (exists (
    select 1 from public.support_conversations c
    where c.id = support_messages.conversation_id
    and (
      (c.user_id = auth.uid() and support_messages.kind = 'message')
      or public.can_handle_support(c.project_id, c.org_id)
    )
  ));

-- ----------------------------------------------------------------------------
-- 3. Bewaking van het kanaal
--    * Bij een nieuw gesprek kiest het lid zelf (org of platform); de
--      doorstuurvelden zijn dan altijd leeg.
--    * Daarna verandert het kanaal alleen via support_forward_to_platform, of
--      door een platformbeheerder (die kan een gesprek ook terugzetten naar de
--      org). Het lid zelf kan het niet meer omzetten.
--    * Aanroepen zonder ingelogde gebruiker (service-rol, SQL Editor) mogen alles.
-- ----------------------------------------------------------------------------

create or replace function public.support_guard_channel()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_via_rpc boolean := coalesce(current_setting('buuur.support_forward', true), '') = 'on';
begin
  if auth.uid() is null or v_via_rpc then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.forwarded_at := null;
    new.forwarded_by := null;
    return new;
  end if;

  if new.channel is distinct from old.channel and not public.is_platform_admin() then
    raise exception 'Het kanaal van een supportgesprek verandert alleen via Doorsturen naar Buuur-support';
  end if;
  if not public.is_platform_admin() then
    new.forwarded_at := old.forwarded_at;
    new.forwarded_by := old.forwarded_by;
  end if;
  return new;
end;
$$;

revoke execute on function public.support_guard_channel() from public, anon, authenticated;

drop trigger if exists support_conversations_guard_channel on public.support_conversations;
create trigger support_conversations_guard_channel
  before insert or update on public.support_conversations
  for each row execute function public.support_guard_channel();

-- ----------------------------------------------------------------------------
-- 4. Doorsturen naar Buuur-support
--    Mag wie het gesprek als beheerder mag afhandelen (can_handle_support).
--    Zet het kanaal op 'platform', heropent het gesprek en zet een gebeurtenis
--    in de thread met de optionele notitie. Al doorgestuurd: doet niets.
-- ----------------------------------------------------------------------------

create or replace function public.support_forward_to_platform(
  p_conversation_id uuid,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_conv public.support_conversations;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null then
    raise exception 'Niet ingelogd';
  end if;

  select * into v_conv from public.support_conversations where id = p_conversation_id;
  if v_conv.id is null or not public.can_handle_support(v_conv.project_id, v_conv.org_id) then
    raise exception 'Niet gemachtigd om dit gesprek door te sturen';
  end if;

  if v_conv.channel = 'platform' then
    return;
  end if;

  if v_note is not null and length(v_note) > 1000 then
    v_note := left(v_note, 1000);
  end if;

  perform set_config('buuur.support_forward', 'on', true);

  update public.support_conversations
     set channel = 'platform',
         forwarded_at = now(),
         forwarded_by = auth.uid(),
         status = 'open'
   where id = p_conversation_id;

  insert into public.support_messages (conversation_id, sender_id, body, kind)
  values (p_conversation_id, auth.uid(), coalesce(v_note, ''), 'forwarded');

  perform set_config('buuur.support_forward', '', true);
end;
$$;

revoke execute on function public.support_forward_to_platform(uuid, text) from public, anon;
grant  execute on function public.support_forward_to_platform(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 5. Wachtrij voor Slack
--    Alleen de service-rol (edge function support-slack) leest en schrijft.
--    kind: new (eerste bericht van het lid in een 'platform'-gesprek),
--          forwarded (door de org doorgestuurd), reply (later bericht van het lid).
--    De functie bundelt per gesprek en zet processed_at; posted zegt of er echt
--    een Slack-bericht uitging (voor de wachttijd tussen twee berichten).
-- ----------------------------------------------------------------------------

create table if not exists public.support_slack_queue (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.support_conversations(id) on delete cascade,
  kind            text not null check (kind in ('new', 'forwarded', 'reply')),
  created_at      timestamptz not null default now(),
  processed_at    timestamptz,
  posted          boolean not null default false
);

create index if not exists support_slack_queue_pending_idx
  on public.support_slack_queue (created_at) where processed_at is null;
create index if not exists support_slack_queue_conv_idx
  on public.support_slack_queue (conversation_id, processed_at desc);

alter table public.support_slack_queue enable row level security;
revoke all on public.support_slack_queue from public, anon, authenticated;

-- Nieuw bericht van het lid in een 'platform'-gesprek.
create or replace function public.support_slack_enqueue_message()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_conv public.support_conversations;
  v_earlier boolean;
begin
  if new.sender_role <> 'user' or new.kind <> 'message' then
    return new;
  end if;

  select * into v_conv from public.support_conversations where id = new.conversation_id;
  if v_conv.id is null or v_conv.channel <> 'platform' then
    return new;
  end if;
  if v_conv.project_id is not null and public.is_demo_project(v_conv.project_id) then
    return new;
  end if;

  select exists (
    select 1 from public.support_messages m
    where m.conversation_id = new.conversation_id
      and m.sender_role = 'user'
      and m.id <> new.id
  ) into v_earlier;

  insert into public.support_slack_queue (conversation_id, kind)
  values (new.conversation_id, case when v_earlier then 'reply' else 'new' end);
  return new;
end;
$$;

revoke execute on function public.support_slack_enqueue_message() from public, anon, authenticated;

drop trigger if exists support_messages_slack_enqueue on public.support_messages;
create trigger support_messages_slack_enqueue
  after insert on public.support_messages
  for each row execute function public.support_slack_enqueue_message();

-- Gesprek doorgestuurd (van 'org' naar 'platform').
create or replace function public.support_slack_enqueue_forward()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.channel = 'platform' and old.channel is distinct from 'platform'
     and not (new.project_id is not null and public.is_demo_project(new.project_id)) then
    insert into public.support_slack_queue (conversation_id, kind)
    values (new.id, 'forwarded');
  end if;
  return new;
end;
$$;

revoke execute on function public.support_slack_enqueue_forward() from public, anon, authenticated;

drop trigger if exists support_conversations_slack_enqueue on public.support_conversations;
create trigger support_conversations_slack_enqueue
  after update of channel on public.support_conversations
  for each row execute function public.support_slack_enqueue_forward();

-- ----------------------------------------------------------------------------
-- 6. Cron: elke 2 minuten de wachtrij laten verwerken (met kaartje, migratie 122).
--    De edge function support-slack moet gedeployed zijn met --no-verify-jwt en
--    het secret SLACK_SUPPORT_WEBHOOK_URL hebben; zonder secret doet hij niets.
-- ----------------------------------------------------------------------------

create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'support-slack',
  '*/2 * * * *',
  $$ select net.http_post(
       url := 'https://czgsqmbejsmcjusigwhp.supabase.co/functions/v1/support-slack',
       headers := '{"Content-Type":"application/json"}'::jsonb,
       body := jsonb_build_object('ticket', public.cron_ticket('support-slack'))
     ) $$
);
