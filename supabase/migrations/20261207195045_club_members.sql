-- Club members (supporters, volunteers, alumni, family, sponsors).
--
-- This extends the parent flags. A club member is not a new permission
-- system: profiles.role stays player, is_player is false, is_guardian is
-- false, and is_supporter is true. The same checks that keep a parent off a
-- side, out of a playing XI, off the dues roster, and out of Splitwise apply
-- because is_player is false. Extra policies below hide every individual's
-- dues and balances, and block captain tools.
--
-- Do not apply this file until Ben is ready. The app calls
-- public.club_features_ready() and keeps the current signup working when
-- that function is missing. Prod already has the guardian migration as
-- version 20261205190545; do not re-run 20261205190000.
--
-- After this file is applied, redeploy these Edge Functions so signup and
-- the decision email know the new account kind:
--   request-access
--   finish-google-signin
--   notify-access-request
--   send-access-decision
-- splitwise-ensure-member already skips is_player = false, so it does not
-- need a new deploy for club members.

alter table public.profiles
  add column is_supporter boolean not null default false;

comment on column public.profiles.is_supporter is
  'True for a club member who is not a player and not a parent. They can read the whole club and cannot be charged, picked, or given a side.';

alter table public.profiles
  drop constraint profiles_account_shape_check;

alter table public.profiles
  add constraint profiles_account_shape_check check (
    (is_player or is_guardian or is_supporter)
    and (not is_supporter or (not is_player and not is_guardian))
    and (not managed or (is_player and not is_guardian and not is_supporter))
  );

create or replace function private.is_supporter()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as p
    where p.id = (select auth.uid())
      and p.is_supporter = true
      and p.access_status = 'active'
  );
$$;

comment on function private.is_supporter() is
  'True for an approved club member. Pending accounts are false, so they still cannot read club data.';

revoke all on function private.is_supporter() from public;
revoke all on function private.is_supporter() from anon;
grant execute on function private.is_supporter() to authenticated;
grant execute on function private.is_supporter() to service_role;

create or replace function public.club_features_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select true;
$$;

comment on function public.club_features_ready() is
  'Returns true once this migration is applied. The app treats a missing function as club-member features not ready yet. Signup as a player still works.';

revoke all on function public.club_features_ready() from public;
grant execute on function public.club_features_ready() to anon;
grant execute on function public.club_features_ready() to authenticated;
grant execute on function public.club_features_ready() to service_role;

-- ---------------------------------------------------------------------------
-- Sides, captains, and rosters. is_player = false already excludes them.
-- The messages name club members as well as parents.
-- ---------------------------------------------------------------------------

create or replace function private.reject_parent_only_side()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1
    from public.profiles as p
    where p.id = new.profile_id
      and p.is_player = false
  ) then
    raise exception 'club members and parents are not on a playing side' using errcode = '42501';
  end if;
  return new;
end;
$$;

create or replace function private.guard_parent_only_captain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'captain' and new.is_player = false then
    raise exception 'club members and parents cannot be captains' using errcode = '42501';
  end if;
  if new.role = 'admin' and new.is_player = false and old.is_player = true then
    raise exception 'an admin stays on the player list' using errcode = '42501';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Signup. Service role marks the new pending profile. No side is stored.
-- ---------------------------------------------------------------------------

create or replace function private.register_supporter_signup(p_user_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.role()), '') is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (
    select 1
    from public.profiles as p
    where p.id = p_user_id
      and p.access_status = 'pending'
  ) then
    raise exception 'account is not waiting for access' using errcode = '42501';
  end if;

  update public.profiles as p
  set is_player = false,
      is_guardian = false,
      is_supporter = true
  where p.id = p_user_id;
end;
$$;

comment on function private.register_supporter_signup(uuid) is
  'Service role marks a new pending account as a club member. They are not placed on a side.';

revoke all on function private.register_supporter_signup(uuid) from public;
revoke all on function private.register_supporter_signup(uuid) from anon;
revoke all on function private.register_supporter_signup(uuid) from authenticated;
grant execute on function private.register_supporter_signup(uuid) to service_role;

create or replace function public.register_supporter_signup(p_user_id uuid)
returns void
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  perform private.register_supporter_signup(p_user_id);
end;
$$;

