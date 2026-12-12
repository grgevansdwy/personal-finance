-- Investments: securities and holdings from Plaid Investments, plus per-login product flags.

-- Securities seen in a person's holdings. Plaid ids are reused across logins for public
-- securities, so one row per (user, security).
create table public.securities (
  user_id uuid not null references auth.users on delete cascade,
  plaid_security_id text not null,
  ticker text,
  name text,
  type text,
  subtype text,
  close_price numeric(20, 6),
  close_price_as_of date,
  is_cash_equivalent boolean,
  iso_currency_code text,
  sector text,
  industry text,
  updated_at timestamptz not null default now(),
  primary key (user_id, plaid_security_id)
);
create trigger securities_touch before update on public.securities
  for each row execute function public.touch_updated_at();

-- Current positions. Replaced on every refresh of the account's bank login.
create table public.holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  account_id uuid not null references public.accounts on delete cascade,
  plaid_security_id text not null,
  quantity numeric(24, 8) not null,
  price numeric(20, 6),
  price_as_of date,
  value_cents bigint not null,
  cost_basis_cents bigint,
  iso_currency_code text default 'USD',
  updated_at timestamptz not null default now(),
  unique (account_id, plaid_security_id)
);
create index on public.holdings (user_id);
create trigger holdings_touch before update on public.holdings
  for each row execute function public.touch_updated_at();

do $$
declare t text;
begin
  foreach t in array array['securities', 'holdings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner on public.%I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Per bank login: can it sync transactions (brokerage-only logins don't), and how did the
-- last holdings refresh go.
alter table public.plaid_items
  add column has_transactions boolean not null default true,
  add column investments_status text
    check (investments_status in ('ok', 'needs_consent', 'unsupported', 'not_enabled', 'pending', 'error')),
  add column investments_checked_at timestamptz;
grant select (has_transactions, investments_status, investments_checked_at) on public.plaid_items to authenticated;

-- One-time "what's new" intro: the newest intro version this person has dismissed.
alter table public.user_settings add column seen_intro int not null default 0;
grant update (seen_intro) on public.user_settings to authenticated;
