-- Members log a dues payment they already sent (Zelle, Venmo, cash, or other).
--
-- This is a secondary check against Chase TOTAL CHECKING ending 2287.
-- It does not change the official balance. Official receipts stay on the
-- winter sheet: received_saro_cents, received_ben_cents, received_total_cents,
-- and balance_due_cents are replaced only by private.replace_finance_sheet.
-- Confirming a row here does not insert public.dues_payments. That table is
-- the in-app scratch ledger and is tied to dues_assessments, not game-day
-- charges. Confirmation is a status only.
--
-- Apply this file before the log form will save. Do not apply it twice.
-- Until it is applied, My dues still shows the sheet balance and hides the form.
--
-- Access (RLS, role authenticated only; anon has no grants):
--   select: the member the row is for, or admin/captain (private.is_staff).
--     Club rollups are staff-only. Captains already read the winter sheet,
--     so they can read this list and cannot confirm, reject, or edit someone
--     else's row.
--   insert: the signed-in member, forced to their own profile_id and status
--     reported. Admins do not file a row for someone else.
--   update / delete: the owner while status is reported, or an admin.
--     A player cannot move a row to confirmed or rejected.
--
-- Identity and status are stamped in private.stamp_dues_payment_report().
-- Roles come from public.profiles through private.current_role / is_staff.
-- Policies never read user_metadata.

create table public.dues_payment_reports (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  amount integer not null,
  paid_on date not null,
  method text not null,
  reference text,
  note text,
  memo text,
  covers jsonb not null default '[]'::jsonb,
  status text not null default 'reported',
  rejection_reason text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint dues_payment_reports_amount_positive check (amount > 0 and amount <= 100000000),
  constraint dues_payment_reports_method_check check (method in ('zelle', 'venmo', 'cash', 'other')),
  constraint dues_payment_reports_status_check check (status in ('reported', 'confirmed', 'rejected')),
  constraint dues_payment_reports_reference_length check (
    reference is null or char_length(reference) between 1 and 80
  ),
  constraint dues_payment_reports_note_length check (
    note is null or char_length(note) between 1 and 500
  ),
  constraint dues_payment_reports_memo_length check (
    memo is null or char_length(memo) between 1 and 80
  ),
  constraint dues_payment_reports_reason_length check (
    rejection_reason is null or char_length(rejection_reason) between 1 and 500
  ),
  constraint dues_payment_reports_covers_array check (jsonb_typeof(covers) = 'array'),
  constraint dues_payment_reports_covers_size check (octet_length(covers::text) <= 12000),
  constraint dues_payment_reports_review_shape check (
    (
      status = 'reported'
      and reviewed_by is null
      and reviewed_at is null
      and rejection_reason is null
    )
    or (
      status = 'confirmed'
      and reviewed_by is not null
      and reviewed_at is not null
      and rejection_reason is null
    )
    or (
      status = 'rejected'
      and reviewed_by is not null
      and reviewed_at is not null
      and rejection_reason is not null
    )
  )
);

comment on table public.dues_payment_reports is
  'A member reporting a dues payment already sent. reported waits on the treasurer. confirmed and rejected record the Chase deposit check only. Rows do not change the sheet balance, received totals, or dues_payments.';

comment on column public.dues_payment_reports.amount is
  'USD cents. 4000 is $40.00. Not subtracted from the sheet balance.';

comment on column public.dues_payment_reports.paid_on is
  'Civil date the member says they paid. Club dates are America/Los_Angeles.';

comment on column public.dues_payment_reports.method is
  'zelle, venmo, cash, or other. Zelle to the club treasurer is the usual path.';

comment on column public.dues_payment_reports.reference is
  'Optional bank or Zelle confirmation number for the Chase statement.';

comment on column public.dues_payment_reports.memo is
  'Memo the member put on the payment. Defaults to the My dues Zelle memo.';

comment on column public.dues_payment_reports.covers is
  'Optional lines this payment was meant for. Each object has kind (club_fee, umpiring, game), label, sheet_row, and game_date. Not a foreign key: game dues ledger rows are replaced on each sheet sync.';

