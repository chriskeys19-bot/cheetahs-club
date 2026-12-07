-- Parents and guardians can act for a player.
--
-- One player has at most two people using the app: the player plus one
-- approved parent, or two approved parents when the player has no login
-- (a managed profile). That is the cap on approved non-self accounts.
-- A login counts as one of the two. Pending links do not count.
--
-- Do not apply this file until Ben is ready. The app keeps working without
-- it: parent actions explain that the table is not there yet.
--
-- The Cheetahs Club login is not a player. Dues name matching, player
-- search, and the dues roster skip that name and every parent-only account.
-- Managed profiles (no auth user) stay on the roster so sheet matching,
-- sides, schedules, and streams still see the child.
--
-- Authorization never reads user_metadata. can_act_for checks auth.uid().

alter table public.profiles
  add column is_player boolean not null default true,
  add column is_guardian boolean not null default false,
  add column managed boolean not null default false,
  add column player_code text;

comment on column public.profiles.is_player is
  'False for a parent-only account. Those accounts are not charged dues, are not added to Splitwise, and are not placed on a side.';

comment on column public.profiles.is_guardian is
  'True once this account has asked to act for a child, or staff marked them as a parent.';

comment on column public.profiles.managed is
  'True for a player profile with no auth login, created by an admin so a parent can be the only account.';

comment on column public.profiles.player_code is
  'Short code shown on a player profile. A parent can type it to request a link. Null for parent-only accounts.';

alter table public.profiles
  add constraint profiles_account_shape_check check (
    (is_player or is_guardian)
    and (not managed or (is_player and not is_guardian))
  );

alter table public.profiles
  add constraint profiles_player_code_shape check (
    player_code is null
    or player_code ~ '^[A-HJ-NP-Z2-9]{6}$'
  );

create unique index profiles_player_code_key
  on public.profiles (player_code)
  where player_code is not null;

create index profiles_player_name_idx
  on public.profiles (lower(full_name))
  where is_player;

-- Managed players have no auth.users row. Login profiles still disappear
-- when the auth user is deleted, via the trigger below.
do $$
declare
  v_name text;
begin
  select c.conname
    into v_name
  from pg_catalog.pg_constraint as c
  where c.conrelid = 'public.profiles'::regclass
    and c.contype = 'f'
    and pg_catalog.pg_get_constraintdef(c.oid) ilike '%auth.users%';
  if v_name is not null then
    execute format('alter table public.profiles drop constraint %I', v_name);
  end if;
end $$;

create or replace function private.mint_player_code()
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  code text;
  attempt integer := 0;
  i integer;
  roll integer;
begin
  loop
    attempt := attempt + 1;
    code := '';
    for i in 1..6 loop
      roll := 1 + floor(pg_catalog.random() * pg_catalog.length(alphabet))::integer;
      code := code || pg_catalog.substr(alphabet, roll, 1);
    end loop;
    exit when not exists (
      select 1 from public.profiles as p where p.player_code = code
    );
    if attempt > 30 then
      raise exception 'could not mint a player code' using errcode = '55000';
    end if;
  end loop;
  return code;
end;
$$;

revoke all on function private.mint_player_code() from public;
revoke all on function private.mint_player_code() from anon;
revoke all on function private.mint_player_code() from authenticated;
grant execute on function private.mint_player_code() to service_role;

create or replace function private.stamp_player_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_player then
    if new.player_code is null or pg_catalog.btrim(new.player_code) = '' then
      new.player_code := private.mint_player_code();
    else
      new.player_code := upper(pg_catalog.btrim(new.player_code));
    end if;
  else
    new.player_code := null;
  end if;
  return new;
end;
$$;

revoke all on function private.stamp_player_code() from public;
revoke all on function private.stamp_player_code() from anon;
revoke all on function private.stamp_player_code() from authenticated;
grant execute on function private.stamp_player_code() to service_role;

drop trigger if exists profiles_player_code on public.profiles;
create trigger profiles_player_code
  before insert or update of is_player, player_code on public.profiles
  for each row
  execute function private.stamp_player_code();

do $$
declare
  v_id uuid;
begin
  for v_id in
    select p.id
    from public.profiles as p
    where p.is_player
      and p.player_code is null
      and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
  loop
    update public.profiles
      set player_code = private.mint_player_code()
    where id = v_id
      and player_code is null;
  end loop;
end $$;

create or replace function private.delete_login_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.profiles
  where id = old.id
    and managed = false;
  return old;
end;
$$;

comment on function private.delete_login_profile() is
  'Removes the club profile when its auth user is deleted. Managed players have no auth user, so this does not touch them.';

revoke all on function private.delete_login_profile() from public;
revoke all on function private.delete_login_profile() from anon;
revoke all on function private.delete_login_profile() from authenticated;
grant execute on function private.delete_login_profile() to supabase_auth_admin;
grant execute on function private.delete_login_profile() to service_role;

drop trigger if exists on_auth_user_deleted on auth.users;
create trigger on_auth_user_deleted
  after delete on auth.users
  for each row
  execute function private.delete_login_profile();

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
    raise exception 'parent-only accounts are not on a playing side' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.reject_parent_only_side() from public;
revoke all on function private.reject_parent_only_side() from anon;
revoke all on function private.reject_parent_only_side() from authenticated;
grant execute on function private.reject_parent_only_side() to service_role;

drop trigger if exists team_members_reject_parent_only on public.team_members;
create trigger team_members_reject_parent_only
  before insert on public.team_members
  for each row
  execute function private.reject_parent_only_side();

create or replace function private.guard_parent_only_captain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'captain' and new.is_player = false then
    raise exception 'parent-only accounts cannot be captains' using errcode = '42501';
  end if;
  if new.role = 'admin' and new.is_player = false and old.is_player = true then
    raise exception 'an admin stays on the player list' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function private.guard_parent_only_captain() from public;
revoke all on function private.guard_parent_only_captain() from anon;
revoke all on function private.guard_parent_only_captain() from authenticated;
grant execute on function private.guard_parent_only_captain() to service_role;

drop trigger if exists profiles_guard_parent_captain on public.profiles;
create trigger profiles_guard_parent_captain
  before update of role, is_player on public.profiles
  for each row
  execute function private.guard_parent_only_captain();

-- ---------------------------------------------------------------------------
-- Links
-- ---------------------------------------------------------------------------

create table public.guardian_links (
  id uuid primary key default gen_random_uuid(),
  guardian_profile_id uuid not null references public.profiles (id) on delete cascade,
  player_profile_id uuid not null references public.profiles (id) on delete cascade,
  relationship text not null default 'parent',
  status text not null default 'pending',
  requested_at timestamptz not null default now(),
  approved_by uuid references public.profiles (id) on delete set null,
  approved_at timestamptz,
  constraint guardian_links_pair_unique unique (guardian_profile_id, player_profile_id),
  constraint guardian_links_not_self check (guardian_profile_id <> player_profile_id),
  constraint guardian_links_relationship_check check (relationship in ('parent', 'guardian')),
  constraint guardian_links_status_check check (status in ('pending', 'approved', 'rejected')),
  constraint guardian_links_approved_shape check (
    (status = 'approved' and approved_by is not null and approved_at is not null)
    or (status <> 'approved' and approved_by is null and approved_at is null)
  )
);

comment on table public.guardian_links is
  'A parent or guardian account linked to a player. Pending until a captain of that player''s side, or an admin, approves it. Staff-created links are inserted already approved.';

create index guardian_links_player_idx
  on public.guardian_links (player_profile_id, status);

