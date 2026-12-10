-- Each person can bring their own Plaid account (own 10-bank-login limit).
-- The app owner's banks keep using the app's keys from environment variables.

create table public.plaid_credentials (
  user_id uuid not null references auth.users on delete cascade,
  plaid_env text not null check (plaid_env in ('sandbox', 'production')),
  client_id text not null check (client_id ~ '^[A-Za-z0-9]{10,64}$'),
  secret_enc text not null,              -- AES-256-GCM, same key as access tokens
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, plaid_env)
);
create trigger plaid_credentials_touch before update on public.plaid_credentials
  for each row execute function public.touch_updated_at();

alter table public.plaid_credentials enable row level security;
create policy "own credentials" on public.plaid_credentials
  for select using (user_id = auth.uid());

-- The browser may see that keys exist (and which client id), never the secret.
-- All writes go through the server with the service role after validating the keys.
grant select (user_id, plaid_env, client_id, created_at, updated_at) on public.plaid_credentials to authenticated;
grant all on public.plaid_credentials to service_role;
revoke all on public.plaid_credentials from anon;

-- Which Plaid account created each bank login. null = the app's own keys.
alter table public.plaid_items add column plaid_client_id text;
create index on public.plaid_items (plaid_client_id);
