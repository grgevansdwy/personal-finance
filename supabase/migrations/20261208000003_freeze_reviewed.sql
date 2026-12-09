-- Reviewed transactions are frozen: Plaid can no longer change or remove them.
-- Pending transactions can't be reviewed (or split): the amount may still change.

update public.transactions set reviewed_at = null where pending and reviewed_at is not null;
alter table public.transactions
  add constraint pending_not_reviewed check (not (pending and reviewed_at is not null));

-- Splits only on posted transactions.
create or replace function public.splits_require_posted() returns trigger
language plpgsql set search_path = public as $$
begin
  if exists (select 1 from transactions where id = new.transaction_id and pending) then
    raise exception 'Pending transactions can''t be split until they post' using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger splits_require_posted
  before insert or update of transaction_id on public.splits
  for each row when (new.transaction_id is not null)
  execute function public.splits_require_posted();

-- Transfer detection leaves reviewed rows alone.
create or replace function public.detect_transfers(p_user uuid) returns int
language plpgsql security definer set search_path = public as $$
declare v_cat uuid; v_count int;
begin
  select id into v_cat from categories where user_id = p_user and plaid_key = 'TRANSFER';

  with cands as (
    select o.id as oid, i.id as iid,
           row_number() over (partition by o.id order by abs(o.txn_date - i.txn_date), i.id) as ro,
           row_number() over (partition by i.id order by abs(o.txn_date - i.txn_date), o.id) as ri
    from transactions o
    join transactions i
      on i.user_id = o.user_id
     and i.amount_cents = -o.amount_cents
     and i.account_id <> o.account_id
     and abs(i.txn_date - o.txn_date) <= 3
    where o.user_id = p_user
      and o.amount_cents < 0
      and o.auto_kind = 'expense' and i.auto_kind = 'income'
      and o.removed_at is null and i.removed_at is null
      and o.reviewed_at is null and i.reviewed_at is null
      and o.txn_date >= current_date - 180
  ), pairs as (
    select oid, iid from cands where ro = 1 and ri = 1
  ), ids as (
    select oid as id from pairs union all select iid from pairs
  )
  update transactions t
     set auto_kind = 'transfer', auto_category_id = coalesce(v_cat, t.auto_category_id)
    from ids where t.id = ids.id;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

