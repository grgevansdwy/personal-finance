-- Let the user correct what the bank sent: name, date and amount.
-- Plaid sync never writes these columns. The view exposes the corrected values as
-- display_name / txn_date / amount_cents, and the bank's originals as bank_*.
alter table public.transactions
  add column user_name text check (user_name is null or char_length(user_name) between 1 and 120),
  add column user_date date,
  add column user_amount_cents bigint check (user_amount_cents is null or user_amount_cents <> 0);

-- A pending amount can still change at the bank, so it can't be overridden until it posts.
update public.transactions set user_amount_cents = null where pending;
alter table public.transactions
  add constraint pending_amount_not_edited check (not (pending and user_amount_cents is not null));

drop view public.v_transactions;
create view public.v_transactions with (security_invoker = true) as
select
  t.id, t.user_id, t.account_id, t.plaid_transaction_id, t.pending_transaction_id, t.pending,
  coalesce(t.user_amount_cents, t.amount_cents)    as amount_cents,
  t.amount_cents                                   as bank_amount_cents,
  t.user_amount_cents,
  t.iso_currency_code,
  coalesce(t.user_date, t.txn_date)                as txn_date,
  t.txn_date                                       as bank_txn_date,
  t.user_date,
  t.posted_date, t.name, t.merchant_name, t.original_description, t.user_name,
  coalesce(t.user_name, t.merchant_name, t.name)   as display_name,
  t.payment_channel, t.logo_url, t.pfc_primary, t.pfc_detailed, t.pfc_confidence,
  t.auto_category_id, t.auto_kind, t.user_category_id, t.user_kind, t.notes,
  t.reviewed_at, t.removed_at, t.created_at, t.updated_at,
  coalesce(t.user_kind, t.auto_kind)               as kind,
  coalesce(t.user_category_id, t.auto_category_id) as category_id,
  coalesce(sp.split_cents, 0)                      as split_cents,
  coalesce(t.user_amount_cents, t.amount_cents) + coalesce(sp.split_cents, 0) as my_amount_cents,
  a.name as account_name, a.mask as account_mask, a.type as account_type, a.subtype as account_subtype,
  i.institution_name
from public.transactions t
join public.accounts a on a.id = t.account_id
join public.plaid_items i on i.id = a.item_id
join public.user_settings s on s.user_id = t.user_id
left join lateral (
  select sum(x.amount_cents) as split_cents from public.splits x where x.transaction_id = t.id
) sp on true
where t.removed_at is null
  and coalesce(t.user_date, t.txn_date) >= s.start_date
  and not a.is_hidden;

grant select on public.v_transactions to authenticated;