revoke all on function public.register_supporter_signup(uuid) from public;
revoke all on function public.register_supporter_signup(uuid) from anon;
revoke all on function public.register_supporter_signup(uuid) from authenticated;
grant execute on function public.register_supporter_signup(uuid) to service_role;

-- Empty team list is allowed for a parent or a club member.
create or replace function private.create_access_request(
  p_user_id uuid,
  p_note text,
  p_team_ids uuid[]
)
returns table (id uuid, created boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_note text;
  v_ids uuid[];
  v_new uuid;
  v_existing uuid;
  v_open boolean;
  v_parent_only boolean;
  v_supporter boolean;
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  if p_user_id is null then
    raise exception 'account is not waiting for access' using errcode = '42501';
  end if;

  select r.id
    into v_existing
  from public.access_requests as r
  where r.user_id = p_user_id;

  if v_existing is not null then
    return query
    select v_existing, false;
    return;
  end if;

  select
    p.is_player = false and p.is_guardian = true,
    p.is_supporter
  into v_parent_only, v_supporter
  from public.profiles as p
  where p.id = p_user_id
    and p.access_status = 'pending';

  if not found then
    raise exception 'account is not waiting for access' using errcode = '42501';
  end if;

  v_open := coalesce(v_parent_only, false) or coalesce(v_supporter, false);

  if p_team_ids is null or cardinality(p_team_ids) < 1 then
    if not v_open then
      raise exception 'choose a side' using errcode = '22023';
    end if;
    v_ids := '{}'::uuid[];
  else
    if coalesce(v_supporter, false) then
      raise exception 'club members are not placed on a side' using errcode = '22023';
    end if;
    if cardinality(p_team_ids) > 8 then
      raise exception 'choose a side' using errcode = '22023';
    end if;
    if exists (
      select 1
      from unnest(p_team_ids) as requested (team_id)
      where requested.team_id is null
    ) then
      raise exception 'choose a side' using errcode = '22023';
    end if;

    select coalesce(array_agg(distinct t.id), '{}'::uuid[])
      into v_ids
    from public.teams as t
    where t.id = any (p_team_ids);

    if cardinality(v_ids) < 1
      or cardinality(v_ids) <> (
        select count(distinct team_id)::integer
        from unnest(p_team_ids) as requested (team_id)
      )
    then
      raise exception 'choose a side' using errcode = '22023';
    end if;
  end if;

  v_note := nullif(pg_catalog.btrim(coalesce(p_note, '')), '');
  if v_note is not null then
    v_note := nullif(pg_catalog.btrim(pg_catalog.regexp_replace(v_note, '[[:cntrl:]]', ' ', 'g')), '');
  end if;
  if v_note is not null and pg_catalog.char_length(v_note) > 500 then
    raise exception 'note is too long' using errcode = '22023';
  end if;

  begin
    insert into public.access_requests (user_id, note)
    values (p_user_id, v_note)
    returning access_requests.id into v_new;
  exception
    when unique_violation then
      select r.id
        into v_existing
      from public.access_requests as r
      where r.user_id = p_user_id;
      return query
      select v_existing, false;
      return;
  end;

  if cardinality(v_ids) > 0 then
    insert into public.access_request_teams (request_id, team_id)
    select v_new, team_id
    from unnest(v_ids) as requested (team_id);
  end if;

  return query
  select v_new, true;
end;
$$;

-- Captains see a club-member request even though it names no side.
create or replace function private.request_visible_to_caller(p_request_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.access_requests as r
    join public.profiles as p on p.id = r.user_id
    where r.id = p_request_id
      and (
        (select private.current_role()) = 'admin'
        or (
          (select private.current_role()) = 'captain'
          and (
            p.is_supporter
            or exists (
              select 1
              from public.access_request_teams as art
              join public.team_members as tm
                on tm.team_id = art.team_id
               and tm.profile_id = (select auth.uid())
              where art.request_id = r.id
            )
          )
        )
      )
  );
$$;

create or replace function private.approve_access_request(
  p_request_id uuid,
  p_team_id uuid,
  p_role text
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_caller text := (select private.current_role());
  v_user uuid;
  v_status text;
  v_role text;
  v_player boolean;
  v_supporter boolean;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if v_caller is distinct from 'admin' and v_caller is distinct from 'captain' then
    raise exception 'staff role required' using errcode = '42501';
  end if;

  v_role := coalesce(nullif(pg_catalog.btrim(coalesce(p_role, '')), ''), 'player');
  if v_role not in ('player', 'captain') then
    raise exception 'invalid role' using errcode = '22023';
  end if;
  if v_caller = 'captain' and v_role is distinct from 'player' then
    raise exception 'captains can only approve players' using errcode = '42501';
  end if;

  select r.user_id, r.status
    into v_user, v_status
  from public.access_requests as r
  where r.id = p_request_id
  for update;

  if v_user is null then
    raise exception 'request not found' using errcode = 'P0002';
  end if;
  if v_status is distinct from 'pending' then
    raise exception 'request is not pending' using errcode = '42501';
  end if;
  if v_user = v_uid then
    raise exception 'cannot approve your own request' using errcode = '42501';
  end if;

  select coalesce(p.is_player, true), coalesce(p.is_supporter, false)
    into v_player, v_supporter
  from public.profiles as p
  where p.id = v_user;

  if v_supporter then
    if p_team_id is not null then
      raise exception 'club members are not placed on a side' using errcode = '22023';
    end if;
    if v_role is distinct from 'player' then
      raise exception 'club members cannot be captains' using errcode = '42501';
    end if;
    if v_caller = 'captain' and not private.request_visible_to_caller(p_request_id) then
      raise exception 'captains can only approve requests for their own sides' using errcode = '42501';
    end if;
  else
    if p_team_id is null or not exists (select 1 from public.teams as t where t.id = p_team_id) then
      raise exception 'choose a side' using errcode = '22023';
    end if;
    if v_caller = 'captain' then
      if not exists (
        select 1
        from public.team_members as tm
        where tm.profile_id = v_uid
          and tm.team_id = p_team_id
      ) then
        raise exception 'captains can only approve their own sides' using errcode = '42501';
      end if;
      if not private.request_visible_to_caller(p_request_id) then
        raise exception 'captains can only approve requests for their own sides' using errcode = '42501';
      end if;
    end if;
  end if;

  if v_role = 'captain' and v_player is not true then
    raise exception 'parent-only accounts cannot be captains' using errcode = '42501';
  end if;

  perform pg_catalog.set_config('access.approving', '1', true);

  if v_caller = 'admin' and v_role is distinct from (
    select p.role from public.profiles as p where p.id = v_user
  ) then
    update public.profiles as p
    set access_status = 'active',
        role = v_role
    where p.id = v_user;
  else
    update public.profiles as p
    set access_status = 'active'
    where p.id = v_user;
  end if;

  if v_player and not v_supporter then
    insert into public.team_members (team_id, profile_id)
    values (p_team_id, v_user)
    on conflict do nothing;
  end if;

  update public.access_requests as r
  set status = 'approved',
      decided_by = v_uid,
      decided_at = pg_catalog.now(),
      assigned_team_id = case when v_supporter then null else p_team_id end,
      assigned_role = v_role
  where r.id = p_request_id
    and r.status = 'pending';

  return p_request_id;
end;
$$;

comment on function private.approve_access_request(uuid, uuid, text) is
  'Admins approve any request. Captains approve a side they captain, or a club member with no side. Club members and parents are not inserted into team_members. A club member cannot be approved as a captain.';

-- The queue grows three flags. Drop first; replace cannot change the row type.
drop function if exists public.list_access_requests();
drop function if exists private.list_access_requests();

create or replace function private.list_access_requests()
returns table (
  id uuid,
  user_id uuid,
  full_name text,
  email text,
  note text,
  status text,
  created_at timestamptz,
  requested_team_ids uuid[],
  requested_team_names text[],
  assignable_team_ids uuid[],
  assignable_team_names text[],
  can_set_role boolean,
  decided_at timestamptz,
  assigned_team_id uuid,
  assigned_role text,
  is_player boolean,
  is_guardian boolean,
  is_supporter boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_role text := (select private.current_role());
  v_assign_ids uuid[];
  v_assign_names text[];
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if v_role is distinct from 'admin' and v_role is distinct from 'captain' then
    raise exception 'staff role required' using errcode = '42501';
  end if;

  if v_role = 'admin' then
    select
      coalesce(array_agg(t.id order by t.slug), '{}'::uuid[]),
      coalesce(array_agg(t.name order by t.slug), '{}'::text[])
      into v_assign_ids, v_assign_names
    from public.teams as t;
  else
    select
      coalesce(array_agg(t.id order by t.slug), '{}'::uuid[]),
      coalesce(array_agg(t.name order by t.slug), '{}'::text[])
      into v_assign_ids, v_assign_names
    from public.team_members as tm
    join public.teams as t on t.id = tm.team_id
    where tm.profile_id = v_uid;
  end if;

  return query
  select
    r.id,
    r.user_id,
    p.full_name,
    u.email::text,
    r.note,
    r.status,
    r.created_at,
    requested.ids,
    requested.names,
    v_assign_ids,
    v_assign_names,
    v_role = 'admin' and not p.is_supporter and p.is_player,
    r.decided_at,
    r.assigned_team_id,
    r.assigned_role,
    p.is_player,
    p.is_guardian,
    p.is_supporter
  from public.access_requests as r
  join public.profiles as p on p.id = r.user_id
  join auth.users as u on u.id = r.user_id
  cross join lateral (
    select
      coalesce(array_agg(t.id order by t.slug), '{}'::uuid[]) as ids,
      coalesce(array_agg(t.name order by t.slug), '{}'::text[]) as names
    from public.access_request_teams as art
    join public.teams as t on t.id = art.team_id
    where art.request_id = r.id
  ) as requested
  where private.request_visible_to_caller(r.id)
    and (
      r.status = 'pending'
      or r.decided_at > pg_catalog.now() - interval '30 days'
    )
  order by
    case when r.status = 'pending' then 0 else 1 end,
    r.created_at desc;
end;
$$;

comment on function private.list_access_requests() is
  'Active admins see every request. Captains see a request for one of their sides, and every club-member request. is_player, is_guardian, and is_supporter tell the screen which approval sentence to use.';

revoke all on function private.list_access_requests() from public;
revoke all on function private.list_access_requests() from anon;
grant execute on function private.list_access_requests() to authenticated;
grant execute on function private.list_access_requests() to service_role;

create or replace function public.list_access_requests()
returns table (
  id uuid,
  user_id uuid,
  full_name text,
  email text,
  note text,
  status text,
  created_at timestamptz,
  requested_team_ids uuid[],
  requested_team_names text[],
  assignable_team_ids uuid[],
  assignable_team_names text[],
  can_set_role boolean,
  decided_at timestamptz,
  assigned_team_id uuid,
  assigned_role text,
  is_player boolean,
  is_guardian boolean,
  is_supporter boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    requests.id,
    requests.user_id,
    requests.full_name,
    requests.email,
    requests.note,
    requests.status,
    requests.created_at,
    requests.requested_team_ids,
    requests.requested_team_names,
    requests.assignable_team_ids,
    requests.assignable_team_names,
    requests.can_set_role,
    requests.decided_at,
    requests.assigned_team_id,
    requests.assigned_role,
    requests.is_player,
    requests.is_guardian,
    requests.is_supporter
  from private.list_access_requests() as requests;
$$;

comment on function public.list_access_requests() is
  'Access queue for an active admin or captain, including whether the person is a player, a parent, or a club member.';

revoke all on function public.list_access_requests() from public;
revoke all on function public.list_access_requests() from anon;
grant execute on function public.list_access_requests() to authenticated;
grant execute on function public.list_access_requests() to service_role;

-- ---------------------------------------------------------------------------
-- Members screen. An admin can grant or remove the club-member flag.
-- ---------------------------------------------------------------------------

drop function if exists public.list_club_members();
drop function if exists private.list_club_members();

create or replace function private.list_club_members()
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  is_player boolean,
  is_guardian boolean,
  managed boolean,
  player_code text,
  is_supporter boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select private.current_role()) is distinct from 'admin' then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  return query
  select p.id, p.full_name, u.email::text, p.role, p.is_player, p.is_guardian, p.managed, p.player_code, p.is_supporter
  from public.profiles as p
  left join auth.users as u on u.id = p.id
  order by
    case p.role
      when 'admin' then 0
      when 'captain' then 1
      else 2
    end,
    lower(coalesce(nullif(pg_catalog.btrim(p.full_name), ''), u.email::text, p.id::text));
end;
$$;

revoke all on function private.list_club_members() from public;
revoke all on function private.list_club_members() from anon;
grant execute on function private.list_club_members() to authenticated;
grant execute on function private.list_club_members() to service_role;

create or replace function public.list_club_members()
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  is_player boolean,
  is_guardian boolean,
  managed boolean,
  player_code text,
  is_supporter boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    members.id,
    members.full_name,
    members.email,
    members.role,
    members.is_player,
    members.is_guardian,
    members.managed,
    members.player_code,
    members.is_supporter
  from private.list_club_members() as members;
$$;

comment on function public.list_club_members() is
  'Admin list. is_supporter marks a club member. Email is read from auth.users inside private.list_club_members().';

revoke all on function public.list_club_members() from public;
revoke all on function public.list_club_members() from anon;
grant execute on function public.list_club_members() to authenticated;
grant execute on function public.list_club_members() to service_role;

create or replace function private.set_club_member(p_profile_id uuid, p_enabled boolean)
returns table (id uuid, is_player boolean, is_guardian boolean, is_supporter boolean)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_role text;
  v_managed boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if (select private.current_role()) is distinct from 'admin' then
    raise exception 'admin role required' using errcode = '42501';
  end if;
  if p_profile_id is null or p_profile_id = (select auth.uid()) then
    raise exception 'cannot change your own role' using errcode = '42501';
  end if;

  select p.role, p.managed
    into v_role, v_managed
  from public.profiles as p
  where p.id = p_profile_id
  for update;

  if v_role is null then
    raise exception 'member not found' using errcode = 'P0002';
  end if;
  if v_managed then
    raise exception 'a managed player has no login' using errcode = '42501';
  end if;

  if coalesce(p_enabled, false) then
    if v_role in ('admin', 'captain') then
      raise exception 'captains and admins stay on the player list' using errcode = '42501';
    end if;
    if exists (
      select 1
      from public.guardian_links as g
      where g.guardian_profile_id = p_profile_id
         or g.player_profile_id = p_profile_id
    ) then
      raise exception 'remove parent links first' using errcode = '42501';
    end if;

    update public.profiles as p
    set is_player = false,
        is_guardian = false,
        is_supporter = true
    where p.id = p_profile_id;

    delete from public.team_members as tm
    where tm.profile_id = p_profile_id;
  else
    update public.profiles as p
    set is_player = true,
        is_supporter = false
    where p.id = p_profile_id
      and p.is_supporter = true;
    if not found then
      raise exception 'member is not a club member' using errcode = '42501';
    end if;
  end if;

  return query
  select p.id, p.is_player, p.is_guardian, p.is_supporter
  from public.profiles as p
  where p.id = p_profile_id;
end;
$$;

comment on function private.set_club_member(uuid, boolean) is
  'An admin grants or removes club-member access. Granting drops every side and refuses captains, admins, and anyone with a parent link. Removing the flag makes them a player with no side.';

revoke all on function private.set_club_member(uuid, boolean) from public;
revoke all on function private.set_club_member(uuid, boolean) from anon;
grant execute on function private.set_club_member(uuid, boolean) to authenticated;
grant execute on function private.set_club_member(uuid, boolean) to service_role;

create or replace function public.set_club_member(p_profile_id uuid, p_enabled boolean)
returns table (id uuid, is_player boolean, is_guardian boolean, is_supporter boolean)
language sql
volatile
security invoker
set search_path = ''
as $$
  select changed.id, changed.is_player, changed.is_guardian, changed.is_supporter
  from private.set_club_member(p_profile_id, p_enabled) as changed;
$$;

comment on function public.set_club_member(uuid, boolean) is
  'Admin grant or removal of club-member access. The privileged work is private.set_club_member.';

revoke all on function public.set_club_member(uuid, boolean) from public;
revoke all on function public.set_club_member(uuid, boolean) from anon;
grant execute on function public.set_club_member(uuid, boolean) to authenticated;
grant execute on function public.set_club_member(uuid, boolean) to service_role;

-- ---------------------------------------------------------------------------
-- Money stays hidden. A restrictive policy is AND-ed with the existing
-- own-or-staff policies, so a club member cannot read or write a ledger row
-- even if one were attached to their id.
-- ---------------------------------------------------------------------------

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'expenses',
    'dues_assessments',
    'dues_payments',
    'dues_player_responses',
    'sheet_dues_accounts',
    'sheet_dues_charges',
    'sheet_ledger_rows',
    'member_dues_memo',
    'splitwise_balances',
    'splitwise_expenses',
    'splitwise_shares',
    'splitwise_debts',
    'splitwise_membership'
  ]
  loop
    execute format('drop policy if exists club_member_no_ledger on public.%I', v_table);
    execute format(
      'create policy club_member_no_ledger on public.%I as restrictive for all to authenticated using (not (select private.is_supporter())) with check (not (select private.is_supporter()))',
      v_table
    );
  end loop;
end
$$;

comment on policy club_member_no_ledger on public.dues_assessments is
  'Club members cannot read or write anyone''s dues, including a row that points at them.';

-- ---------------------------------------------------------------------------
-- Polls. A club member votes once, as themselves. They cannot vote as a player.
-- ---------------------------------------------------------------------------

create or replace function private.guard_poll_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_option_poll uuid;
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.poll_id is distinct from old.poll_id then
    raise exception 'poll cannot change' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.voter_id is distinct from old.voter_id then
    raise exception 'player cannot change' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and not (select private.can_act_for(old.voter_id)) then
    raise exception 'not your vote' using errcode = '42501';
  end if;

  if new.voter_id is null then
    new.voter_id := v_actor;
  end if;
  if not (select private.can_act_for(new.voter_id)) then
    raise exception 'not your vote' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profiles as p
    where p.id = new.voter_id and p.is_player = true
  ) then
    if not exists (
      select 1
      from public.profiles as p
      where p.id = new.voter_id
        and p.id = v_actor
        and p.is_supporter
        and p.access_status = 'active'
    ) then
      raise exception 'votes are cast for a player' using errcode = '42501';
    end if;
  end if;

  new.acted_by := v_actor;
  new.voted_at := pg_catalog.now();

  if not (select private.poll_is_open(new.poll_id)) then
    raise exception 'poll is closed' using errcode = '42501';
  end if;

  select o.poll_id
    into v_option_poll
  from public.poll_options as o
  where o.id = new.option_id;

  if v_option_poll is distinct from new.poll_id then
    raise exception 'option does not belong to poll' using errcode = '23514';
  end if;

  return new;
end;
$$;

comment on function private.guard_poll_vote() is
  'A player or an approved guardian votes for that player. A club member votes once as themselves and cannot cast a player''s vote.';

-- ---------------------------------------------------------------------------
-- Feedback records the club-member kind instead of "player".
-- ---------------------------------------------------------------------------

alter table public.feedback drop constraint feedback_role_check;

alter table public.feedback
  add constraint feedback_role_check check (
    role is null or role in ('admin', 'captain', 'player', 'member')
  );

create or replace function private.stamp_feedback()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_name text;
  v_role text;
  v_supporter boolean;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select u.email
    into v_email
  from auth.users as u
  where u.id = (select auth.uid());

  select p.full_name, p.role, p.is_supporter
    into v_name, v_role, v_supporter
  from public.profiles as p
  where p.id = (select auth.uid());

  new.user_id := (select auth.uid());
  new.submitter_email := v_email;
  new.submitter_name := coalesce(
    nullif(pg_catalog.btrim(coalesce(v_name, '')), ''),
    split_part(coalesce(v_email, ''), '@', 1)
  );
  new.role := case when coalesce(v_supporter, false) then 'member' else coalesce(v_role, 'player') end;
  new.created_at := pg_catalog.now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Streams stay readable. A club member cannot queue a job.
-- ---------------------------------------------------------------------------

create or replace function public.request_stream_job(
  p_schedule_event_id uuid,
  p_action text,
  p_payload jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if coalesce((select private.is_active_member()), false) is not true then
    raise exception 'Sign in again, then try the stream.' using errcode = '42501';
  end if;
  if coalesce((select private.is_supporter()), false) then
    raise exception 'club members can watch, not run a stream' using errcode = '42501';
  end if;
  return private.request_stream_job(p_schedule_event_id, p_action, p_payload);
end;
$$;

comment on function public.request_stream_job(uuid, text, jsonb) is
  'Queues one stream job for an active player, parent, captain, or admin. Club members are refused. Pending access requests are refused.';