create or replace function public.apply_plaid_sync(
  p_item uuid, p_upserts jsonb, p_removed jsonb, p_cursor text
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_upserted int := 0;
  v_removed int := 0;
  v_transfers int := 0;
begin
  select user_id into v_user from plaid_items where id = p_item;
  if v_user is null then raise exception 'unknown item %', p_item; end if;

  -- a. upsert added + modified. Never touches user_* / notes / reviewed_at,
  --    and never touches a row the user has reviewed.
  insert into transactions (
    user_id, account_id, plaid_transaction_id, pending_transaction_id, pending, amount_cents,
    iso_currency_code, txn_date, posted_date, name, merchant_name, original_description,
    payment_channel, logo_url, pfc_primary, pfc_detailed, pfc_confidence,
    auto_category_id, auto_kind, raw, removed_at
  )
  select v_user, a.id, r.plaid_transaction_id, r.pending_transaction_id, r.pending, r.amount_cents,
         r.iso_currency_code, r.txn_date, r.posted_date, r.name, r.merchant_name, r.original_description,
         r.payment_channel, r.logo_url, r.pfc_primary, r.pfc_detailed, r.pfc_confidence,
         r.auto_category_id, r.auto_kind, r.raw, null
  from jsonb_to_recordset(coalesce(p_upserts, '[]'::jsonb)) as r(
    plaid_transaction_id text, plaid_account_id text, pending_transaction_id text, pending boolean,
    amount_cents bigint, iso_currency_code text, txn_date date, posted_date date, name text,
    merchant_name text, original_description text, payment_channel text, logo_url text,
    pfc_primary text, pfc_detailed text, pfc_confidence text, auto_category_id uuid,
    auto_kind text, raw jsonb)
  join accounts a on a.plaid_account_id = r.plaid_account_id and a.user_id = v_user
  on conflict (plaid_transaction_id) do update set
    account_id = excluded.account_id,
    pending_transaction_id = excluded.pending_transaction_id,
    pending = excluded.pending,
    amount_cents = excluded.amount_cents,
    iso_currency_code = excluded.iso_currency_code,
    txn_date = excluded.txn_date,
    posted_date = excluded.posted_date,
    name = excluded.name,
    merchant_name = excluded.merchant_name,
    original_description = excluded.original_description,
    payment_channel = excluded.payment_channel,
    logo_url = excluded.logo_url,
    pfc_primary = excluded.pfc_primary,
    pfc_detailed = excluded.pfc_detailed,
    pfc_confidence = excluded.pfc_confidence,
    auto_category_id = excluded.auto_category_id,
    auto_kind = excluded.auto_kind,
    raw = excluded.raw,
    removed_at = null
  where transactions.reviewed_at is null;
  get diagnostics v_upserted = row_count;

  -- b. pending -> posted carry-over of the user's edits (pending rows can't be reviewed,
  --    so the posted row always lands in To review).
  update transactions n
     set user_category_id = coalesce(n.user_category_id, o.user_category_id),
         user_kind        = coalesce(n.user_kind, o.user_kind),
         notes            = coalesce(n.notes, o.notes),
         user_name        = coalesce(n.user_name, o.user_name),
         user_date        = coalesce(n.user_date, o.user_date)
    from transactions o
   where n.user_id = v_user and o.user_id = v_user
     and n.pending_transaction_id = o.plaid_transaction_id
     and n.reviewed_at is null
     and (o.user_category_id is not null or o.user_kind is not null or o.notes is not null or o.user_name is not null or o.user_date is not null)
     and (n.user_category_id is distinct from coalesce(n.user_category_id, o.user_category_id)
          or n.user_kind is distinct from coalesce(n.user_kind, o.user_kind)
          or n.notes is distinct from coalesce(n.notes, o.notes)
          or n.user_name is distinct from coalesce(n.user_name, o.user_name)
          or n.user_date is distinct from coalesce(n.user_date, o.user_date));

  update splits s
     set transaction_id = n.id
    from transactions o
    join transactions n on n.pending_transaction_id = o.plaid_transaction_id and n.user_id = o.user_id
   where s.transaction_id = o.id and o.user_id = v_user;

  -- a pending row that already has a posted replacement is hidden even before Plaid removes it
  update transactions o
     set removed_at = now()
    from transactions n
   where n.pending_transaction_id = o.plaid_transaction_id
     and o.user_id = v_user and n.user_id = v_user
     and o.removed_at is null;

  -- c. soft-delete removed (reviewed rows stay)
  update transactions
     set removed_at = now()
   where user_id = v_user
     and removed_at is null
     and reviewed_at is null
     and plaid_transaction_id in (select jsonb_array_elements_text(coalesce(p_removed, '[]'::jsonb)));
  get diagnostics v_removed = row_count;

  -- d. transfers between my own accounts (unreviewed only)
  v_transfers := detect_transfers(v_user);

  -- e. advance cursor and release lock, in the same transaction as the data
  update plaid_items
     set cursor = p_cursor, last_synced_at = now(), sync_locked_until = null, last_error = null
   where id = p_item;

  return jsonb_build_object('upserted', v_upserted, 'removed', v_removed, 'transfers', v_transfers);
end $$;

revoke all on function public.detect_transfers(uuid) from public, anon, authenticated;
revoke all on function public.apply_plaid_sync(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.detect_transfers(uuid) to service_role;
grant execute on function public.apply_plaid_sync(uuid, jsonb, jsonb, text) to service_role;
