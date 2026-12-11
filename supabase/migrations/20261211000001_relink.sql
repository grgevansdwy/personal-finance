-- Linking a disconnected bank again: reuse its row (history, edits, splits stay) and adopt
-- the old transactions instead of importing duplicates. Plus an honest bank-login count.

alter table public.plaid_items add column relinked_at timestamptz;
alter table public.transactions add column relink_adopted_at timestamptz;

-- Every Plaid Item ever created, even ones removed right away (e.g. a duplicate bank).
-- Plaid's limit counts all of them, so the limit check reads this, not plaid_items.
create table public.plaid_item_log (
  plaid_item_id text primary key,
  user_id uuid not null references auth.users on delete cascade,
  plaid_client_id text,
  institution_id text,
  created_at timestamptz not null default now()
);
create index on public.plaid_item_log (plaid_client_id);
alter table public.plaid_item_log enable row level security;
revoke all on public.plaid_item_log from anon, authenticated;
grant all on public.plaid_item_log to service_role;

insert into public.plaid_item_log (plaid_item_id, user_id, plaid_client_id, institution_id, created_at)
select plaid_item_id, user_id, plaid_client_id, institution_id, created_at from public.plaid_items
on conflict do nothing;

-- The duplicate Bank of America attempt on 2026-12-11 created an Item that was removed
-- immediately; it still used a login on the app's Plaid account.
insert into public.plaid_item_log (plaid_item_id, user_id, plaid_client_id, institution_id, created_at)
select 'removed-duplicate-2026-12-11', user_id, null, institution_id, '2026-12-11 23:35:00+00'
from public.plaid_items
where institution_name = 'Bank of America' and plaid_client_id is null and status = 'disconnected'
limit 1
on conflict do nothing;

-- Give old transactions of a re-linked bank the new Plaid ids, pairing them by
-- account + bank date + bank amount (in order, so two same-day $5 coffees pair up 1:1).
-- Unpaired new transactions are then inserted normally by apply_plaid_sync.
create or replace function public.relink_adopt_transactions(p_item uuid, p_new jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_relinked timestamptz; v_n int := 0;
begin
  select relinked_at into v_relinked from plaid_items where id = p_item;
  if v_relinked is null then return 0; end if;
  with n as (
    select r.plaid_transaction_id, a.id as account_id, r.txn_date, r.amount_cents,
           row_number() over (partition by a.id, r.txn_date, r.amount_cents order by r.plaid_transaction_id) as rn
    from jsonb_to_recordset(coalesce(p_new, '[]'::jsonb))
           as r(plaid_transaction_id text, plaid_account_id text, txn_date date, amount_cents bigint, pending boolean)
    join accounts a on a.plaid_account_id = r.plaid_account_id and a.item_id = p_item
    where not coalesce(r.pending, false)
      and not exists (select 1 from transactions t where t.plaid_transaction_id = r.plaid_transaction_id)
  ), o as (
    select t.id, t.account_id, t.txn_date, t.amount_cents,
           row_number() over (partition by t.account_id, t.txn_date, t.amount_cents order by t.created_at, t.id) as rn
    from transactions t
    join accounts a on a.id = t.account_id
    where a.item_id = p_item and not t.pending and t.created_at < v_relinked
      and t.relink_adopted_at is null and t.removed_at is null
  )
  update transactions t
     set plaid_transaction_id = n.plaid_transaction_id, relink_adopted_at = now()
    from o join n using (account_id, txn_date, amount_cents, rn)
   where t.id = o.id;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
revoke all on function public.relink_adopt_transactions(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.relink_adopt_transactions(uuid, jsonb) to service_role;
