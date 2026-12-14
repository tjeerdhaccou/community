-- The members app embeds requester:profiles!requested_by and
-- decider:profiles!decided_by, but both columns referenced auth.users, so
-- PostgREST found no relationship (PGRST200) and the list never loaded.
-- profiles.id is the auth user id, so pointing the keys at profiles keeps the
-- same meaning (profiles cascade from auth.users).
alter table public.file_removal_requests
  drop constraint if exists file_removal_requests_requested_by_fkey,
  drop constraint if exists file_removal_requests_decided_by_fkey;

alter table public.file_removal_requests
  add constraint file_removal_requests_requested_by_fkey
    foreign key (requested_by) references public.profiles(id) on delete cascade,
  add constraint file_removal_requests_decided_by_fkey
    foreign key (decided_by) references public.profiles(id) on delete set null;

notify pgrst, 'reload schema';
