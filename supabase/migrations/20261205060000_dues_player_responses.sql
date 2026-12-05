-- A player marks the current sheet balance Paid, or asks for clarification.
-- Neither response changes the official balance. Official receipts stay on
-- the winter sheet and are replaced only by private.replace_finance_sheet.
-- This table does not write public.dues_payments.
--
-- The app does not email Ben on each tap. He reviews Dues responses in the
-- app, with a count of open clarifications on the Dues nav. A later digest
-- can call public.dues_open_clarifications().
--
-- Apply this file once. Until it is applied, My dues still shows the sheet
-- balance and hides Paid and Need clarification.
--
-- Access (RLS, authenticated only; anon has no grants):
--   select: the member the row is for, or admin/captain (private.is_staff).
--     Club rollups are staff-only, same as the winter sheet. Captains can
--     read the list and cannot resolve someone else's row.
--   insert: the signed-in member, forced to their own profile_id, status open.
--   update / delete: the owner while the row is still open, or an admin.
--     A player cannot verify, reject, or resolve their own row.
--   One open row per member. Replacing Paid with Need clarification updates
--   that row. Undo deletes it.
--
-- Identity and status are stamped in private.stamp_dues_player_response().
-- Roles come from public.profiles. Policies never read user_metadata.

create table public.dues_player_responses (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  status text not null default 'open',
  balance_cents integer not null,
  note text,
  reply text,
  covers jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  constraint dues_player_responses_kind_check check (kind in ('paid', 'clarification')),
  constraint dues_player_responses_status_check check (
    status in ('open', 'verified', 'not_found', 'resolved')
  ),
  constraint dues_player_responses_kind_status_check check (
    (kind = 'paid' and status in ('open', 'verified', 'not_found'))
    or (kind = 'clarification' and status in ('open', 'resolved'))
  ),
  constraint dues_player_responses_balance_check check (
    balance_cents between -100000000 and 100000000
  ),
  constraint dues_player_responses_note_length check (
    note is null or char_length(note) between 1 and 500
  ),
  constraint dues_player_responses_reply_length check (
    reply is null or char_length(reply) between 1 and 500
  ),
  constraint dues_player_responses_covers_array check (jsonb_typeof(covers) = 'array'),
  constraint dues_player_responses_covers_size check (octet_length(covers::text) <= 12000),
  constraint dues_player_responses_open_shape check (
    status <> 'open'
    or (reviewed_by is null and reviewed_at is null and reply is null)
  ),
  constraint dues_player_responses_closed_shape check (
    status = 'open'
    or (reviewed_by is not null and reviewed_at is not null)
  )
);

comment on table public.dues_player_responses is
  'A player saying the current sheet balance is paid, or asking for clarification. Open rows wait on the treasurer. verified, not_found, and resolved do not change the sheet balance or dues_payments.';

comment on column public.dues_player_responses.balance_cents is
  'Sheet balance due at the tap, in USD cents. Negative means the player owes the club. Not applied to the sheet.';

comment on column public.dues_player_responses.kind is
  'paid: the player says they paid this balance. clarification: they want the treasurer to look.';

comment on column public.dues_player_responses.status is
  'open waits on the treasurer. verified and not_found close a paid response. resolved closes a clarification.';

comment on column public.dues_player_responses.note is
  'Optional player note, used for Need clarification.';

comment on column public.dues_player_responses.reply is
  'Optional treasurer note. The player sees it on My dues. Required to be null while the row is open.';

comment on column public.dues_player_responses.covers is
  'Optional fee or game lines for a clarification. Each object has kind (club_fee, umpiring, game), label, sheet_row, and game_date. Not a foreign key.';

create unique index dues_player_responses_one_open_idx
  on public.dues_player_responses (profile_id)
  where status = 'open';

create index dues_player_responses_kind_status_idx
  on public.dues_player_responses (kind, status, created_at desc);

create index dues_player_responses_reviewed_by_idx
  on public.dues_player_responses (reviewed_by);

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
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    if (select private.current_role()) = 'admin' then
      return old;
    end if;
    if old.profile_id is distinct from (select auth.uid())
      or old.status is distinct from 'open'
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

  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.reply := nullif(btrim(coalesce(new.reply, '')), '');
  if new.note is not null and char_length(new.note) > 500 then
    raise exception 'note is too long' using errcode = '23514';
  end if;
  if new.reply is not null and char_length(new.reply) > 500 then
    raise exception 'reply is too long' using errcode = '23514';
  end if;

  if new.covers is null or jsonb_typeof(new.covers) is distinct from 'array' then
    raise exception 'covers must be a list' using errcode = '23514';
  end if;
  if octet_length(new.covers::text) > 12000 then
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
    v_kind := lower(btrim(coalesce(v_item->>'kind', '')));
    v_label := btrim(coalesce(v_item->>'label', ''));
    if v_kind not in ('club_fee', 'umpiring', 'game') then
      raise exception 'unknown covered line' using errcode = '23514';
    end if;
    if char_length(v_label) < 1 or char_length(v_label) > 160 then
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
    v_date := nullif(btrim(coalesce(v_item->>'game_date', '')), '');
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
      if v_parsed is null then
        raise exception 'covered line date is not a date' using errcode = '23514';
      end if;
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
  if octet_length(new.covers::text) > 12000 then
    raise exception 'covers is too long' using errcode = '23514';
  end if;

  if new.kind = 'paid' then
    new.note := null;
    new.covers := '[]'::jsonb;
  end if;

  if tg_op = 'INSERT' then
    new.profile_id := (select auth.uid());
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
      new.reviewed_by := (select auth.uid());
      new.reviewed_at := pg_catalog.now();
    elsif new.status = 'resolved' then
      if new.kind is distinct from 'clarification' then
        raise exception 'only a clarification can be resolved' using errcode = '23514';
      end if;
      new.reviewed_by := (select auth.uid());
      new.reviewed_at := pg_catalog.now();
    else
      raise exception 'unknown dues response status' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.status is distinct from 'open'
    or old.profile_id is distinct from (select auth.uid())
  then
    raise exception 'only an open response can be edited' using errcode = '42501';
  end if;
  new.profile_id := old.profile_id;
  new.status := 'open';
  new.reply := null;
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.created_at := pg_catalog.now();
  return new;
