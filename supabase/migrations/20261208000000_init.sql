-- Finance dashboard: initial schema.
-- Money is integer cents. amount_cents > 0 = money IN, < 0 = money OUT.
-- "kind" decides how a transaction counts:
--   income   -> counts as income
--   expense  -> counts as spending (using my share after splits)
--   transfer -> not counted (between my own accounts, card payments)
--   excluded -> not counted (Zelle from friends, investments, manual)

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- user settings
-- ---------------------------------------------------------------------------
create table public.user_settings (
  user_id uuid primary key references auth.users on delete cascade,
  timezone text not null default 'America/Los_Angeles',
  start_date date not null default date '2026-11-01',  -- show/count from here on
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- plaid items (one per bank login)
-- ---------------------------------------------------------------------------
create table public.plaid_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  plaid_item_id text not null unique,
  institution_id text not null,
  institution_name text not null,
  access_token_enc text not null,
  cursor text,
  status text not null default 'active'
    check (status in ('active','login_required','expiring','revoked','error','disconnected')),
  last_error text,
  last_synced_at timestamptz,
  sync_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, institution_id)
);
create trigger plaid_items_touch before update on public.plaid_items
  for each row execute function public.touch_updated_at();

create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  item_id uuid not null references public.plaid_items on delete cascade,
  plaid_account_id text not null unique,
  name text not null,
  official_name text,
  mask text,
  type text not null,
  subtype text,
  current_balance_cents bigint,
  available_balance_cents bigint,
  credit_limit_cents bigint,
  iso_currency_code text default 'USD',
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.accounts (user_id);
create index on public.accounts (item_id);
create trigger accounts_touch before update on public.accounts
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- categories and rules
-- ---------------------------------------------------------------------------
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null,
  plaid_key text,            -- which Plaid category maps here (null for custom)
  color text,
  sort int not null default 100,
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (user_id, plaid_key)
);

create table public.category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  priority int not null default 100,          -- lower runs first
  match_field text not null default 'any' check (match_field in ('merchant','description','any')),
  match_op text not null default 'contains' check (match_op in ('equals','contains','starts_with')),
  match_value text not null,                  -- stored lowercase
  set_category_id uuid references public.categories on delete cascade,
  set_kind text check (set_kind in ('income','expense','transfer','excluded')),
  created_at timestamptz not null default now(),
  check (set_category_id is not null or set_kind is not null)
);
create index on public.category_rules (user_id, priority);

-- ---------------------------------------------------------------------------
-- transactions
-- ---------------------------------------------------------------------------
create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  account_id uuid not null references public.accounts on delete cascade,
  plaid_transaction_id text not null unique,
  pending_transaction_id text,
  pending boolean not null default false,
  amount_cents bigint not null,
  iso_currency_code text default 'USD',
  txn_date date not null,
  posted_date date,
  name text not null,
  merchant_name text,
  original_description text,
  payment_channel text,
  logo_url text,
  pfc_primary text,
  pfc_detailed text,
  pfc_confidence text,
  -- derived by sync (rules + Plaid). Sync may rewrite these.
  auto_category_id uuid references public.categories on delete set null,
  auto_kind text not null check (auto_kind in ('income','expense','transfer','excluded')),
  -- user overrides. Sync never writes these (except pending->posted carry-over).
  user_category_id uuid references public.categories on delete set null,
  user_kind text check (user_kind in ('income','expense','transfer','excluded')),
  notes text,
  reviewed_at timestamptz,
  removed_at timestamptz,     -- soft delete when Plaid removes it
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.transactions (user_id, txn_date desc, id desc);
create index on public.transactions (account_id, txn_date desc);
create index on public.transactions (pending_transaction_id) where pending_transaction_id is not null;
create index on public.transactions (user_id, txn_date) where reviewed_at is null and removed_at is null;
create trigger transactions_touch before update on public.transactions
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- people and splits
-- ---------------------------------------------------------------------------
create table public.people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null,
  venmo_handle text,
  phone_or_email text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  transaction_id uuid references public.transactions on delete set null,
  person_id uuid not null references public.people on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),   -- what they owe me
  status text not null default 'open' check (status in ('open','requested')),
  requested_at timestamptz,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.splits (user_id, status);
