-- Allow the 'overleg' event type (group meetings) introduced in 136.
alter table public.meetings drop constraint meetings_event_type_check;
alter table public.meetings add constraint meetings_event_type_check
  check (event_type = any (array['kennismaking','alv','bouwvergadering','overleg','workshop','uitje','overig']));
