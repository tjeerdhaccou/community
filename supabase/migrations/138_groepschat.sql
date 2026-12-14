-- ============================================================================
-- Groepschat: een chat die bij een groep (workgroup) hoort
-- ============================================================================
-- Een beheerder kan per groep (commissie of doelgroep) een chat aanzetten. Die
-- chat is een gewone chatgroep (`chat_threads.kind = 'group'`) met
-- `workgroup_id` gevuld. Vanaf dat moment bepaalt de groep wie in de chat zit:
--
--   - lid erbij in de groep        → erbij in de chat (als die mag chatten)
--   - lid uit de groep             → uit de chat
--   - groep hernoemd               → chat hernoemd
--   - groep verwijderd             → chat gearchiveerd, berichten blijven
--   - lid wordt later lid+         → alsnog in de chat van zijn groepen
--
-- Deelnemers van een groepschat los toevoegen of verwijderen kan niet (ook niet
-- via chat_add_members of door zelf de chat te verlaten): dat gaat via de groep.
-- Een groepschat is altijd besloten (join_policy 'invite'). De beheerder die de
-- chat aanzet wordt geen deelnemer; beheerders kunnen groepschats wel lezen
-- (chat_thread_visible) en zichzelf aan de groep toevoegen om mee te praten.
--
-- Uitzetten = archiveren (chat_threads.archived_at), zoals bij elke chatgroep.
-- Opnieuw aanzetten activeert dezelfde chat en trekt de deelnemers gelijk.
--
-- Idempotent. Ook in buuur-admin: docs/migrations/2026-12-14-groepschat.sql.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Eén chat per groep
-- ----------------------------------------------------------------------------
create unique index if not exists chat_threads_workgroup_unique
  on public.chat_threads (workgroup_id)
  where workgroup_id is not null;

comment on column public.chat_threads.workgroup_id is
  'Groepschat: de groep die bepaalt wie deelnemer is. NULL = losse chatgroep.';

