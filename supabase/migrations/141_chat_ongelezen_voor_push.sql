-- Number of unread chat messages of one member in one project, for the badge
-- on the app icon that travels with a push (edge function chat-push). Same
-- count as chat_unread_counts(), without muted conversations, but for a given
-- member instead of auth.uid(): only the service role may call it.
create or replace function public.chat_unread_total(p_profile_id uuid, p_project_id uuid)
returns integer
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(count(m.id), 0)::integer
  from public.chat_participants cp
  join public.chat_threads t on t.id = cp.thread_id
  join public.chat_messages m
    on m.thread_id = cp.thread_id
   and m.created_at > cp.last_read_at
   and m.sender_id <> cp.profile_id
   and m.deleted_at is null
  where cp.profile_id = p_profile_id
    and t.project_id = p_project_id
    and t.archived_at is null
    and not (cp.muted_until is not null and cp.muted_until > now())
    and (cp.hidden_at is null or t.last_message_at > cp.hidden_at);
$$;

revoke all on function public.chat_unread_total(uuid, uuid) from public, anon, authenticated;
grant execute on function public.chat_unread_total(uuid, uuid) to service_role;
