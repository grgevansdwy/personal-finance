-- Paycheck, health benefits and 401(k). Payroll and 401(k) providers aren't connected,
-- so each person types these in from their paystub. One row per person.
-- taxes / benefits: [{ "label": text, "detail": text, "cents": integer }]
create table public.pay_profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  paystub_date date not null,
  gross_cents bigint not null check (gross_cents > 0),          -- per paycheck, twice a month
  taxes jsonb not null default '[]' check (jsonb_typeof(taxes) = 'array'),       -- per paycheck
  benefits jsonb not null default '[]' check (jsonb_typeof(benefits) = 'array'), -- per month
  benefits_start date not null,
  k401_provider text not null default '' check (length(k401_provider) <= 80),
  k401_pct numeric(5, 2) not null default 0 check (k401_pct between 0 and 100),
  match_pct numeric(5, 2) not null default 0 check (match_pct between 0 and 1000),
  match_up_to_pct numeric(5, 2) not null default 0 check (match_up_to_pct between 0 and 100),
  k401_balance_cents bigint not null default 0 check (k401_balance_cents >= 0),
  k401_balance_date date not null,                              -- the estimate counts up from here
  growth_pct numeric(5, 2) not null default 7 check (growth_pct between 0 and 20),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger pay_profiles_touch before update on public.pay_profiles
  for each row execute function public.touch_updated_at();

alter table public.pay_profiles enable row level security;
create policy owner on public.pay_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.pay_profiles from anon, authenticated;
grant select, insert, update on public.pay_profiles to authenticated;
grant all on public.pay_profiles to service_role;
