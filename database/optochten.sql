-- Proposed schema; apply in Supabase before deploying the frontend. Do not execute on main without approval.
begin;

-- No row means unanswered. An explicit false is a complete 'Nee'.
-- The roster stays public.members, so even a member without any rows is expected at all five parades.
create table public.parade_answers (
  member_id uuid not null references public.members(id) on delete cascade,
  parade_id text not null check (parade_id in ('t-ven','velden','blerick','venlo','someren')),
  attending boolean not null,
  primary key (member_id, parade_id)
);

alter table public.parade_answers enable row level security;
revoke all on public.parade_answers from public, anon, authenticated;
grant select, insert, update on public.parade_answers to authenticated;
grant select on public.parade_answers to service_role;
-- Existing members table grants are restricted. Expose only ID and name to the server-side
-- report worker; never grant the invitation-code column for this feature.
grant select (id,name) on public.members to service_role;

-- The existing claim() RPC binds the logged-in device to precisely one member.
-- Viewer, crew and owner all have the same write access to their own attendance only.
create policy parade_answers_read on public.parade_answers for select to authenticated
  using (
    (select public.is_owner()) or
    member_id = (select d.member_id from public.devices d where d.uid = (select auth.uid()))
  );
create policy parade_answers_insert on public.parade_answers for insert to authenticated
  with check (member_id = (select d.member_id from public.devices d where d.uid = (select auth.uid())));
create policy parade_answers_update on public.parade_answers for update to authenticated
  using (member_id = (select d.member_id from public.devices d where d.uid = (select auth.uid())))
  with check (member_id = (select d.member_id from public.devices d where d.uid = (select auth.uid())));

-- A singleton configuration. Empty recipient means disabled, and the delivery worker alone
-- changes timing/lease columns. No mail address is prefilled and no job is enabled here.
create table public.parade_reminder_config (
  id integer primary key check (id = 1),
  email text check (email is null or (length(email) <= 254 and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')),
  next_due_at timestamptz not null default now(),
  last_checked_at timestamptz,
  last_sent_at timestamptz,
  last_error text,
  claim_token uuid,
  lease_until timestamptz
);
insert into public.parade_reminder_config (id) values (1);

alter table public.parade_reminder_config enable row level security;
revoke all on public.parade_reminder_config from public, anon, authenticated;
grant select (id,email,next_due_at,last_checked_at,last_sent_at,last_error) on public.parade_reminder_config to authenticated;
grant update (email) on public.parade_reminder_config to authenticated;
grant select, update on public.parade_reminder_config to service_role;

create policy parade_reminder_read on public.parade_reminder_config for select to authenticated
  using ((select public.is_owner()));
create policy parade_reminder_update on public.parade_reminder_config for update to authenticated
  using ((select public.is_owner())) with check ((select public.is_owner()));

commit;
