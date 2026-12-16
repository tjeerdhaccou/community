-- An event gets an owner: who made it. The owner may delete it, next to the
-- moderators and admins who already could. Existing events have no owner.
alter table public.meetings
  add column if not exists created_by uuid references public.profiles(id) on delete set null default auth.uid();

drop policy if exists "Creators can delete their meetings" on public.meetings;
create policy "Creators can delete their meetings"
  on public.meetings for delete
  using (created_by = (select auth.uid()));
