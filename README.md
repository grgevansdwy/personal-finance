# Finance

Personal income & spending dashboard. Plaid → Supabase → Next.js on Vercel. One user.
Design and decisions: [`design.md`](design.md) (section 0.1 is the source of truth).

## What it does

- **Dashboard**: income, spending, net, savings rate per month; your money now (checking, savings, invested); spending by category; top merchants; income vs spending by month.
- **Transactions**: All / To review tabs, filters, search, bulk edit, Counted / Not counted toggle, category, notes, "apply to future from this merchant".
- **Splits → Owed to me**: split a transaction, your spending drops to your share; copy the person's request code into the Zelle message, then mark it Requested (the code changes once everything is requested).
- **Pay & benefits** (account menu): paycheck, health plans and 401(k) details, typed in from a paystub. The estimated 401(k) balance (contributions every payday + assumed growth) shows in Investments and counts in net worth.
- **Settings**: link banks (Plaid Link), reconnect, refresh, disconnect (keeps history), accounts to include, start date.
- Sync: Plaid webhooks + a daily Vercel cron (13:00 UTC) + Refresh button.

## Local development

Requires Node 22+, Docker (for local Supabase).

```bash
npm install
cp .env.example .env.local        # fill it in (see comments)
npx supabase start                # local Postgres + Auth, applies migrations
npm run dev
```

Tests:

```bash
npm test          # unit tests (mapping, rules, money, encryption, reports)
npm run test:db   # SQL integration test (needs `npx supabase start`)
npm run typecheck
```

With `PLAID_ENV=sandbox`, Settings has **Add Sandbox test bank**, **Test webhook** and **Simulate sign-in needed** buttons.

> Tip: if this folder is inside an iCloud-synced `~/Documents`, `node_modules` becomes extremely slow.
> Keep the project somewhere not synced (e.g. `~/code/personal-finance`).

## Hosted setup (once)

1. **Supabase**: create user in Authentication → Users (auto-confirm), turn **off** "Allow new users to sign up".
   Push the schema: `npx supabase login && npx supabase link --project-ref <ref> && npx supabase db push`.
2. **Vercel**: import the GitHub repo, add every variable from `.env.example` (Production + Preview).
   `PLAID_ENV=sandbox` + Sandbox secret for Preview; `production` + Production secret only for Production.
   Set `PLAID_WEBHOOK_URL=https://<domain>/api/plaid/webhook` and `PLAID_REDIRECT_URI=https://<domain>/oauth-redirect`.
3. **Plaid dashboard**: add `https://<domain>/oauth-redirect` to Allowed redirect URIs. Request Production (Trial) access.
4. Sign in, Settings → **Link a bank**. Each real bank login uses 1 of 10 free Plaid slots **forever**; never re-link to fix a connection, use **Reconnect**.

## Layout

```
app/(app)/            dashboard, transactions, owed, categories, settings
app/api/plaid/*       link-token, exchange, items/[id]/sync, webhook, sandbox
app/api/cron/         daily-sync (CRON_SECRET)
app/actions.ts        all edits (server actions)
lib/sync/             syncItem, mapTransaction (Plaid → row, counted rules), rules
lib/plaid/            client, token encryption (AES-256-GCM), webhook JWT verification
lib/reports.ts        income / spending / categories / merchants / trend
supabase/migrations/  schema, RLS, apply_plaid_sync
proxy.ts              session refresh + ALLOWED_EMAIL gate
```
