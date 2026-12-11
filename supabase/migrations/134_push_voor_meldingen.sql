-- 134_push_voor_meldingen.sql
-- Elke nieuwe melding in de bel gaat ook als Web Push naar de telefoon van de
-- ontvanger (edge function `notification-push`). Tot nu toe kreeg je alleen bij
-- chatberichten een push (migratie 101, `chat-push`).
--
-- Eén trigger per statement in plaats van per rij: dispatch-notification zet
-- voor een nieuwsbericht in één keer een rij per lid neer, en dat moet één
-- aanroep worden, niet honderd. De functie zelf beslist wie een push krijgt
-- (voorkeuren, vakantiemodus, abonnement) en stuurt per melding hooguit één.
--
-- Idempotent. De edge function moet gedeployed zijn met --no-verify-jwt.

create extension if not exists pg_net;

create or replace function notifications_notify_push()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_ids jsonb;
begin
  select jsonb_agg(id) into v_ids from new_rows;
  if v_ids is null then
    return null;
  end if;
  -- Een push mag het aanmaken van de melding nooit tegenhouden.
  begin
    perform net.http_post(
      url     := 'https://czgsqmbejsmcjusigwhp.supabase.co/functions/v1/notification-push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body    := jsonb_build_object('notification_ids', v_ids)
    );
  exception when others then
    raise warning 'notifications_notify_push: %', sqlerrm;
  end;
  return null;
end;
$$;

drop trigger if exists notifications_notify_push on notifications;
create trigger notifications_notify_push
  after insert on notifications
  referencing new table as new_rows
  for each statement execute function notifications_notify_push();

revoke execute on function notifications_notify_push() from public, anon, authenticated;
