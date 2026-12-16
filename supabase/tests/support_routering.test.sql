-- ============================================================================
-- Test supportroutering en Slack-wachtrij (migratie 143)
-- Lid (Lies), org-beheerder (Otto), platformbeheerder (Pim) en een buitenstaander
-- (Bas). Draait in een transactie met ROLLBACK: laat niets achter.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/support_routering.test.sql
-- of via de Supabase MCP (execute_sql). Laatste regel moet 'SUPPORT OK' zijn.
-- ============================================================================
begin;
create temp table t_ids (k text primary key, id uuid);
grant all on t_ids to authenticated;
do $$
declare
  v_org uuid; v_proj uuid;
  lid uuid := gen_random_uuid(); otto uuid := gen_random_uuid();
  pim uuid := gen_random_uuid(); bas uuid := gen_random_uuid();
begin
  insert into auth.users(id, email, aud, role, instance_id) values
    (lid,'s1@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
    (otto,'s2@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
    (pim,'s3@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000'),
    (bas,'s4@test.invalid','authenticated','authenticated','00000000-0000-0000-0000-000000000000');
  insert into profiles(id, full_name) values (lid,'Lies'),(otto,'Otto'),(pim,'Pim'),(bas,'Bas')
    on conflict (id) do update set full_name = excluded.full_name;
  update profiles set is_platform_admin = true where id = pim;
  insert into organizations(name, slug) values ('Testorg', 'testorg-'||left(gen_random_uuid()::text,8)) returning id into v_org;
  insert into projects(organization_id, name, slug) values (v_org, 'Testproject', 'tp-'||left(gen_random_uuid()::text,8)) returning id into v_proj;
  insert into org_members(organization_id, profile_id, role) values (v_org, otto, 'admin');
  insert into t_ids values ('lid',lid),('otto',otto),('pim',pim),('bas',bas),('org',v_org),('proj',v_proj);
end $$;

set local role authenticated;

-- Lid start twee gesprekken: een vraag aan de groep (standaard) en een appprobleem.
select set_config('request.jwt.claims', json_build_object('sub',(select id from t_ids where k='lid'),'role','authenticated')::text, true);
do $$
declare v_org_conv uuid; v_app_conv uuid; n int; ok boolean;
begin
  insert into support_conversations(user_id, project_id, org_id)
  values ((select id from t_ids where k='lid'), (select id from t_ids where k='proj'), (select id from t_ids where k='org'))
  returning id into v_org_conv;
  insert into support_conversations(user_id, project_id, org_id, channel, forwarded_at)
  values ((select id from t_ids where k='lid'), (select id from t_ids where k='proj'), (select id from t_ids where k='org'), 'platform', now())
  returning id into v_app_conv;
  insert into t_ids values ('orgconv', v_org_conv), ('appconv', v_app_conv);

  assert (select channel from support_conversations where id = v_org_conv) = 'org', 'S1 standaard is org';
  assert (select forwarded_at from support_conversations where id = v_app_conv) is null, 'S2 lid zet forwarded_at niet zelf';

  insert into support_messages(conversation_id, sender_id, body) values (v_org_conv, auth.uid(), 'Wanneer is de ALV?');
  insert into support_messages(conversation_id, sender_id, body) values (v_app_conv, auth.uid(), 'De app laadt niet');
  insert into support_messages(conversation_id, sender_id, body) values (v_app_conv, auth.uid(), 'Nog steeds niet');

  ok := false;
  begin update support_conversations set channel = 'platform' where id = v_org_conv; exception when others then ok := true; end;
  assert ok, 'S3 lid mag het kanaal niet zelf omzetten';

  ok := false;
  begin
    insert into support_messages(conversation_id, sender_id, body, kind) values (v_org_conv, auth.uid(), 'x', 'forwarded');
  exception when others then ok := true; end;
  assert ok, 'S4 lid mag geen gebeurtenis invoegen';

  ok := false;
  begin perform support_forward_to_platform(v_org_conv, null); exception when others then ok := true; end;
  assert ok, 'S5 lid mag niet doorsturen';
end $$;

-- Buitenstaander ziet niets en mag niet doorsturen.
select set_config('request.jwt.claims', json_build_object('sub',(select id from t_ids where k='bas'),'role','authenticated')::text, true);
do $$
declare ok boolean := false; n int;
begin
  select count(*) into n from support_conversations;
  assert n = 0, 'S6 buitenstaander ziet geen gesprekken, kreeg ' || n;
  begin perform support_forward_to_platform((select id from t_ids where k='orgconv'), null); exception when others then ok := true; end;
  assert ok, 'S7 buitenstaander mag niet doorsturen';
end $$;

-- Org-beheerder stuurt het org-gesprek door met een notitie.
select set_config('request.jwt.claims', json_build_object('sub',(select id from t_ids where k='otto'),'role','authenticated')::text, true);
do $$
declare v_conv uuid := (select id from t_ids where k='orgconv'); c support_conversations; n int;
begin
  perform support_forward_to_platform(v_conv, '  Lijkt een inlogprobleem  ');
  select * into c from support_conversations where id = v_conv;
  assert c.channel = 'platform', 'S8 kanaal is platform na doorsturen';
  assert c.forwarded_by = auth.uid() and c.forwarded_at is not null, 'S9 doorsturen vastgelegd';
  select count(*) into n from support_messages where conversation_id = v_conv and kind = 'forwarded'
    and sender_role = 'system' and body = 'Lijkt een inlogprobleem';
  assert n = 1, 'S10 gebeurtenis met notitie in de thread, kreeg ' || n;
  perform support_forward_to_platform(v_conv, 'nog eens');
  select count(*) into n from support_messages where conversation_id = v_conv and kind = 'forwarded';
  assert n = 1, 'S11 nogmaals doorsturen doet niets';
  select count(*) into n from support_conversations;
  assert n = 2, 'S12 org-beheerder ziet beide gesprekken, ook de doorgestuurde, kreeg ' || n;
end $$;

-- Lid ziet de gebeurtenis (met notitie) niet, wel het kanaal.
select set_config('request.jwt.claims', json_build_object('sub',(select id from t_ids where k='lid'),'role','authenticated')::text, true);
do $$
declare n int;
begin
  select count(*) into n from support_messages where kind <> 'message';
  assert n = 0, 'S13 lid ziet geen gebeurtenissen, kreeg ' || n;
  assert (select channel from support_conversations where id = (select id from t_ids where k='orgconv')) = 'platform', 'S14 lid ziet het kanaal';
  insert into support_messages(conversation_id, sender_id, body) values ((select id from t_ids where k='orgconv'), auth.uid(), 'Dank je');
end $$;

-- Platformbeheerder ziet alles en mag het kanaal terugzetten.
select set_config('request.jwt.claims', json_build_object('sub',(select id from t_ids where k='pim'),'role','authenticated')::text, true);
do $$
declare n int;
begin
  select count(*) into n from support_conversations where channel = 'platform';
  assert n = 2, 'S15 platformbeheerder ziet beide platform-gesprekken, kreeg ' || n;
  update support_conversations set channel = 'org' where id = (select id from t_ids where k='appconv');
  assert (select channel from support_conversations where id = (select id from t_ids where k='appconv')) = 'org', 'S16 platformbeheerder zet terug';
end $$;

reset role;

-- Slack-wachtrij: app-gesprek 1x new + 1x reply, org-gesprek 1x forwarded + 1x reply
-- (het eerste bericht van het lid viel nog onder 'org' en telt niet).
do $$
declare n int;
begin
  select count(*) into n from support_slack_queue where conversation_id = (select id from t_ids where k='appconv') and kind = 'new';
  assert n = 1, 'S17 nieuw app-gesprek in de wachtrij, kreeg ' || n;
  select count(*) into n from support_slack_queue where conversation_id = (select id from t_ids where k='appconv') and kind = 'reply';
  assert n = 1, 'S18 tweede bericht is een reply, kreeg ' || n;
  select count(*) into n from support_slack_queue where conversation_id = (select id from t_ids where k='orgconv') and kind = 'forwarded';
  assert n = 1, 'S19 doorgestuurd in de wachtrij, kreeg ' || n;
  select count(*) into n from support_slack_queue where conversation_id = (select id from t_ids where k='orgconv') and kind = 'reply';
  assert n = 1, 'S20 bericht na doorsturen is een reply, kreeg ' || n;
  select count(*) into n from support_slack_queue where conversation_id = (select id from t_ids where k='orgconv') and kind = 'new';
  assert n = 0, 'S21 org-gesprek geeft geen new';
end $$;

select 'SUPPORT OK';
rollback;