comment on column public.dues_payment_reports.status is
  'reported: waiting. confirmed: treasurer matched a deposit. rejected: not found. Neither confirmed nor rejected writes a receipt.';

comment on column public.dues_payment_reports.rejection_reason is
  'Required when status is rejected. Shown to the member as Not found.';

create index dues_payment_reports_profile_paid_idx
  on public.dues_payment_reports (profile_id, paid_on desc);

create index dues_payment_reports_status_paid_idx
  on public.dues_payment_reports (status, paid_on desc);

create index dues_payment_reports_reviewed_by_idx
  on public.dues_payment_reports (reviewed_by);

create or replace function private.stamp_dues_payment_report()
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
  v_today date;
begin
  if (select auth.uid()) is null then
    raise exception 'sign in required' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then
    if (select private.current_role()) = 'admin' then
      return old;
    end if;
    if old.profile_id is distinct from (select auth.uid())
      or old.status is distinct from 'reported'
    then
      raise exception 'only a reported payment can be removed' using errcode = '42501';
    end if;
    return old;
  end if;

  if new.amount is null or new.amount <= 0 or new.amount > 100000000 then
    raise exception 'amount must be positive' using errcode = '23514';
  end if;

  new.method := lower(btrim(coalesce(new.method, '')));
  if new.method not in ('zelle', 'venmo', 'cash', 'other') then
    raise exception 'unknown payment method' using errcode = '23514';
  end if;

  v_today := (timezone('America/Los_Angeles', pg_catalog.now()))::date;
  if new.paid_on is null then
    raise exception 'paid_on is required' using errcode = '23514';
  end if;
  if new.paid_on > v_today then
    raise exception 'paid_on is in the future' using errcode = '23514';
  end if;
  if new.paid_on < date '2020-01-01' then
    raise exception 'paid_on is too far back' using errcode = '23514';
  end if;

  new.reference := nullif(btrim(coalesce(new.reference, '')), '');
  new.note := nullif(btrim(coalesce(new.note, '')), '');
  new.memo := nullif(btrim(coalesce(new.memo, '')), '');
  if new.reference is not null and char_length(new.reference) > 80 then
    raise exception 'reference is too long' using errcode = '23514';
  end if;
  if new.note is not null and char_length(new.note) > 500 then
    raise exception 'note is too long' using errcode = '23514';
  end if;
  if new.memo is not null and char_length(new.memo) > 80 then
    raise exception 'memo is too long' using errcode = '23514';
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
    if v_item ? 'sheet_row'
      and jsonb_typeof(v_item->'sheet_row') is distinct from 'null'
    then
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

  if tg_op = 'INSERT' then
    new.profile_id := (select auth.uid());
    new.status := 'reported';
    new.reviewed_by := null;
    new.reviewed_at := null;
    new.rejection_reason := null;
    new.created_at := pg_catalog.now();
    new.updated_at := pg_catalog.now();
    return new;
  end if;

  new.created_at := old.created_at;
  new.updated_at := pg_catalog.now();

  if (select private.current_role()) = 'admin' then
    if new.profile_id is distinct from old.profile_id then
      raise exception 'member cannot change' using errcode = '42501';
    end if;
    if new.status = 'reported' then
      new.reviewed_by := null;
      new.reviewed_at := null;
      new.rejection_reason := null;
    elsif new.status = 'confirmed' then
      new.reviewed_by := (select auth.uid());
      new.reviewed_at := pg_catalog.now();
      new.rejection_reason := null;
    elsif new.status = 'rejected' then
      new.rejection_reason := nullif(btrim(coalesce(new.rejection_reason, '')), '');
      if new.rejection_reason is null then
        raise exception 'rejection reason required' using errcode = '23514';
      end if;
      if char_length(new.rejection_reason) > 500 then
        raise exception 'rejection reason is too long' using errcode = '23514';
      end if;
      new.reviewed_by := (select auth.uid());
      new.reviewed_at := pg_catalog.now();
    else
      raise exception 'unknown payment report status' using errcode = '23514';
    end if;
    return new;
  end if;

  if old.status is distinct from 'reported'
    or old.profile_id is distinct from (select auth.uid())
  then
    raise exception 'only a reported payment can be edited' using errcode = '42501';
  end if;
  new.profile_id := old.profile_id;
  new.status := 'reported';
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.rejection_reason := null;
  return new;