create index on public.splits (transaction_id);
create index on public.splits (person_id, status);
create trigger splits_touch before update on public.splits
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- balance history and sync log
-- ---------------------------------------------------------------------------
create table public.balance_snapshots (
  account_id uuid not null references public.accounts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  snapshot_date date not null,
  current_balance_cents bigint,
  available_balance_cents bigint,
  created_at timestamptz not null default now(),
  primary key (account_id, snapshot_date)
);
create index on public.balance_snapshots (user_id, snapshot_date);

create table public.sync_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete cascade,
  item_id uuid references public.plaid_items on delete cascade,
  source text not null check (source in ('webhook','cron','manual','link')),
  webhook_type text,
  webhook_code text,
  added int, modified int, removed int,
  error text,
  duration_ms int,
  created_at timestamptz not null default now()
);
create index on public.sync_log (user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- RLS: owner-only on every table
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['user_settings','plaid_items','accounts','categories','category_rules',
                           'transactions','people','splits','balance_snapshots','sync_log']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy owner on public.%I for all to authenticated
                    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;

-- The browser-facing role can read connection info but never the token, and can't write items.
revoke all on public.plaid_items from anon, authenticated;
grant select (id, user_id, plaid_item_id, institution_id, institution_name, status, last_error,
              last_synced_at, created_at, updated_at) on public.plaid_items to authenticated;
-- Sync-owned tables: read-only for the user.
revoke insert, update, delete on public.accounts, public.balance_snapshots, public.sync_log from anon, authenticated;
grant update (is_hidden) on public.accounts to authenticated;
revoke all on all tables in schema public from anon;

-- ---------------------------------------------------------------------------
-- seed defaults for a user (categories, settings, investment rules). Idempotent.
-- ---------------------------------------------------------------------------
create or replace function public.seed_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into user_settings (user_id) values (p_user) on conflict do nothing;

  insert into categories (user_id, name, plaid_key, color, sort) values
    (p_user, 'Income',                  'INCOME',                    '#15803d', 1),
    (p_user, 'Food & Drink',            'FOOD_AND_DRINK',            '#ea580c', 10),
    (p_user, 'Groceries',               'GROCERIES',                 '#65a30d', 11),
    (p_user, 'Shopping',                'GENERAL_MERCHANDISE',       '#db2777', 12),
    (p_user, 'Transportation',          'TRANSPORTATION',            '#0891b2', 13),
    (p_user, 'Travel',                  'TRAVEL',                    '#0284c7', 14),
    (p_user, 'Entertainment',           'ENTERTAINMENT',             '#c026d3', 15),
    (p_user, 'Personal Care',           'PERSONAL_CARE',             '#e11d48', 16),
    (p_user, 'Medical',                 'MEDICAL',                   '#dc2626', 17),
    (p_user, 'Rent & Utilities',        'RENT_AND_UTILITIES',        '#2563eb', 18),
    (p_user, 'Home Improvement',        'HOME_IMPROVEMENT',          '#a16207', 19),
    (p_user, 'General Services',        'GENERAL_SERVICES',          '#4f46e5', 20),
    (p_user, 'Government & Non-Profit', 'GOVERNMENT_AND_NON_PROFIT', '#475569', 21),
    (p_user, 'Loan Payments',           'LOAN_PAYMENTS',             '#7c2d12', 22),
    (p_user, 'Bank Fees',               'BANK_FEES',                 '#991b1b', 23),
    (p_user, 'Transfers',               'TRANSFER',                  '#64748b', 30),
    (p_user, 'Investments',             'INVESTMENTS',               '#0f766e', 31),
    (p_user, 'Uncategorized',           'OTHER',                     '#94a3b8', 99)
  on conflict do nothing;

  -- Investment / savings destinations are never income or spending.
  if not exists (select 1 from category_rules where user_id = p_user) then
    insert into category_rules (user_id, priority, match_field, match_op, match_value, set_kind, set_category_id)
    select p_user, 10, 'any', 'contains', v, 'excluded',
           (select id from categories where user_id = p_user and plaid_key = 'INVESTMENTS')
    from unnest(array['robinhood','fidelity','interactive brokers','ibkr',
                      'goldman sachs','marcus by goldman','marcus invest']) as v;
  end if;
end $$;
revoke all on function public.seed_user(uuid) from public, anon, authenticated;

create or replace function public.on_auth_user_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.seed_user(new.id);
  return new;
end $$;
revoke all on function public.on_auth_user_created() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.on_auth_user_created();

-- Users that already exist (e.g. created in the dashboard before this migration).
select public.seed_user(id) from auth.users;

-- The app calls this on sign-in too, in case seeding was missed.
create or replace function public.ensure_my_setup() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  perform public.seed_user(auth.uid());
end $$;
revoke all on function public.ensure_my_setup() from public, anon;
grant execute on function public.ensure_my_setup() to authenticated;

-- ---------------------------------------------------------------------------
-- read model: visible transactions with effective kind/category and my share
-- ---------------------------------------------------------------------------
create view public.v_transactions with (security_invoker = true) as
select t.*,
  coalesce(t.user_kind, t.auto_kind)               as kind,
  coalesce(t.user_category_id, t.auto_category_id) as category_id,
  coalesce(sp.split_cents, 0)                      as split_cents,
  t.amount_cents + coalesce(sp.split_cents, 0)     as my_amount_cents,
  coalesce(t.merchant_name, t.name)                as display_name,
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
  and t.txn_date >= s.start_date
  and not a.is_hidden;

grant select on public.v_transactions to authenticated;

-- ---------------------------------------------------------------------------
-- sync: lock, apply atomically, detect transfers. Service role only.
-- ---------------------------------------------------------------------------
create or replace function public.claim_sync(p_item uuid, p_seconds int default 120)
returns table (claimed boolean, item_cursor text)
language plpgsql security definer set search_path = public as $$
declare v_cursor text; v_found boolean;
begin
  update plaid_items
     set sync_locked_until = now() + make_interval(secs => p_seconds)
   where id = p_item
     and (sync_locked_until is null or sync_locked_until < now())
  returning plaid_items.cursor, true into v_cursor, v_found;
  return query select coalesce(v_found, false), v_cursor;
end $$;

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

  -- a. upsert added + modified. Never touches user_* / notes / reviewed_at.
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
    removed_at = null;
  get diagnostics v_upserted = row_count;

  -- b. pending -> posted carry-over (works even if the pending row was removed in an earlier sync)
  update transactions n
     set user_category_id = coalesce(n.user_category_id, o.user_category_id),
         user_kind        = coalesce(n.user_kind, o.user_kind),
         notes            = coalesce(n.notes, o.notes),
         reviewed_at      = coalesce(n.reviewed_at, o.reviewed_at)
    from transactions o
   where n.user_id = v_user and o.user_id = v_user
     and n.pending_transaction_id = o.plaid_transaction_id
     and (o.user_category_id is not null or o.user_kind is not null
          or o.notes is not null or o.reviewed_at is not null)
     and (n.user_category_id is distinct from coalesce(n.user_category_id, o.user_category_id)
          or n.user_kind is distinct from coalesce(n.user_kind, o.user_kind)
          or n.notes is distinct from coalesce(n.notes, o.notes)
          or n.reviewed_at is distinct from coalesce(n.reviewed_at, o.reviewed_at));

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

  -- c. soft-delete removed
  update transactions
     set removed_at = now()
   where user_id = v_user
     and removed_at is null
     and plaid_transaction_id in (select jsonb_array_elements_text(coalesce(p_removed, '[]'::jsonb)));
  get diagnostics v_removed = row_count;

  -- d. transfers between my own accounts
  v_transfers := detect_transfers(v_user);

  -- e. advance cursor and release lock, in the same transaction as the data
  update plaid_items
     set cursor = p_cursor, last_synced_at = now(), sync_locked_until = null, last_error = null
   where id = p_item;

  return jsonb_build_object('upserted', v_upserted, 'removed', v_removed, 'transfers', v_transfers);
end $$;

revoke all on function public.claim_sync(uuid, int) from public, anon, authenticated;
revoke all on function public.detect_transfers(uuid) from public, anon, authenticated;
revoke all on function public.apply_plaid_sync(uuid, jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.claim_sync(uuid, int) to service_role;
grant execute on function public.detect_transfers(uuid) to service_role;
grant execute on function public.apply_plaid_sync(uuid, jsonb, jsonb, text) to service_role;
grant execute on function public.seed_user(uuid) to service_role;
