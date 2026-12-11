-- Credit card statement / due-date details (Plaid Liabilities) and the person's own autopay setting.

-- One row per credit card account; written only by the server's sync.
create table public.credit_card_details (
  account_id uuid primary key references public.accounts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  last_statement_balance_cents bigint,
  last_statement_date date,
  minimum_payment_cents bigint,
  next_payment_due_date date,
  last_payment_cents bigint,
  last_payment_date date,
  is_overdue boolean,
  purchase_apr numeric(6, 3),
  aprs jsonb not null default '[]',
  updated_at timestamptz not null default now()
);
create index on public.credit_card_details (user_id);
create trigger credit_card_details_touch before update on public.credit_card_details
  for each row execute function public.touch_updated_at();
alter table public.credit_card_details enable row level security;
create policy owner on public.credit_card_details for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.credit_card_details from anon, authenticated;
grant select on public.credit_card_details to authenticated;
grant all on public.credit_card_details to service_role;

-- Banks don't share autopay settings, so the person sets them per card.
alter table public.accounts
  add column autopay text not null default 'unknown'
    check (autopay in ('unknown', 'off', 'minimum', 'statement', 'full', 'fixed')),
  add column autopay_fixed_cents bigint check (autopay_fixed_cents is null or autopay_fixed_cents > 0),
  add constraint autopay_fixed_needs_amount check (autopay <> 'fixed' or autopay_fixed_cents is not null);
grant update (autopay, autopay_fixed_cents) on public.accounts to authenticated;

-- Whether card details could be fetched for this bank login, and when we last tried.
alter table public.plaid_items
  add column liabilities_status text
    check (liabilities_status in ('ok', 'needs_consent', 'unsupported', 'not_enabled', 'pending', 'error')),
  add column liabilities_checked_at timestamptz;
grant select (liabilities_status, liabilities_checked_at) on public.plaid_items to authenticated;
