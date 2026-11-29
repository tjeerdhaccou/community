-- 130: een beheerder kan een voorstel indienen zonder commissie of bestuur
--
-- Tot nu toe hoorde elk voorstel bij een commissie of het bestuur. Bestond er
-- nog geen zo'n groep, dan kon niemand een voorstel maken, ook de beheerder
-- niet. Een beheerder (admin) mag voortaan ook zonder groep indienen en vult
-- dan zelf in namens wie of wat het voorstel is (vrije tekst).
--
-- Voor iedereen anders verandert er niets: moderators en groepsleden dienen in
-- namens een commissie of het bestuur.

alter table proposals add column if not exists on_behalf_of text;

alter table proposals drop constraint if exists proposals_on_behalf_of_len;
alter table proposals add constraint proposals_on_behalf_of_len
  check (on_behalf_of is null or char_length(on_behalf_of) between 1 and 80);

-- Mag de gebruiker een voorstel maken of bewaren met deze afzender?
-- Met groep: de bestaande regel. Zonder groep: alleen een beheerder, en dan
-- moet 'namens' zijn ingevuld.
create or replace function can_submit_proposal(p_project_id uuid, p_workgroup_id uuid, p_on_behalf_of text)
returns boolean language sql stable security definer
set search_path = public, pg_temp as $$
  select case
    when p_workgroup_id is not null then can_submit_for_group(p_project_id, p_workgroup_id)
    else (has_membership(p_project_id, 'admin') or is_platform_admin())
         and length(trim(coalesce(p_on_behalf_of, ''))) > 0
  end;
$$;

revoke all on function can_submit_proposal(uuid, uuid, text) from public;
grant execute on function can_submit_proposal(uuid, uuid, text) to authenticated;

drop policy if exists "Proposals insert" on proposals;
create policy "Proposals insert" on proposals for insert with check (
  decisions_enabled(project_id)
  and form in ('consent', 'vote')
  and can_submit_proposal(project_id, workgroup_id, on_behalf_of)
);

drop policy if exists "Proposals update drafts" on proposals;
create policy "Proposals update drafts" on proposals for update
  using (can_manage_proposal(project_id, workgroup_id, created_by))
  with check (can_submit_proposal(project_id, workgroup_id, on_behalf_of));

-- Publiceren: gelijk aan de bestaande functie, op de afzender-controle na.
create or replace function publish_proposal(p_proposal_id uuid, p_deadline timestamptz default null)
returns proposals language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  p proposals;
  r decision_rules;
  v_deadline timestamptz;
  v_org uuid;
  v_size int;
begin
  select * into p from proposals where id = p_proposal_id for update;
  if not found then raise exception 'Voorstel niet gevonden'; end if;
  if not can_manage_proposal(p.project_id, p.workgroup_id, p.created_by) then
    raise exception 'Je mag dit voorstel niet publiceren' using errcode = '42501';
  end if;
  if not decisions_enabled(p.project_id) then raise exception 'Besluitvorming staat uit voor dit project'; end if;
  if p.status <> 'draft' then raise exception 'Alleen een concept kan worden gepubliceerd'; end if;
  if p.form not in ('consent', 'vote') then raise exception 'Deze vorm kan (nog) niet worden gepubliceerd'; end if;
  if p.workgroup_id is null then
    if length(trim(coalesce(p.on_behalf_of, ''))) = 0 then
      raise exception 'Vul in namens wie je dit voorstel inbrengt';
    end if;
    if not (has_membership(p.project_id, 'admin') or is_platform_admin()) then
      raise exception 'Alleen een beheerder kan een voorstel zonder commissie of bestuur publiceren' using errcode = '42501';
    end if;
  end if;
  if length(trim(coalesce(p.member_impact, ''))) = 0 then
    raise exception 'Vul in wat dit voorstel betekent voor de leden';
  end if;

  insert into decision_rules(project_id) values (p.project_id) on conflict do nothing;
  select * into r from decision_rules where project_id = p.project_id;

  v_deadline := coalesce(p_deadline, p.deadline, now() + make_interval(days => r.default_duration_days));
  if v_deadline < now() + interval '1 hour' then
    raise exception 'De deadline moet minstens een uur in de toekomst liggen';
  end if;

  select organization_id into v_org from projects where id = p.project_id;

  insert into proposal_electorate(proposal_id, unit_id, unit_type, unit_label, member_ids)
  with voters as (
    select m.profile_id,
           case when r.vote_unit = 'household' and m.household_id is not null then m.household_id else m.profile_id end as unit_id,
           case when r.vote_unit = 'household' and m.household_id is not null then 'household' else 'person' end as unit_type,
           case when r.vote_unit = 'household' and m.household_id is not null then h.name else pr.full_name end as unit_label
    from memberships m
    join profiles pr on pr.id = m.profile_id
    left join households h on h.id = m.household_id
    where m.project_id = p.project_id
      and m.role in ('member', 'moderator', 'admin')
      and not coalesce(pr.is_platform_admin, false)
      and not exists (select 1 from org_members om
                      where om.profile_id = m.profile_id and om.organization_id = v_org and om.role = 'admin')
  )
  select p.id, unit_id, unit_type, max(unit_label), array_agg(profile_id order by profile_id)
  from voters
  group by unit_id, unit_type;

  select count(*) into v_size from proposal_electorate where proposal_id = p.id;
  if v_size = 0 then raise exception 'Er zijn nog geen stemgerechtigde leden in dit project'; end if;

  perform decisions_rpc_on();
  update proposals set
    status = 'published',
    published_at = now(),
    deadline = v_deadline,
    is_heavy = p.is_heavy or (p.category is not null and p.category = any (r.heavy_categories)),
    rules_snapshot = to_jsonb(r) - 'project_id' - 'updated_at' - 'updated_by',
    electorate_size = v_size,
    response_count = 0
  where id = p.id
  returning * into p;

  perform enqueue_proposal_event(
    case when p.version > 1 then 'proposal_new_version' else 'proposal_published' end,
    p.project_id, p.id);
  return p;
end $$;

-- Besluitenlijst: toon de vrije afzender waar geen groep is.
create or replace view decision_log with (security_invoker = true) as
  select 'proposal'::text as source,
         p.id,
         p.project_id,
         coalesce(p.closed_at, p.published_at, p.created_at) as decided_at,
         p.form,
         p.status,
         p.title,
         coalesce(p.outcome->>'summary', case when p.status = 'noted' then 'Ter kennisname (mandaatbesluit)' end) as summary_line,
         p.workgroup_id,
         coalesce(w.name, p.on_behalf_of) as workgroup_name,
         p.is_heavy,
         p.version,
         null::uuid as meeting_id
  from proposals p
  left join workgroups w on w.id = p.workgroup_id
  where p.status in ('adopted', 'rejected', 'amended', 'no_quorum', 'closed', 'noted')
  union all
  select 'meeting'::text,
         d.id,
         m.project_id,
         coalesce(m.date, d.created_at),
         'meeting'::text,
         coalesce(d.status, 'decided'),
         d.text,
         'Vergaderbesluit: ' || m.title,
         null::uuid,
         null::text,
         false,
         1,
         m.id
  from decisions d
  join meetings m on m.id = d.meeting_id;
