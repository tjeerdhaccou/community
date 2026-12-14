-- 136_vergaderingen.sql
-- Vergaderingen: een ALV, bouwvergadering of het overleg van een groep is een
-- event met agenda, stukken, verslag, besluiten en acties.
--
-- Wie een vergadering maakt en bijwerkt:
--   - moderators en admins, zoals bij elk event
--   - een ALV: leden van de bestuursgroep (workgroups.is_board)
--   - een overleg van een groep: leden van die groep
-- Een actie kan bij iemand van buiten liggen (assignee_name) en wie een actie
-- heeft mag hem zelf afvinken.
--
-- Idempotent.

alter table meetings add column if not exists workgroup_id uuid references workgroups(id) on delete set null;
create index if not exists meetings_workgroup_idx on meetings(workgroup_id);

alter table action_items add column if not exists assignee_name text;
create index if not exists action_items_assignee_idx on action_items(assignee_id) where not is_done;

create or replace function can_manage_meeting(p_project_id uuid, p_event_type text, p_workgroup_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select is_platform_admin()
    or has_membership(p_project_id, 'moderator')
    or (
      has_membership(p_project_id, 'member')
      and (
        (p_event_type = 'alv' and exists (
          select 1 from workgroup_members wm
          join workgroups w on w.id = wm.workgroup_id
          where wm.profile_id = auth.uid() and w.project_id = p_project_id and w.is_board
        ))
        or (p_workgroup_id is not null and exists (
          select 1 from workgroup_members wm
          join workgroups w on w.id = wm.workgroup_id
          where wm.profile_id = auth.uid() and wm.workgroup_id = p_workgroup_id and w.project_id = p_project_id
        ))
      )
    );
$$;

create or replace function can_manage_meeting_id(p_meeting_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from meetings m
    where m.id = p_meeting_id and can_manage_meeting(m.project_id, m.event_type, m.workgroup_id)
  );
$$;

-- meetings
drop policy if exists "Organizers can create meetings" on meetings;
create policy "Organizers can create meetings" on meetings for insert
  with check ((select can_manage_meeting(project_id, event_type, workgroup_id)));
drop policy if exists "Organizers can update meetings" on meetings;
create policy "Organizers can update meetings" on meetings for update
  using ((select can_manage_meeting(project_id, event_type, workgroup_id)))
  with check ((select can_manage_meeting(project_id, event_type, workgroup_id)));

-- agenda, besluiten, acties, bestanden
do $$
declare t text;
begin
  foreach t in array array['agenda_items', 'decisions', 'action_items', 'meeting_files'] loop
    execute format('drop policy if exists "Organizers insert %1$s" on %1$I', t);
    execute format('create policy "Organizers insert %1$s" on %1$I for insert with check ((select can_manage_meeting_id(meeting_id)))', t);
    execute format('drop policy if exists "Organizers update %1$s" on %1$I', t);
    execute format('create policy "Organizers update %1$s" on %1$I for update using ((select can_manage_meeting_id(meeting_id)))', t);
    execute format('drop policy if exists "Organizers delete %1$s" on %1$I', t);
    execute format('create policy "Organizers delete %1$s" on %1$I for delete using ((select can_manage_meeting_id(meeting_id)))', t);
  end loop;
end $$;

-- Wie een actie heeft, vinkt hem zelf af.
drop policy if exists "Assignee can update own action" on action_items;
create policy "Assignee can update own action" on action_items for update
  using (assignee_id = (select auth.uid()))
  with check (assignee_id = (select auth.uid()));
