-- Hosted projects don't auto-grant table privileges to the API roles (local dev does),
-- so state them explicitly. RLS (owner-only) still applies to `authenticated`.

-- Server-side sync (service role key, never sent to the browser).
grant usage on schema public to service_role, authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Signed-in user: tables they edit.
grant select, insert, update, delete on
  public.user_settings, public.categories, public.category_rules,
  public.transactions, public.people, public.splits
to authenticated;

-- Sync-owned tables: read-only, except hiding an account.
grant select on public.accounts, public.balance_snapshots, public.sync_log to authenticated;
grant update (is_hidden) on public.accounts to authenticated;

-- Connections: readable without the access token column.
grant select (id, user_id, plaid_item_id, institution_id, institution_name, status, last_error,
              last_synced_at, created_at, updated_at) on public.plaid_items to authenticated;

grant select on public.v_transactions to authenticated;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
