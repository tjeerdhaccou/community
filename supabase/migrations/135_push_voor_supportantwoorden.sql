-- 135_push_voor_supportantwoorden.sql
-- Een antwoord van het team in de supportchat gaat ook als Web Push naar de
-- telefoon van het lid (edge function `support-push`). Supportberichten staan
-- niet in `notifications` (migratie 084) en liepen dus niet mee met
-- `notification-push`; het lid kreeg alleen na tien minuten een mail.
--
-- Alleen berichten van het team: `sender_role` is op dit moment al gezet door
-- de before-trigger support_messages_set_role (migratie 080).
--
-- Idempotent. De edge function moet gedeployed zijn met --no-verify-jwt.

create extension if not exists pg_net;

create or replace function support_messages_notify_push()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  -- Een push mag het versturen van het bericht nooit tegenhouden.
  begin
    perform net.http_post(
      url     := 'https://czgsqmbejsmcjusigwhp.supabase.co/functions/v1/support-push',
      headers := '{"Content-Type":"application/json"}'::jsonb,
      body    := jsonb_build_object('message_id', new.id)
    );
  exception when others then
    raise warning 'support_messages_notify_push: %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists support_messages_notify_push on support_messages;
create trigger support_messages_notify_push
  after insert on support_messages
  for each row
  when (new.sender_role = 'agent')
  execute function support_messages_notify_push();

revoke execute on function support_messages_notify_push() from public, anon, authenticated;