-- ----------------------------------------------------------------------------
-- 2. Deelnemers gelijktrekken met de groep (intern)
-- ----------------------------------------------------------------------------
create or replace function public.chat_sync_workgroup_thread(p_thread_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wg      uuid;
  v_project uuid;
begin
  select workgroup_id, project_id into v_wg, v_project
  from public.chat_threads where id = p_thread_id;
  if v_wg is null then return; end if;

  -- Groepsleden die mogen chatten erbij.
  insert into public.chat_participants (thread_id, profile_id, role)
  select p_thread_id, wm.profile_id, 'member'
  from public.workgroup_members wm
  where wm.workgroup_id = v_wg
    and public.chat_member_ok(v_project, wm.profile_id)
  on conflict do nothing;

  -- Wie niet (meer) in de groep zit eruit.
  delete from public.chat_participants cp
  where cp.thread_id = p_thread_id
    and not exists (
      select 1 from public.workgroup_members wm
      where wm.workgroup_id = v_wg and wm.profile_id = cp.profile_id
    );
end;
$$;

revoke all on function public.chat_sync_workgroup_thread(uuid) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 3. RPC: chat aanzetten voor een groep
-- ----------------------------------------------------------------------------
create or replace function public.chat_enable_for_workgroup(p_workgroup_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me      uuid := auth.uid();
  v_project uuid;
  v_name    text;
  v_thread  uuid;
begin
  if v_me is null then raise exception 'Niet ingelogd'; end if;

  select project_id, name into v_project, v_name
  from public.workgroups where id = p_workgroup_id;
  if v_project is null then raise exception 'Groep niet gevonden'; end if;

  if not public.can_moderate_chat(v_project) then
    raise exception 'Alleen beheerders kunnen een groepschat aanzetten';
  end if;
  if not public.chat_enabled(v_project) then
    raise exception 'Chat staat uit voor dit project';
  end if;

  select id into v_thread from public.chat_threads where workgroup_id = p_workgroup_id;

  if v_thread is null then
    insert into public.chat_threads (project_id, kind, title, join_policy, workgroup_id, created_by)
    values (v_project, 'group', v_name, 'invite', p_workgroup_id, v_me)
    returning id into v_thread;
  else
    update public.chat_threads
    set archived_at = null, title = v_name, join_policy = 'invite'
    where id = v_thread;
  end if;

  perform public.chat_sync_workgroup_thread(v_thread);
  return v_thread;
end;
$$;

revoke all on function public.chat_enable_for_workgroup(uuid) from public, anon;
grant execute on function public.chat_enable_for_workgroup(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 4. Synchronisatie: groepsleden → chatdeelnemers
-- ----------------------------------------------------------------------------
create or replace function public.chat_workgroup_member_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.chat_participants (thread_id, profile_id, role)
    select t.id, new.profile_id, 'member'
    from public.chat_threads t
    where t.workgroup_id = new.workgroup_id
      and public.chat_member_ok(t.project_id, new.profile_id)
    on conflict do nothing;
    return new;
  end if;

  -- DELETE. Wordt de hele groep verwijderd (cascade), dan bestaat de groep al
  -- niet meer: laat de deelnemers staan zodat ze de gearchiveerde chat kunnen
  -- teruglezen.
  if exists (select 1 from public.workgroups where id = old.workgroup_id) then
    delete from public.chat_participants cp
    using public.chat_threads t
    where t.id = cp.thread_id
      and t.workgroup_id = old.workgroup_id
      and cp.profile_id = old.profile_id;
  end if;
  return old;
end;
$$;

drop trigger if exists workgroup_members_chat_sync on public.workgroup_members;
create trigger workgroup_members_chat_sync
  after insert or delete on public.workgroup_members
  for each row execute function public.chat_workgroup_member_sync();

-- Wie lid wordt van het project (of van gast/aspirant naar lid gaat) en al in
-- een groep zat, komt alsnog in de groepschat.
create or replace function public.chat_membership_workgroup_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.chat_member_ok(new.project_id, new.profile_id) then
    insert into public.chat_participants (thread_id, profile_id, role)
    select t.id, new.profile_id, 'member'
    from public.chat_threads t
    join public.workgroup_members wm
      on wm.workgroup_id = t.workgroup_id and wm.profile_id = new.profile_id
    where t.project_id = new.project_id
    on conflict do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists memberships_chat_workgroup_sync on public.memberships;
create trigger memberships_chat_workgroup_sync
  after insert or update of role on public.memberships
  for each row execute function public.chat_membership_workgroup_sync();

-- ----------------------------------------------------------------------------
-- 5. Groep hernoemd of verwijderd
-- ----------------------------------------------------------------------------
create or replace function public.chat_workgroup_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' then
    if new.name is distinct from old.name then
      update public.chat_threads set title = new.name where workgroup_id = new.id;
    end if;
    return new;
  end if;

  -- DELETE: archiveren; de FK (on delete set null) maakt daarna de koppeling los.
  update public.chat_threads
  set archived_at = coalesce(archived_at, now())
  where workgroup_id = old.id;
  return old;
end;
$$;

drop trigger if exists workgroups_chat_change on public.workgroups;
create trigger workgroups_chat_change
  after update of name on public.workgroups
  for each row execute function public.chat_workgroup_change();

drop trigger if exists workgroups_chat_archive on public.workgroups;
create trigger workgroups_chat_archive
  before delete on public.workgroups
  for each row execute function public.chat_workgroup_change();

-- ----------------------------------------------------------------------------
-- 6. Bewaking: deelnemers van een groepschat alleen via de groep
-- ----------------------------------------------------------------------------
-- pg_trigger_depth() > 1 betekent: de wijziging komt uit een andere trigger of
-- een cascade (onze synchronisatie, een verwijderd profiel of een verwijderde
-- chat). Die laten we door; alleen directe wijzigingen worden bewaakt.
create or replace function public.chat_participants_workgroup_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_wg uuid;
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;

  if tg_op = 'INSERT' then
    select workgroup_id into v_wg from public.chat_threads where id = new.thread_id;
    if v_wg is not null and not exists (
      select 1 from public.workgroup_members
      where workgroup_id = v_wg and profile_id = new.profile_id
    ) then
      raise exception 'Deelnemers van een groepschat beheer je via de groep';
    end if;
    return new;
  end if;

  select workgroup_id into v_wg from public.chat_threads where id = old.thread_id;
  if v_wg is not null and exists (
    select 1 from public.workgroup_members
    where workgroup_id = v_wg and profile_id = old.profile_id
  ) then
    raise exception 'Deelnemers van een groepschat beheer je via de groep';
  end if;
  return old;
end;
$$;

drop trigger if exists chat_participants_workgroup_guard on public.chat_participants;
create trigger chat_participants_workgroup_guard
  before insert or delete on public.chat_participants
  for each row execute function public.chat_participants_workgroup_guard();

-- Een groepschat blijft besloten, en de koppeling verander je niet met de hand.
create or replace function public.chat_threads_workgroup_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.workgroup_id is distinct from old.workgroup_id
     and pg_trigger_depth() = 1 then
    raise exception 'De koppeling van een groepschat kun je niet wijzigen';
  end if;
  if new.workgroup_id is not null then
    new.join_policy := 'invite';
  end if;
  return new;
end;
$$;

drop trigger if exists chat_threads_workgroup_guard on public.chat_threads;
create trigger chat_threads_workgroup_guard
  before insert or update on public.chat_threads
  for each row execute function public.chat_threads_workgroup_guard();

-- ----------------------------------------------------------------------------
-- 7. Bestaande groepschats gelijktrekken
-- ----------------------------------------------------------------------------
update public.chat_threads set join_policy = 'invite'
where workgroup_id is not null and join_policy <> 'invite';

select public.chat_sync_workgroup_thread(id)
from public.chat_threads
where workgroup_id is not null;