end;
$$;

comment on function private.stamp_dues_player_response() is
  'Forces the signed-in member on insert, keeps players on their own open row, and lets an admin verify, mark not found, or resolve. None of those write a receipt.';

revoke all on function private.stamp_dues_player_response() from public;
revoke all on function private.stamp_dues_player_response() from anon;
grant execute on function private.stamp_dues_player_response() to authenticated;
grant execute on function private.stamp_dues_player_response() to service_role;

create trigger dues_player_responses_stamp
  before insert or update or delete on public.dues_player_responses
  for each row
  execute function private.stamp_dues_player_response();

create or replace function public.dues_open_clarifications()
returns table (
  id uuid,
  profile_id uuid,
  player_name text,
  balance_cents integer,
  note text,
  covers jsonb,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce((select auth.role()), '') is distinct from 'service_role'
    and (select private.current_role()) is distinct from 'admin'
  then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  return query
  select
    r.id,
    r.profile_id,
    p.full_name,
    r.balance_cents,
    r.note,
    r.covers,
    r.created_at
  from public.dues_player_responses as r
  left join public.profiles as p on p.id = r.profile_id
  where r.kind = 'clarification'
    and r.status = 'open'
  order by r.created_at;
end;
$$;

comment on function public.dues_open_clarifications() is
  'Open Need clarification rows for a later scheduled digest. The app does not send email when a player taps the button. Admins and the service role can read this. Players cannot.';

revoke all on function public.dues_open_clarifications() from public;
revoke all on function public.dues_open_clarifications() from anon;
grant execute on function public.dues_open_clarifications() to authenticated;
grant execute on function public.dues_open_clarifications() to service_role;

alter table public.dues_player_responses enable row level security;
alter table public.dues_player_responses force row level security;

revoke all on table public.dues_player_responses from public;
revoke all on table public.dues_player_responses from anon;
revoke all on table public.dues_player_responses from authenticated;
grant select, insert, update, delete on table public.dues_player_responses to authenticated;
grant select, insert, update, delete on table public.dues_player_responses to service_role;

create policy active_member_only on public.dues_player_responses
  as restrictive
  for all
  to authenticated
  using ((select private.is_active_member()))
  with check ((select private.is_active_member()));

comment on policy active_member_only on public.dues_player_responses is
  'Pending accounts cannot read or write dues responses. Active members still have to pass the permissive policies.';

create policy dues_player_responses_select_own_or_staff on public.dues_player_responses
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select private.is_staff())
  );

comment on policy dues_player_responses_select_own_or_staff on public.dues_player_responses is
  'A member reads their own responses. Captains and admins read every response, the same staff rollup rule as the winter sheet. Captains cannot change another member''s row.';

create policy dues_player_responses_insert_own on public.dues_player_responses
  for insert
  to authenticated
  with check (
    profile_id = (select auth.uid())
    and status = 'open'
    and (select private.current_role()) is not null
  );

comment on policy dues_player_responses_insert_own on public.dues_player_responses is
  'An active member files their own open response. The stamp trigger sets profile_id and status.';

create policy dues_player_responses_update_own_open on public.dues_player_responses
  for update
  to authenticated
  using (
    profile_id = (select auth.uid())
    and status = 'open'
  )
  with check (
    profile_id = (select auth.uid())
    and status = 'open'
  );

comment on policy dues_player_responses_update_own_open on public.dues_player_responses is
  'The owner can replace an open response. They cannot verify it or mark it resolved.';

create policy dues_player_responses_update_admin on public.dues_player_responses
  for update
  to authenticated
  using ((select private.current_role()) = 'admin')
  with check ((select private.current_role()) = 'admin');

comment on policy dues_player_responses_update_admin on public.dues_player_responses is
  'An admin can verify a paid response, mark it not found, or resolve a clarification. That does not write a sheet receipt.';

create policy dues_player_responses_delete_own_open on public.dues_player_responses
  for delete
  to authenticated
  using (
    profile_id = (select auth.uid())
    and status = 'open'
  );

comment on policy dues_player_responses_delete_own_open on public.dues_player_responses is
  'The owner can undo a response only while it is still open.';

create policy dues_player_responses_delete_admin on public.dues_player_responses
  for delete
  to authenticated
  using ((select private.current_role()) = 'admin');

comment on policy dues_player_responses_delete_admin on public.dues_player_responses is
  'An admin can delete any dues response.';