end;
$$;

comment on function private.stamp_dues_payment_report() is
  'Forces the signed-in member on insert, keeps players on their own reported rows, and lets an admin confirm or reject. Confirmation does not write a receipt.';

revoke all on function private.stamp_dues_payment_report() from public;
revoke all on function private.stamp_dues_payment_report() from anon;
grant execute on function private.stamp_dues_payment_report() to authenticated;
grant execute on function private.stamp_dues_payment_report() to service_role;

create trigger dues_payment_reports_stamp
  before insert or update or delete on public.dues_payment_reports
  for each row
  execute function private.stamp_dues_payment_report();

alter table public.dues_payment_reports enable row level security;
alter table public.dues_payment_reports force row level security;

revoke all on table public.dues_payment_reports from public;
revoke all on table public.dues_payment_reports from anon;
revoke all on table public.dues_payment_reports from authenticated;
grant select, insert, update, delete on table public.dues_payment_reports to authenticated;
grant select, insert, update, delete on table public.dues_payment_reports to service_role;

create policy active_member_only on public.dues_payment_reports
  as restrictive
  for all
  to authenticated
  using ((select private.is_active_member()))
  with check ((select private.is_active_member()));

comment on policy active_member_only on public.dues_payment_reports is
  'Pending accounts cannot read or write payment reports. Active members still have to pass the permissive policies.';

create policy dues_payment_reports_select_own_or_staff on public.dues_payment_reports
  for select
  to authenticated
  using (
    profile_id = (select auth.uid())
    or (select private.is_staff())
  );

comment on policy dues_payment_reports_select_own_or_staff on public.dues_payment_reports is
  'A member reads their own reports. Captains and admins read every report, the same staff rollup rule as the winter sheet. Captains cannot change another member''s row.';

create policy dues_payment_reports_insert_own on public.dues_payment_reports
  for insert
  to authenticated
  with check (
    profile_id = (select auth.uid())
    and status = 'reported'
    and (select private.current_role()) is not null
  );

comment on policy dues_payment_reports_insert_own on public.dues_payment_reports is
  'An active member logs their own payment as reported. The stamp trigger sets profile_id and status.';

create policy dues_payment_reports_update_own_reported on public.dues_payment_reports
  for update
  to authenticated
  using (
    profile_id = (select auth.uid())
    and status = 'reported'
  )
  with check (
    profile_id = (select auth.uid())
    and status = 'reported'
  );

comment on policy dues_payment_reports_update_own_reported on public.dues_payment_reports is
  'The owner can edit a report only while it is still reported. They cannot confirm or reject it.';

create policy dues_payment_reports_update_admin on public.dues_payment_reports
  for update
  to authenticated
  using ((select private.current_role()) = 'admin')
  with check ((select private.current_role()) = 'admin');

comment on policy dues_payment_reports_update_admin on public.dues_payment_reports is
  'An admin can confirm or reject any report. That status does not write dues_payments or the sheet received columns.';

create policy dues_payment_reports_delete_own_reported on public.dues_payment_reports
  for delete
  to authenticated
  using (
    profile_id = (select auth.uid())
    and status = 'reported'
  );

comment on policy dues_payment_reports_delete_own_reported on public.dues_payment_reports is
  'The owner can delete a report only while it is still reported.';

create policy dues_payment_reports_delete_admin on public.dues_payment_reports
  for delete
  to authenticated
  using ((select private.current_role()) = 'admin');

comment on policy dues_payment_reports_delete_admin on public.dues_payment_reports is
  'An admin can delete any payment report.';