create index guardian_links_guardian_idx
  on public.guardian_links (guardian_profile_id, status);

create index guardian_links_approved_by_idx
  on public.guardian_links (approved_by);

create or replace function private.approved_people_for_player(p_player uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select
    coalesce((
      select count(*)::integer
      from public.guardian_links as g
      where g.player_profile_id = p_player
        and g.status = 'approved'
        and g.guardian_profile_id <> g.player_profile_id
    ), 0)
    + case
        when exists (
          select 1
          from public.profiles as p
          where p.id = p_player
            and p.managed = false
            and p.is_player = true
        ) then 1
        else 0
      end;
$$;

comment on function private.approved_people_for_player(uuid) is
  'How many people can use the app for this player: the player''s own login, when they have one, plus approved guardians.';

revoke all on function private.approved_people_for_player(uuid) from public;
revoke all on function private.approved_people_for_player(uuid) from anon;
revoke all on function private.approved_people_for_player(uuid) from authenticated;

create or replace function private.enforce_guardian_cap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_people integer;
begin
  -- Serialize approvals for one player so two captains cannot both pass the cap.
  perform 1
  from public.profiles as p
  where p.id = new.player_profile_id
  for update;

  if new.guardian_profile_id = new.player_profile_id then
    raise exception 'a player cannot be their own parent' using errcode = '23514';
  end if;
  if not exists (
    select 1
    from public.profiles as p
    where p.id = new.player_profile_id
      and p.is_player = true
      and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
  ) then
    raise exception 'that profile is not a player' using errcode = '23514';
  end if;
  if exists (
    select 1
    from public.profiles as p
    where p.id = new.guardian_profile_id
      and p.managed = true
  ) then
    raise exception 'a managed player cannot be a parent account' using errcode = '23514';
  end if;
  if new.status = 'approved' then
    v_people := private.approved_people_for_player(new.player_profile_id);
    if tg_op = 'INSERT' or old.status is distinct from 'approved' then
      v_people := v_people + 1;
    end if;
    if v_people > 2 then
      raise exception 'a player can have at most two people using the app' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.enforce_guardian_cap() from public;
revoke all on function private.enforce_guardian_cap() from anon;
revoke all on function private.enforce_guardian_cap() from authenticated;
grant execute on function private.enforce_guardian_cap() to service_role;

drop trigger if exists guardian_links_cap on public.guardian_links;
create trigger guardian_links_cap
  before insert or update of status, guardian_profile_id, player_profile_id
  on public.guardian_links
  for each row
  execute function private.enforce_guardian_cap();

create or replace function private.can_act_for(player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and player_id is not null
    and (
      (select auth.uid()) = player_id
      or exists (
        select 1
        from public.guardian_links as g
        where g.player_profile_id = player_id
          and g.guardian_profile_id = (select auth.uid())
          and g.status = 'approved'
      )
    );
$$;

comment on function private.can_act_for(uuid) is
  'True when the signed-in user is that player or an approved guardian. Used by row level security.';

revoke all on function private.can_act_for(uuid) from public;
revoke all on function private.can_act_for(uuid) from anon;
grant execute on function private.can_act_for(uuid) to authenticated;
grant execute on function private.can_act_for(uuid) to service_role;

create or replace function public.can_act_for(player_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.can_act_for(player_id);
$$;

comment on function public.can_act_for(uuid) is
  'True when auth.uid() is that player or an approved guardian. Security definer so policies can read guardian_links without a recursive policy.';

revoke all on function public.can_act_for(uuid) from public;
revoke all on function public.can_act_for(uuid) from anon;
grant execute on function public.can_act_for(uuid) to authenticated;
grant execute on function public.can_act_for(uuid) to service_role;

create or replace function private.staff_manages_player(p_player uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.is_active_member())
    and (
      (select private.current_role()) = 'admin'
      or (
        (select private.current_role()) = 'captain'
        and exists (
          select 1
          from public.team_members as mine
          join public.team_members as theirs
            on theirs.team_id = mine.team_id
          where mine.profile_id = (select auth.uid())
            and theirs.profile_id = p_player
        )
      )
    );
$$;

comment on function private.staff_manages_player(uuid) is
  'Admins can act for any player. Captains only for a player who shares one of their sides.';

revoke all on function private.staff_manages_player(uuid) from public;
revoke all on function private.staff_manages_player(uuid) from anon;
grant execute on function private.staff_manages_player(uuid) to authenticated;
grant execute on function private.staff_manages_player(uuid) to service_role;

create or replace function private.clean_relationship(p_value text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case lower(pg_catalog.btrim(coalesce(p_value, '')))
    when 'guardian' then 'guardian'
    else 'parent'
  end;
$$;

revoke all on function private.clean_relationship(text) from public;
revoke all on function private.clean_relationship(text) from anon;
revoke all on function private.clean_relationship(text) from authenticated;

-- ---------------------------------------------------------------------------
-- Signup and self-service
-- ---------------------------------------------------------------------------

create or replace function public.guardian_features_ready()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select true;
$$;

comment on function public.guardian_features_ready() is
  'Returns true once this migration is applied. The app treats a missing function as parent features not ready yet.';

revoke all on function public.guardian_features_ready() from public;
grant execute on function public.guardian_features_ready() to anon;
grant execute on function public.guardian_features_ready() to authenticated;
grant execute on function public.guardian_features_ready() to service_role;

create or replace function private.search_players(p_query text, p_scoped boolean)
returns table (id uuid, full_name text, team_names text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_raw text := pg_catalog.btrim(coalesce(p_query, ''));
  v_name text;
  v_code text;
  v_role text := (select private.current_role());
begin
  if (select auth.uid()) is null and coalesce((select auth.role()), '') is distinct from 'anon' then
    return;
  end if;
  v_name := replace(replace(replace(lower(v_raw), '\', ''), '%', ''), '_', '');
  v_code := upper(pg_catalog.regexp_replace(v_raw, '[^A-Za-z0-9]', '', 'g'));
  if pg_catalog.char_length(v_name) < 2 and pg_catalog.char_length(v_code) <> 6 then
    return;
  end if;

  return query
  select
    p.id,
    p.full_name,
    coalesce(
      array_agg(t.name order by t.slug) filter (where t.name is not null),
      '{}'::text[]
    )
  from public.profiles as p
  left join public.team_members as tm on tm.profile_id = p.id
  left join public.teams as t on t.id = tm.team_id
  where p.is_player = true
    and p.access_status = 'active'
    and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
    and (p.id is distinct from (select auth.uid()))
    and (
      (pg_catalog.char_length(v_name) >= 2 and lower(coalesce(p.full_name, '')) like '%' || v_name || '%')
      or (pg_catalog.char_length(v_code) = 6 and p.player_code = v_code)
    )
    and (
      p_scoped is not true
      or v_role = 'admin'
      or (
        v_role = 'captain'
        and exists (
          select 1
          from public.team_members as mine
          join public.team_members as theirs
            on theirs.team_id = mine.team_id
          where mine.profile_id = (select auth.uid())
            and theirs.profile_id = p.id
        )
      )
    )
  group by p.id, p.full_name
  order by lower(coalesce(p.full_name, ''))
  limit 8;
end;
$$;

revoke all on function private.search_players(text, boolean) from public;
revoke all on function private.search_players(text, boolean) from anon;
revoke all on function private.search_players(text, boolean) from authenticated;
grant execute on function private.search_players(text, boolean) to service_role;

create or replace function public.search_players_for_signup(p_query text)
returns table (id uuid, full_name text, team_names text[])
language sql
stable
security definer
set search_path = ''
as $$
  select found.id, found.full_name, found.team_names
  from private.search_players(p_query, false) as found;
$$;

comment on function public.search_players_for_signup(text) is
  'Name or player-code search for the public sign-up form. Returns id and name only, at most eight active players. Does not return email or the code.';

revoke all on function public.search_players_for_signup(text) from public;
grant execute on function public.search_players_for_signup(text) to anon;
grant execute on function public.search_players_for_signup(text) to authenticated;
grant execute on function public.search_players_for_signup(text) to service_role;

create or replace function public.search_players_to_link(p_query text, p_scoped boolean default false)
returns table (id uuid, full_name text, team_names text[])
language sql
stable
security definer
set search_path = ''
as $$
  select found.id, found.full_name, found.team_names
  from private.search_players(p_query, coalesce(p_scoped, false)) as found
  where (select auth.uid()) is not null
    and (select private.is_active_member());
$$;

comment on function public.search_players_to_link(text, boolean) is
  'Active members search players by name or code. Captains pass p_scoped true to limit the list to their own sides. Admins see every player, including managed profiles.';

revoke all on function public.search_players_to_link(text, boolean) from public;
revoke all on function public.search_players_to_link(text, boolean) from anon;
grant execute on function public.search_players_to_link(text, boolean) to authenticated;
grant execute on function public.search_players_to_link(text, boolean) to service_role;

create or replace function private.upsert_guardian_link(
  p_guardian uuid,
  p_player uuid,
  p_relationship text,
  p_status text,
  p_approver uuid
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_status text;
  v_relationship text := private.clean_relationship(p_relationship);
begin
  if p_status not in ('pending', 'approved', 'rejected') then
    raise exception 'unknown link status' using errcode = '23514';
  end if;

  select g.id, g.status
    into v_id, v_status
  from public.guardian_links as g
  where g.guardian_profile_id = p_guardian
    and g.player_profile_id = p_player
  for update;

  if v_id is null then
    insert into public.guardian_links (
      guardian_profile_id,
      player_profile_id,
      relationship,
      status,
      approved_by,
      approved_at
    )
    values (
      p_guardian,
      p_player,
      v_relationship,
      p_status,
      case when p_status = 'approved' then p_approver else null end,
      case when p_status = 'approved' then pg_catalog.now() else null end
    )
    returning id into v_id;
    return v_id;
  end if;

  -- An approved link stays approved unless staff approve it again to change
  -- the relationship. A rejected link can be asked for again.
  if v_status = 'approved' and p_status is distinct from 'approved' then
    return v_id;
  end if;

  update public.guardian_links as g
    set relationship = v_relationship,
        status = p_status,
        requested_at = case
          when v_status = 'rejected' and p_status = 'pending' then pg_catalog.now()
          else g.requested_at
        end,
        approved_by = case when p_status = 'approved' then p_approver else null end,
        approved_at = case when p_status = 'approved' then pg_catalog.now() else null end
  where g.id = v_id;

  return v_id;
end;
$$;

revoke all on function private.upsert_guardian_link(uuid, uuid, text, text, uuid) from public;
revoke all on function private.upsert_guardian_link(uuid, uuid, text, text, uuid) from anon;
revoke all on function private.upsert_guardian_link(uuid, uuid, text, text, uuid) from authenticated;
grant execute on function private.upsert_guardian_link(uuid, uuid, text, text, uuid) to service_role;

create or replace function private.register_parent_signup(p_user_id uuid, p_links jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_player uuid;
  v_code text;
  v_count integer := 0;
  v_names text[] := '{}'::text[];
  v_teams uuid[] := '{}'::uuid[];
  v_name text;
begin
  if coalesce((select auth.role()), '') is distinct from 'service_role' then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_user_id is null or not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'account is not waiting for access' using errcode = '42501';
  end if;
  if p_links is null or jsonb_typeof(p_links) is distinct from 'array' or jsonb_array_length(p_links) < 1 then
    raise exception 'choose a player' using errcode = '22023';
  end if;
  if jsonb_array_length(p_links) > 8 then
    raise exception 'too many players' using errcode = '22023';
  end if;

  update public.profiles
    set is_player = false,
        is_guardian = true,
        managed = false
  where id = p_user_id;

  for v_item in select jsonb_array_elements(p_links)
  loop
    v_count := v_count + 1;
    v_player := null;
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'choose a player' using errcode = '22023';
    end if;
    if v_item ? 'player_id' and nullif(v_item->>'player_id', '') is not null then
      begin
        v_player := (v_item->>'player_id')::uuid;
      exception
        when invalid_text_representation then
          raise exception 'choose a player' using errcode = '22023';
      end;
    end if;
    v_code := upper(pg_catalog.regexp_replace(coalesce(v_item->>'code', ''), '[^A-Za-z0-9]', '', 'g'));
    if v_player is null and pg_catalog.char_length(v_code) = 6 then
      select p.id into v_player
      from public.profiles as p
      where p.player_code = v_code
        and p.is_player = true
        and p.access_status = 'active';
    end if;
    if v_player is null or v_player = p_user_id then
      raise exception 'choose a player' using errcode = '22023';
    end if;
    if not exists (
      select 1
      from public.profiles as p
      where p.id = v_player
        and p.is_player = true
        and p.access_status = 'active'
        and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
    ) then
      raise exception 'choose a player' using errcode = '22023';
    end if;

    perform private.upsert_guardian_link(
      p_user_id,
      v_player,
      coalesce(v_item->>'relationship', 'parent'),
      'pending',
      null
    );

    select p.full_name into v_name from public.profiles as p where p.id = v_player;
    if v_name is not null and not (v_name = any (v_names)) then
      v_names := v_names || v_name;
    end if;
    v_teams := v_teams || coalesce((
      select array_agg(tm.team_id)
      from public.team_members as tm
      where tm.profile_id = v_player
    ), '{}'::uuid[]);
  end loop;

  return jsonb_build_object(
    'team_ids', to_jsonb(coalesce((
      select array_agg(distinct team_id)
      from unnest(v_teams) as requested (team_id)
      where team_id is not null
    ), '{}'::uuid[])),
    'player_names', to_jsonb(v_names)
  );
end;
$$;

comment on function private.register_parent_signup(uuid, jsonb) is
  'Service role marks a new account parent-only and files pending links. Returns the children''s sides so the right captain sees the access request.';

revoke all on function private.register_parent_signup(uuid, jsonb) from public;
revoke all on function private.register_parent_signup(uuid, jsonb) from anon;
revoke all on function private.register_parent_signup(uuid, jsonb) from authenticated;
grant execute on function private.register_parent_signup(uuid, jsonb) to service_role;

create or replace function public.register_parent_signup(p_user_id uuid, p_links jsonb)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.register_parent_signup(p_user_id, p_links);
$$;

revoke all on function public.register_parent_signup(uuid, jsonb) from public;
revoke all on function public.register_parent_signup(uuid, jsonb) from anon;
revoke all on function public.register_parent_signup(uuid, jsonb) from authenticated;
grant execute on function public.register_parent_signup(uuid, jsonb) to service_role;

create or replace function public.request_guardian_link(p_player_id uuid, p_relationship text default 'parent')
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null or coalesce((select private.is_active_member()), false) is not true then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if exists (select 1 from public.profiles as p where p.id = v_uid and p.managed = true) then
    raise exception 'a managed player cannot be a parent account' using errcode = '42501';
  end if;

  update public.profiles
    set is_guardian = true
  where id = v_uid;

  v_id := private.upsert_guardian_link(v_uid, p_player_id, p_relationship, 'pending', null);
  if v_id is null then
    raise exception 'that link could not be saved' using errcode = '55000';
  end if;
  return v_id;
end;
$$;

comment on function public.request_guardian_link(uuid, text) is
  'The signed-in member asks to act for a player. The link stays pending. Their own player flag is left as it is.';

-- A new parent signs up through the existing access-request function, then
-- claims the parent role with their own session. That still works if the
-- edge function has not been redeployed yet. An account that is already on
-- a side keeps the player flag.
create or replace function public.claim_parent_signup(p_links jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_item jsonb;
  v_player uuid;
  v_code text;
  v_count integer := 0;
  v_on_side boolean;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  if p_links is null or jsonb_typeof(p_links) is distinct from 'array' or jsonb_array_length(p_links) < 1 then
    raise exception 'choose a player' using errcode = '22023';
  end if;
  if jsonb_array_length(p_links) > 8 then
    raise exception 'too many players' using errcode = '22023';
  end if;

  select exists (select 1 from public.team_members as tm where tm.profile_id = v_uid)
    into v_on_side;

  update public.profiles as p
    set is_guardian = true,
        is_player = case
          when p.access_status = 'pending' and not v_on_side then false
          else p.is_player
        end
  where p.id = v_uid;

  for v_item in select jsonb_array_elements(p_links)
  loop
    v_count := v_count + 1;
    v_player := null;
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'choose a player' using errcode = '22023';
    end if;
    if nullif(v_item->>'player_id', '') is not null then
      begin
        v_player := (v_item->>'player_id')::uuid;
      exception
        when invalid_text_representation then
          raise exception 'choose a player' using errcode = '22023';
      end;
    end if;
    v_code := upper(pg_catalog.regexp_replace(coalesce(v_item->>'code', ''), '[^A-Za-z0-9]', '', 'g'));
    if v_player is null and pg_catalog.char_length(v_code) = 6 then
      select p.id into v_player
      from public.profiles as p
      where p.player_code = v_code
        and p.is_player = true
        and p.access_status = 'active';
    end if;
    if v_player is null or v_player = v_uid then
      raise exception 'choose a player' using errcode = '22023';
    end if;
    perform private.upsert_guardian_link(
      v_uid,
      v_player,
      coalesce(v_item->>'relationship', 'parent'),
      'pending',
      null
    );
  end loop;

  return public.my_guardian_overview();
end;
$$;

comment on function public.claim_parent_signup(jsonb) is
  'The signed-in person files the players they named at sign-up. A still-pending account with no side becomes parent-only. An existing player keeps that flag.';

revoke all on function public.claim_parent_signup(jsonb) from public;
revoke all on function public.claim_parent_signup(jsonb) from anon;
grant execute on function public.claim_parent_signup(jsonb) to authenticated;
grant execute on function public.claim_parent_signup(jsonb) to service_role;

revoke all on function public.request_guardian_link(uuid, text) from public;
revoke all on function public.request_guardian_link(uuid, text) from anon;
grant execute on function public.request_guardian_link(uuid, text) to authenticated;
grant execute on function public.request_guardian_link(uuid, text) to service_role;

create or replace function public.my_guardian_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_profile public.profiles%rowtype;
begin
  if v_uid is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;
  select * into v_profile from public.profiles as p where p.id = v_uid;
  if v_profile.id is null then
    return jsonb_build_object('ready', false);
  end if;

  return jsonb_build_object(
    'ready', true,
    'is_player', v_profile.is_player,
    'is_guardian', v_profile.is_guardian,
    'managed', v_profile.managed,
    'player_code', case when v_profile.is_player then v_profile.player_code else null end,
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'player_id', g.player_profile_id,
        'player_name', child.full_name,
        'relationship', g.relationship,
        'status', g.status,
        'requested_at', g.requested_at,
        'team_ids', coalesce((
          select jsonb_agg(tm.team_id)
          from public.team_members as tm
          where tm.profile_id = child.id
        ), '[]'::jsonb),
        'team_names', coalesce((
          select jsonb_agg(t.name order by t.slug)
          from public.team_members as tm
          join public.teams as t on t.id = tm.team_id
          where tm.profile_id = child.id
        ), '[]'::jsonb)
      ) order by child.full_name)
      from public.guardian_links as g
      join public.profiles as child on child.id = g.player_profile_id
      where g.guardian_profile_id = v_uid
    ), '[]'::jsonb),
    'wards', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', child.id,
        'full_name', child.full_name,
        'team_ids', coalesce((
          select jsonb_agg(tm.team_id)
          from public.team_members as tm
          where tm.profile_id = child.id
        ), '[]'::jsonb)
      ) order by child.full_name)
      from public.guardian_links as g
      join public.profiles as child on child.id = g.player_profile_id
      where g.guardian_profile_id = v_uid
        and g.status = 'approved'
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.my_guardian_overview() is
  'The signed-in member''s player code, parent links, and approved children. Pending accounts can read their own links.';

revoke all on function public.my_guardian_overview() from public;
revoke all on function public.my_guardian_overview() from anon;
grant execute on function public.my_guardian_overview() to authenticated;
grant execute on function public.my_guardian_overview() to service_role;

-- ---------------------------------------------------------------------------
-- Staff
-- ---------------------------------------------------------------------------

create or replace function public.staff_link_guardian(
  p_guardian_id uuid,
  p_player_id uuid,
  p_relationship text default 'parent',
  p_remove_player boolean default false
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_guardian public.profiles%rowtype;
begin
  if v_uid is null or not (select private.staff_manages_player(p_player_id)) then
    raise exception 'captains can only link players on their own sides' using errcode = '42501';
  end if;
  if p_guardian_id = p_player_id then
    raise exception 'a player cannot be their own parent' using errcode = '23514';
  end if;

  select * into v_guardian from public.profiles where id = p_guardian_id;
  if v_guardian.id is null or v_guardian.managed or v_guardian.access_status is distinct from 'active' then
    raise exception 'choose a member with a login' using errcode = '22023';
  end if;
  if coalesce(p_remove_player, false) and v_guardian.role = 'captain' then
    raise exception 'a captain stays on the player list' using errcode = '42501';
  end if;
  if coalesce(p_remove_player, false) and v_guardian.role = 'admin' then
    raise exception 'an admin stays on the player list' using errcode = '42501';
  end if;

  update public.profiles
    set is_guardian = true,
        is_player = case when coalesce(p_remove_player, false) then false else is_player end
  where id = p_guardian_id;

  if coalesce(p_remove_player, false) then
    delete from public.team_members where profile_id = p_guardian_id;
  end if;

  v_id := private.upsert_guardian_link(
    p_guardian_id,
    p_player_id,
    p_relationship,
    'approved',
    v_uid
  );
  return v_id;
end;
$$;

comment on function public.staff_link_guardian(uuid, uuid, text, boolean) is
  'Admin, or a captain of the player''s side, links an existing member as that player''s parent. The link is approved immediately. p_remove_player defaults to false and drops a player-only flag, sides, dues, and Splitwise for that member.';

revoke all on function public.staff_link_guardian(uuid, uuid, text, boolean) from public;
revoke all on function public.staff_link_guardian(uuid, uuid, text, boolean) from anon;
grant execute on function public.staff_link_guardian(uuid, uuid, text, boolean) to authenticated;
grant execute on function public.staff_link_guardian(uuid, uuid, text, boolean) to service_role;

create or replace function public.decide_guardian_link(p_link_id uuid, p_approve boolean)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_link public.guardian_links%rowtype;
begin
  select * into v_link from public.guardian_links where id = p_link_id for update;
  if v_link.id is null then
    raise exception 'link not found' using errcode = 'P0002';
  end if;
  if v_link.status is distinct from 'pending' then
    raise exception 'that link was already decided' using errcode = '42501';
  end if;
  if v_uid is null or not (select private.staff_manages_player(v_link.player_profile_id)) then
    raise exception 'captains can only approve links for their own sides' using errcode = '42501';
  end if;
  if v_link.guardian_profile_id = v_uid then
    raise exception 'you cannot decide your own link' using errcode = '42501';
  end if;

  if coalesce(p_approve, false) then
    update public.profiles
      set is_guardian = true
    where id = v_link.guardian_profile_id;
    update public.guardian_links
      set status = 'approved',
          approved_by = v_uid,
          approved_at = pg_catalog.now()
    where id = v_link.id;
  else
    update public.guardian_links
      set status = 'rejected',
          approved_by = null,
          approved_at = null
    where id = v_link.id;
  end if;
  return v_link.id;
end;
$$;

comment on function public.decide_guardian_link(uuid, boolean) is
  'Approve or reject a pending parent link. Captains only for a player on a side they belong to. Admins for any player.';

revoke all on function public.decide_guardian_link(uuid, boolean) from public;
revoke all on function public.decide_guardian_link(uuid, boolean) from anon;
grant execute on function public.decide_guardian_link(uuid, boolean) to authenticated;
grant execute on function public.decide_guardian_link(uuid, boolean) to service_role;

create or replace function public.unlink_guardian(p_link_id uuid)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_link public.guardian_links%rowtype;
begin
  select * into v_link from public.guardian_links where id = p_link_id;
  if v_link.id is null then
    raise exception 'link not found' using errcode = 'P0002';
  end if;
  if not (select private.staff_manages_player(v_link.player_profile_id)) then
    raise exception 'captains can only unlink players on their own sides' using errcode = '42501';
  end if;
  delete from public.guardian_links where id = v_link.id;
  return v_link.id;
end;
$$;

comment on function public.unlink_guardian(uuid) is
  'Admin, or a captain of the player''s side, removes a parent link. It does not put the parent back on a side.';

revoke all on function public.unlink_guardian(uuid) from public;
revoke all on function public.unlink_guardian(uuid) from anon;
grant execute on function public.unlink_guardian(uuid) to authenticated;
grant execute on function public.unlink_guardian(uuid) to service_role;

create or replace function public.create_managed_player(p_full_name text, p_team_ids uuid[] default '{}')
returns table (id uuid, full_name text, player_code text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_name text := nullif(pg_catalog.btrim(coalesce(p_full_name, '')), '');
  v_id uuid := gen_random_uuid();
  v_code text;
  v_ids uuid[];
begin
  if (select auth.uid()) is null or (select private.current_role()) is distinct from 'admin' then
    raise exception 'admin role required' using errcode = '42501';
  end if;
  if coalesce((select private.is_active_member()), false) is not true then
    raise exception 'admin role required' using errcode = '42501';
  end if;
  if v_name is null or pg_catalog.char_length(v_name) > 80 then
    raise exception 'enter the player name' using errcode = '22023';
  end if;
  if lower(v_name) = 'cheetahs club' then
    raise exception 'that name is the club login, not a player' using errcode = '22023';
  end if;

  select coalesce(array_agg(distinct t.id), '{}'::uuid[])
    into v_ids
  from public.teams as t
  where t.id = any (coalesce(p_team_ids, '{}'::uuid[]));

  insert into public.profiles (id, full_name, role, access_status, is_player, is_guardian, managed)
  values (v_id, v_name, 'player', 'active', true, false, true)
  returning profiles.player_code into v_code;

  if cardinality(v_ids) > 0 then
    insert into public.team_members (team_id, profile_id)
    select team_id, v_id
    from unnest(v_ids) as requested (team_id);
  end if;

  return query
  select v_id, v_name, v_code;
end;
$$;

comment on function public.create_managed_player(text, uuid[]) is
  'An admin creates a player with no email and no login, and can place them on sides. A parent account can then be their only login.';

revoke all on function public.create_managed_player(text, uuid[]) from public;
revoke all on function public.create_managed_player(text, uuid[]) from anon;
grant execute on function public.create_managed_player(text, uuid[]) to authenticated;
grant execute on function public.create_managed_player(text, uuid[]) to service_role;

create or replace function public.search_members_for_guardian(p_query text)
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  is_player boolean,
  is_guardian boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text := replace(replace(replace(lower(pg_catalog.btrim(coalesce(p_query, ''))), '\', ''), '%', ''), '_', '');
  v_admin boolean := (select private.current_role()) = 'admin';
begin
  if (select auth.uid()) is null
    or (select private.current_role()) not in ('admin', 'captain')
    or coalesce((select private.is_active_member()), false) is not true
  then
    raise exception 'staff role required' using errcode = '42501';
  end if;
  if pg_catalog.char_length(v_name) < 2 then
    return;
  end if;

  return query
  select
    p.id,
    p.full_name,
    case when v_admin then u.email::text else null end,
    p.role,
    p.is_player,
    p.is_guardian
  from public.profiles as p
  left join auth.users as u on u.id = p.id
  where p.managed = false
    and p.access_status = 'active'
    and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
    and (
      lower(coalesce(p.full_name, '')) like '%' || v_name || '%'
      or (v_admin and lower(coalesce(u.email::text, '')) like '%' || v_name || '%')
    )
  order by lower(coalesce(p.full_name, ''))
  limit 8;
end;
$$;

comment on function public.search_members_for_guardian(text) is
  'Staff search existing logins to mark as a parent. Captains see names only. Admins also see email. Managed players are not in this list.';

revoke all on function public.search_members_for_guardian(text) from public;
revoke all on function public.search_members_for_guardian(text) from anon;
grant execute on function public.search_members_for_guardian(text) to authenticated;
grant execute on function public.search_members_for_guardian(text) to service_role;

create or replace function public.guardian_desk()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null
    or (select private.current_role()) not in ('admin', 'captain')
    or coalesce((select private.is_active_member()), false) is not true
  then
    raise exception 'staff role required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'pending', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'guardian_id', g.guardian_profile_id,
        'guardian_name', guardian.full_name,
        'player_id', g.player_profile_id,
        'player_name', child.full_name,
        'relationship', g.relationship,
        'requested_at', g.requested_at,
        'player_teams', coalesce((
          select jsonb_agg(t.name order by t.slug)
          from public.team_members as tm
          join public.teams as t on t.id = tm.team_id
          where tm.profile_id = child.id
        ), '[]'::jsonb)
      ) order by g.requested_at)
      from public.guardian_links as g
      join public.profiles as guardian on guardian.id = g.guardian_profile_id
      join public.profiles as child on child.id = g.player_profile_id
      where g.status = 'pending'
        and private.staff_manages_player(g.player_profile_id)
    ), '[]'::jsonb),
    'links', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', g.id,
        'guardian_id', g.guardian_profile_id,
        'guardian_name', guardian.full_name,
        'player_id', g.player_profile_id,
        'player_name', child.full_name,
        'relationship', g.relationship,
        'status', g.status,
        'player_code', child.player_code
      ) order by child.full_name, guardian.full_name)
      from public.guardian_links as g
      join public.profiles as guardian on guardian.id = g.guardian_profile_id
      join public.profiles as child on child.id = g.player_profile_id
      where g.status = 'approved'
        and private.staff_manages_player(g.player_profile_id)
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.guardian_desk() is
  'Pending and approved parent links a captain or admin can act on. Captains only receive players on their sides.';

revoke all on function public.guardian_desk() from public;
revoke all on function public.guardian_desk() from anon;
grant execute on function public.guardian_desk() to authenticated;
grant execute on function public.guardian_desk() to service_role;

alter table public.guardian_links enable row level security;
alter table public.guardian_links force row level security;

revoke all on table public.guardian_links from public;
revoke all on table public.guardian_links from anon;
revoke all on table public.guardian_links from authenticated;
grant select on table public.guardian_links to authenticated;
grant select, insert, update, delete on table public.guardian_links to service_role;

create policy guardian_links_select on public.guardian_links
  for select
  to authenticated
  using (
    guardian_profile_id = (select auth.uid())
    or (select private.current_role()) = 'admin'
    or (
      (select private.current_role()) = 'captain'
      and (select private.staff_manages_player(player_profile_id))
    )
  );

comment on policy guardian_links_select on public.guardian_links is
  'A parent reads their own links, including while access is still pending. Captains read links for players on their sides. Admins read every link. Writes go through the functions above.';

-- Parents can read a child they act for, and the name of whoever answered
-- for that child.
create policy profiles_select_ward on public.profiles
  for select
  to authenticated
  using ((select public.can_act_for(id)));

comment on policy profiles_select_ward on public.profiles is
  'An approved guardian can read the child profile, including the player code.';

-- profiles_select_actor is created later in this file, after
-- dues_player_responses.acted_by and poll_votes.acted_by exist. Creating it
-- here fails on a fresh database because those columns are not there yet.
-- Prod applied this migration as version 20261205190545, with the policy
-- moved by hand. Do not re-run that version.

-- ---------------------------------------------------------------------------
-- Access approval does not put a parent-only account on a side.
-- Parent sign-up may have no side of its own; the children's sides are used
-- when they have any, and an admin can still approve a request with none.
-- ---------------------------------------------------------------------------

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
  v_parent_only boolean;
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

  if not exists (
    select 1
    from public.profiles as p
    where p.id = p_user_id
      and p.access_status = 'pending'
  ) then
    raise exception 'account is not waiting for access' using errcode = '42501';
  end if;

  select exists (
    select 1
    from public.profiles as p
    where p.id = p_user_id
      and p.is_player = false
      and p.is_guardian = true
  )
    into v_parent_only;

  if p_team_ids is null or cardinality(p_team_ids) < 1 then
    if not v_parent_only then
      raise exception 'choose a side' using errcode = '22023';
    end if;
    v_ids := '{}'::uuid[];
  else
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

  if p_team_id is null or not exists (select 1 from public.teams as t where t.id = p_team_id) then
    raise exception 'choose a side' using errcode = '22023';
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

  select coalesce(p.is_player, true)
    into v_player
  from public.profiles as p
  where p.id = v_user;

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

  if v_player then
    insert into public.team_members (team_id, profile_id)
    values (p_team_id, v_user)
    on conflict do nothing;
  end if;

  update public.access_requests as r
  set status = 'approved',
      decided_by = v_uid,
      decided_at = pg_catalog.now(),
      assigned_team_id = p_team_id,
      assigned_role = v_role
  where r.id = p_request_id
    and r.status = 'pending';

  return p_request_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rosters: parent-only accounts drop out. Managed players stay in.
-- The Cheetahs Club login is never a dues match.
-- ---------------------------------------------------------------------------

create or replace function private.dues_roster()
returns table (id uuid, full_name text, role text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.full_name, p.role
  from public.profiles as p
  where (select auth.uid()) is not null
    and (select private.is_staff())
    and p.is_player = true
    and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
  order by lower(coalesce(nullif(btrim(p.full_name), ''), p.id::text));
$$;

create or replace function private.list_team_roster()
returns table (
  id uuid,
  full_name text,
  email text,
  role text,
  team_ids uuid[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (select private.is_staff()) then
    raise exception 'staff role required' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    u.email::text,
    p.role,
    coalesce(
      array_agg(tm.team_id order by t.slug) filter (where tm.team_id is not null),
      '{}'::uuid[]
    ) as team_ids
  from public.profiles as p
  left join auth.users as u on u.id = p.id
  left join public.team_members as tm on tm.profile_id = p.id
  left join public.teams as t on t.id = tm.team_id
  where p.is_player = true
    and lower(pg_catalog.btrim(coalesce(p.full_name, ''))) is distinct from 'cheetahs club'
  group by p.id, p.full_name, u.email, p.role
  order by
    case p.role
      when 'admin' then 0
      when 'captain' then 1
      else 2
    end,
    lower(coalesce(nullif(pg_catalog.btrim(p.full_name), ''), u.email::text, p.id::text));
end;
$$;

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
  player_code text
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
  select p.id, p.full_name, u.email::text, p.role, p.is_player, p.is_guardian, p.managed, p.player_code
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
  player_code text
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
    members.player_code
  from private.list_club_members() as members;
$$;

comment on function public.list_club_members() is
  'Admin list, including managed players (email null) and the parent-only flag. Email is read from auth.users inside private.list_club_members().';

revoke all on function public.list_club_members() from public;
revoke all on function public.list_club_members() from anon;
grant execute on function public.list_club_members() to authenticated;
grant execute on function public.list_club_members() to service_role;

-- ---------------------------------------------------------------------------
-- Dues responses: a parent writes the child's row. acted_by is the login.
-- ---------------------------------------------------------------------------

alter table public.dues_player_responses
  add column acted_by uuid references public.profiles (id) on delete set null;

-- The existing stamp trigger rewrites profile_id to auth.uid() and rejects
-- the backfill when nobody is signed in. Turn it off for this update only.
alter table public.dues_player_responses disable trigger dues_player_responses_stamp;

update public.dues_player_responses
  set acted_by = profile_id
where acted_by is null;

alter table public.dues_player_responses enable trigger dues_player_responses_stamp;

create index dues_player_responses_acted_by_idx
  on public.dues_player_responses (acted_by);

comment on column public.dues_player_responses.acted_by is
  'The login that tapped Paid or Need clarification. The row still belongs to profile_id, the player.';

create or replace function private.stamp_dues_player_response()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_clean jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_kind text;
  v_label text;
  v_row text;
  v_date text;
  v_parsed date;
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    if (select private.current_role()) = 'admin' then
      return old;
    end if;
    if old.status is distinct from 'open'
      or not (select private.can_act_for(old.profile_id))
    then
      raise exception 'only an open response can be removed' using errcode = '42501';
    end if;
    return old;
  end if;

  if new.kind not in ('paid', 'clarification') then
    raise exception 'unknown dues response' using errcode = '23514';
  end if;
  if new.balance_cents is null
    or new.balance_cents < -100000000
    or new.balance_cents > 100000000
  then
    raise exception 'balance snapshot is out of range' using errcode = '23514';
  end if;

  new.note := nullif(pg_catalog.btrim(coalesce(new.note, '')), '');
  new.reply := nullif(pg_catalog.btrim(coalesce(new.reply, '')), '');
  if new.note is not null and pg_catalog.char_length(new.note) > 500 then
    raise exception 'note is too long' using errcode = '23514';
  end if;
  if new.reply is not null and pg_catalog.char_length(new.reply) > 500 then
    raise exception 'reply is too long' using errcode = '23514';
  end if;

  if new.covers is null or jsonb_typeof(new.covers) is distinct from 'array' then
    raise exception 'covers must be a list' using errcode = '23514';
  end if;
  if pg_catalog.octet_length(new.covers::text) > 12000 then
    raise exception 'covers is too long' using errcode = '23514';
  end if;

  for v_item in select jsonb_array_elements(new.covers)
  loop
    v_count := v_count + 1;
    if v_count > 40 then
      raise exception 'too many covered lines' using errcode = '23514';
    end if;
    if jsonb_typeof(v_item) is distinct from 'object' then
      raise exception 'covers must be a list' using errcode = '23514';
    end if;
    v_kind := lower(pg_catalog.btrim(coalesce(v_item->>'kind', '')));
    v_label := pg_catalog.btrim(coalesce(v_item->>'label', ''));
    if v_kind not in ('club_fee', 'umpiring', 'game') then
      raise exception 'unknown covered line' using errcode = '23514';
    end if;
    if pg_catalog.char_length(v_label) < 1 or pg_catalog.char_length(v_label) > 160 then
      raise exception 'covered line label is too long' using errcode = '23514';
    end if;
    v_row := null;
    if v_item ? 'sheet_row' and jsonb_typeof(v_item->'sheet_row') is distinct from 'null' then
      if jsonb_typeof(v_item->'sheet_row') is distinct from 'number'
        or (v_item->>'sheet_row') !~ '^[0-9]+$'
      then
        raise exception 'covered line row is not a number' using errcode = '23514';
      end if;
      v_row := v_item->>'sheet_row';
      if v_row::integer > 100000 then
        raise exception 'covered line row is not a number' using errcode = '23514';
      end if;
    end if;
    v_date := nullif(pg_catalog.btrim(coalesce(v_item->>'game_date', '')), '');
    if v_date is not null then
      if v_date !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'covered line date is not a date' using errcode = '23514';
      end if;
      begin
        v_parsed := v_date::date;
      exception
        when datetime_field_overflow or invalid_datetime_format or invalid_text_representation then
          raise exception 'covered line date is not a date' using errcode = '23514';
      end;
    end if;
    v_clean := v_clean || jsonb_build_array(
      jsonb_build_object(
        'kind', v_kind,
        'label', v_label,
        'sheet_row', case when v_row is null then null else to_jsonb(v_row::integer) end,
        'game_date', v_date
      )
    );
  end loop;
  new.covers := v_clean;

  if new.kind = 'paid' then
    new.note := null;
    new.covers := '[]'::jsonb;
  end if;

  if tg_op = 'INSERT' then
    if new.profile_id is null then
      new.profile_id := v_actor;
    end if;
    if not (select private.can_act_for(new.profile_id)) then
      raise exception 'not your dues' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.profiles as p
      where p.id = new.profile_id and p.is_player = true
    ) then
      raise exception 'parents are not charged dues' using errcode = '42501';
    end if;
    new.acted_by := v_actor;
    new.status := 'open';
    new.reply := null;
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.created_at := pg_catalog.now();
    new.updated_at := pg_catalog.now();
    return new;
  end if;

  new.updated_at := pg_catalog.now();

  if (select private.current_role()) = 'admin' then
    if new.profile_id is distinct from old.profile_id then
      raise exception 'member cannot change' using errcode = '42501';
    end if;
    new.acted_by := old.acted_by;
    new.created_at := old.created_at;
    if new.status = 'open' then
      new.reply := null;
      new.reviewed_by := null;
      new.reviewed_at := null;
    elsif new.status = 'verified' or new.status = 'not_found' then
      if new.kind is distinct from 'paid' then
        raise exception 'only a paid response can be checked' using errcode = '23514';
      end if;
      if new.status = 'verified' then
        new.reply := null;
      end if;
      new.reviewed_by := v_actor;
      new.reviewed_at := pg_catalog.now();
    elsif new.status = 'resolved' then
      if new.kind is distinct from 'clarification' then
        raise exception 'only a clarification can be resolved' using errcode = '23514';
      end if;
      new.reviewed_by := v_actor;
      new.reviewed_at := pg_catalog.now();
    else
      raise exception 'unknown dues response status' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.status is distinct from 'open'
    or not (select private.can_act_for(old.profile_id))
  then
    raise exception 'only an open response can be edited' using errcode = '42501';
  end if;
  new.profile_id := old.profile_id;
  new.acted_by := v_actor;
  new.status := 'open';
  new.reply := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.created_at := pg_catalog.now();
  return new;
end;
$$;

comment on function private.stamp_dues_player_response() is
  'The player or an approved guardian files the open response. profile_id stays the player. acted_by is the login that tapped the button. An admin can verify, mark not found, or resolve.';

drop policy if exists dues_player_responses_select_own_or_staff on public.dues_player_responses;
create policy dues_player_responses_select_own_or_staff on public.dues_player_responses
  for select
  to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

comment on policy dues_player_responses_select_own_or_staff on public.dues_player_responses is
  'The player or an approved guardian reads the response. Captains and admins read every response.';

drop policy if exists dues_player_responses_insert_own on public.dues_player_responses;
create policy dues_player_responses_insert_own on public.dues_player_responses
  for insert
  to authenticated
  with check (
    (select public.can_act_for(profile_id))
    and status = 'open'
  );

comment on policy dues_player_responses_insert_own on public.dues_player_responses is
  'The player or an approved guardian files an open response for that player. The stamp trigger sets acted_by.';

drop policy if exists dues_player_responses_update_own_open on public.dues_player_responses;
create policy dues_player_responses_update_own_open on public.dues_player_responses
  for update
  to authenticated
  using (
    (select public.can_act_for(profile_id))
    and status = 'open'
  )
  with check (
    (select public.can_act_for(profile_id))
    and status = 'open'
  );

comment on policy dues_player_responses_update_own_open on public.dues_player_responses is
  'The player or an approved guardian can replace an open response. Whoever saves last is recorded in acted_by.';

drop policy if exists dues_player_responses_delete_own_open on public.dues_player_responses;
create policy dues_player_responses_delete_own_open on public.dues_player_responses
  for delete
  to authenticated
  using (
    (select public.can_act_for(profile_id))
    and status = 'open'
  );

comment on policy dues_player_responses_delete_own_open on public.dues_player_responses is
  'The player or an approved guardian can undo a response only while it is still open.';

-- Sheet dues, the in-app ledger, and Splitwise rows follow the same helper.
drop policy if exists sheet_dues_accounts_select_own_or_staff on public.sheet_dues_accounts;
create policy sheet_dues_accounts_select_own_or_staff on public.sheet_dues_accounts
  for select to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

comment on policy sheet_dues_accounts_select_own_or_staff on public.sheet_dues_accounts is
  'A player or an approved guardian reads the winter dues row. Captains and admins read every row.';

drop policy if exists sheet_dues_charges_select_own_or_staff on public.sheet_dues_charges;
create policy sheet_dues_charges_select_own_or_staff on public.sheet_dues_charges
  for select to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

comment on policy sheet_dues_charges_select_own_or_staff on public.sheet_dues_charges is
  'A player or an approved guardian reads that player''s game charges. Captains and admins read every charge.';

drop policy if exists sheet_ledger_rows_select_own_or_staff on public.sheet_ledger_rows;
create policy sheet_ledger_rows_select_own_or_staff on public.sheet_ledger_rows
  for select to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

comment on policy sheet_ledger_rows_select_own_or_staff on public.sheet_ledger_rows is
  'A player or an approved guardian reads that player''s game dues ledger. Captains and admins read every row.';

drop policy if exists member_dues_memo_select_own_or_staff on public.member_dues_memo;
create policy member_dues_memo_select_own_or_staff on public.member_dues_memo
  for select to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

comment on policy member_dues_memo_select_own_or_staff on public.member_dues_memo is
  'A player or an approved guardian reads the memo token on that player''s dues. Captains and admins read every token.';

drop policy if exists dues_assessments_select_own_or_staff on public.dues_assessments;
create policy dues_assessments_select_own_or_staff on public.dues_assessments
  for select to authenticated
  using (
    (select public.can_act_for(member_id))
    or (select private.is_staff())
  );

comment on policy dues_assessments_select_own_or_staff on public.dues_assessments is
  'A player or an approved guardian reads that player''s dues. Admin and captain read every row.';

drop policy if exists dues_payments_select_own_or_staff on public.dues_payments;
create policy dues_payments_select_own_or_staff on public.dues_payments
  for select to authenticated
  using (
    (select public.can_act_for(payer_user_id))
    or (select private.is_staff())
  );

comment on policy dues_payments_select_own_or_staff on public.dues_payments is
  'A player or an approved guardian reads payments for that player. Admin and captain read every payment.';

drop policy if exists expenses_select_staff_or_linked on public.expenses;
create policy expenses_select_staff_or_linked on public.expenses
  for select to authenticated
  using (
    (select private.is_staff())
    or exists (
      select 1
      from public.dues_assessments as a
      where a.expense_id = expenses.id
        and (select public.can_act_for(a.member_id))
    )
  );

comment on policy expenses_select_staff_or_linked on public.expenses is
  'Captains and admins read every expense. A player or approved guardian reads an expense only when one of that player''s dues rows links to it.';

drop policy if exists splitwise_balances_select_own_or_staff on public.splitwise_balances;
create policy splitwise_balances_select_own_or_staff on public.splitwise_balances
  for select to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

comment on policy splitwise_balances_select_own_or_staff on public.splitwise_balances is
  'A player or an approved guardian reads the Splitwise row mapped to that player. Parent-only accounts are not added to Splitwise.';

drop policy if exists splitwise_shares_select_own_or_staff on public.splitwise_shares;
create policy splitwise_shares_select_own_or_staff on public.splitwise_shares
  for select to authenticated
  using (
    (select public.can_act_for(profile_id))
    or (select private.is_staff())
  );

drop policy if exists splitwise_expenses_select_own_or_staff on public.splitwise_expenses;
create policy splitwise_expenses_select_own_or_staff on public.splitwise_expenses
  for select to authenticated
  using (
    (select private.is_staff())
    or exists (
      select 1
      from public.splitwise_shares as share
      where share.splitwise_expense_id = splitwise_expenses.splitwise_expense_id
        and (select public.can_act_for(share.profile_id))
    )
  );

-- ---------------------------------------------------------------------------
-- Polls: one row per player. The latest person who can act for them wins.
-- ---------------------------------------------------------------------------

alter table public.poll_votes
  add column acted_by uuid references public.profiles (id) on delete set null;

-- poll_votes_guard sets voter_id from auth.uid() and rejects a session-less
-- backfill. Disable it around this update, then the replacement function
-- below takes over the same trigger.
alter table public.poll_votes disable trigger poll_votes_guard;

update public.poll_votes
  set acted_by = voter_id
where acted_by is null;

alter table public.poll_votes enable trigger poll_votes_guard;

do $$
declare
  v_name text;
begin
  select c.conname
    into v_name
  from pg_catalog.pg_constraint as c
  where c.conrelid = 'public.poll_votes'::regclass
    and c.contype = 'f'
    and pg_catalog.pg_get_constraintdef(c.oid) ilike '%voter_id%auth.users%';
  if v_name is not null then
    execute format('alter table public.poll_votes drop constraint %I', v_name);
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_constraint as c
    where c.conrelid = 'public.poll_votes'::regclass
      and c.conname = 'poll_votes_voter_id_profile_fkey'
  ) then
    alter table public.poll_votes
      add constraint poll_votes_voter_id_profile_fkey
      foreign key (voter_id) references public.profiles (id) on delete cascade;
  end if;
end $$;

create index poll_votes_acted_by_idx on public.poll_votes (acted_by);

comment on column public.poll_votes.acted_by is
  'The login that cast the current answer. voter_id is the player. A later answer from the player or another approved guardian replaces this.';

comment on table public.poll_votes is
  'One row per player per poll. The player or an approved guardian can replace it. The latest answer wins. Totals still come from poll_tallies() and do not list voters.';

-- Both acted_by columns exist now, so this policy can be parsed.
create policy profiles_select_actor on public.profiles
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.poll_votes as v
      where v.acted_by = profiles.id
        and (select public.can_act_for(v.voter_id))
    )
    or exists (
      select 1
      from public.dues_player_responses as r
      where r.acted_by = profiles.id
        and (select public.can_act_for(r.profile_id))
    )
  );

comment on policy profiles_select_actor on public.profiles is
  'Someone who can act for a player can read the name of the person who voted or marked dues for that player.';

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
    raise exception 'votes are cast for a player' using errcode = '42501';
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

create or replace function public.poll_answers(p_player uuid)
returns table (poll_id uuid, option_id uuid, acted_by uuid, actor_name text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not (select private.can_act_for(p_player)) then
    return;
  end if;
  return query
  select v.poll_id, v.option_id, v.acted_by, actor.full_name
  from public.poll_votes as v
  left join public.profiles as actor on actor.id = v.acted_by
  where v.voter_id = p_player;
end;
$$;

comment on function public.poll_answers(uuid) is
  'The current answer for one player, and the name of whoever saved it last. Only that player or an approved guardian can read it.';

revoke all on function public.poll_answers(uuid) from public;
revoke all on function public.poll_answers(uuid) from anon;
grant execute on function public.poll_answers(uuid) to authenticated;
grant execute on function public.poll_answers(uuid) to service_role;

drop policy if exists poll_votes_select_own_or_staff on public.poll_votes;
create policy poll_votes_select_own_or_staff on public.poll_votes
  for select
  to authenticated
  using (
    (select public.can_act_for(voter_id))
    or (select private.is_staff())
  );

comment on policy poll_votes_select_own_or_staff on public.poll_votes is
  'The player or an approved guardian reads that player''s vote, including who answered. Admin and captain can read each vote.';

drop policy if exists poll_votes_insert_own on public.poll_votes;
create policy poll_votes_insert_own on public.poll_votes
  for insert
  to authenticated
  with check (
    (select public.can_act_for(voter_id))
    and exists (
      select 1
      from public.poll_options as o
      where o.id = option_id
        and o.poll_id = poll_votes.poll_id
    )
  );

comment on policy poll_votes_insert_own on public.poll_votes is
  'The player or an approved guardian inserts one row for that player. The guard records acted_by.';

drop policy if exists poll_votes_update_own on public.poll_votes;
create policy poll_votes_update_own on public.poll_votes
  for update
  to authenticated
  using ((select public.can_act_for(voter_id)))
  with check (
    (select public.can_act_for(voter_id))
    and exists (
      select 1
      from public.poll_options as o
      where o.id = option_id
        and o.poll_id = poll_votes.poll_id
    )
  );

comment on policy poll_votes_update_own on public.poll_votes is
  'The player or an approved guardian can replace the answer. The latest save wins and acted_by changes to that login.';

notify pgrst, 'reload schema';
