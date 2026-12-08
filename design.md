# Finance Dashboard — System Design (v1)

> Starting guide for building this repo (with Claude Code).
> Read this whole file before writing code. Sections 13–14 contain the build order and the rules to follow.

---

## 0. Summary

A personal finance web app that pulls bank data through **Plaid** and shows one dashboard of **income, expenses, net cash flow, spending by category and merchant**, and **who owes me money**.

| Decision | Choice |
|---|---|
| Framework | Next.js (App Router) + TypeScript |
| Hosting | Vercel (Hobby plan) |
| Auth | Supabase Auth (email + password or magic link), single user |
| Database | Supabase Postgres with Row Level Security (RLS) |
| Bank data | Plaid Transactions on the free **Trial** plan (10 Items) |
| First institution | Bank of America (BofA) |
| Freshness model | Plaid webhooks first, plus a daily Vercel cron as a safety net |

**Who it's for:** v1 has one user (me). The schema is still multi-tenant-safe (`user_id` and RLS on every table), so adding users later is not a rewrite.

---

## 0.1 Decisions from the design review (2026-12-07) — these override anything below

**Goal.** A tool for me, not a portfolio piece. Simple, reliable for one person, secure.

**Banks.** I link every bank I spend from myself (Settings → Link a bank). The app shows "n / 10" logins used and blocks linking the same bank twice. Card payments from checking are never spending.

**History.** Plaid downloads 730 days, but the app only shows, counts and asks me to review transactions from `user_settings.start_date` (default **2026-11-01**, changeable in Settings). Older rows stay hidden in the database.

**How money counts.** One **Counted / Not counted** toggle per transaction (under the hood: kinds `income | expense | transfer | excluded`; `refund` and `reimbursement` were dropped).
- Not counted by default: incoming **Zelle** (friends paying me back), **credit card payments**, transfers between my own linked accounts (matched pairs ±3 days, or Plaid account/savings transfers), and anything to/from **Robinhood, Marcus by Goldman Sachs, Fidelity, IBKR** (seeded rules).
- Everything else coming in = income (merchant refunds count as income for now). Everything else going out = spending (including outgoing Zelle/Venmo to people).
- "Apply to future from this merchant" turns an edit into a rule; my manual edits always win over rules and Plaid.
- Categories start as Plaid's PFC primaries, with **Groceries** split out, plus Transfers, Investments, Uncategorized.

**Pending.** Included in totals, shown with a Pending badge and an "includes $X pending" note. Edits (category, counted, notes, splits, reviewed) carry over to the posted row, even if Plaid removes the pending row in an earlier sync (removed rows are **soft-deleted** with `removed_at`).

**Review.** Transactions page has **All** and **To review** tabs (`reviewed_at is null`), with checkboxes, bulk set category / counted / done, and "Mark all done". Laptop first; phone layout is a later stretch.

**Splits.** Split button on any outgoing transaction → my spending drops to my share immediately. **Owed to me** is a to-do list: `open → requested`, and *requested means done* (no paid step, no matching against the Zelle). A "recently requested" history with Undo.

**Dashboard.** Income, Spending, Net, Savings rate (each vs last month); spending by category (vs last month); top merchants; income vs spending by month (+ table); To review and Owed counts; reconnect banner.

**Time zone.** Taken from the browser and saved to `user_settings.timezone`; the cron uses the last saved zone.

**Data.** Record everything: raw Plaid payloads and a daily balance snapshot per account (for a future net-worth chart). Unlinking a bank keeps its history (`status = 'disconnected'`).

**Auth.** Email + password, user created by hand in Supabase, sign-ups off, plus the `ALLOWED_EMAIL` check in `proxy.ts` (Next.js 16 renamed `middleware.ts` to `proxy.ts`).

**Later / stretch.** LLM merchant-name cleanup (fallback only where Plaid's `merchant_name` is empty — decide after real data), refunds as negative spending, investments & net worth page, phone layout, "I owe them" splits, budgets.

**Implementation notes.** Mutations are Next.js Server Actions (`app/actions.ts`); only Plaid link/exchange/sync, webhook and cron are route handlers. Reports are computed in TypeScript (`lib/reports.ts`) from `v_transactions` (fast at this size). Sync writes go through `apply_plaid_sync` (one DB transaction) with a `claim_sync` lease lock.

---

## 1. Requirements

### 1.1 Functional (v1)

| ID | Requirement |
|---|---|
| FR1 | Sign in with Supabase Auth. Only my email can sign up. |
| FR2 | Link a BofA login through Plaid Link (an OAuth institution). One login brings in all its accounts: checking, savings and credit card. |
| FR3 | Automatically sync transactions, including pending ones, modified ones and removals, plus account balances. |
| FR4 | **Monthly view:** income, expenses, net (income − expenses), and savings rate for any month. |
| FR5 | **Where the money goes:** spending by category and by merchant for a month, compared with the previous month. |
| FR6 | Transaction list with filters (date range, account, category, kind, search) and cursor pagination. |
| FR7 | Recategorize a transaction, change its kind (income / expense / transfer / excluded), add notes. Optional "apply to future transactions from this merchant" rule. |
| FR8 | **Splits and requests:** mark part of a transaction as owed by a person. See a "who owes me" list with totals per person. Mark a split as requested, then settled, and optionally link the incoming repayment so it isn't counted as income. |
| FR9 | Accounts page: current balances, plus a cash-over-time chart built from daily balance snapshots. |
| FR10 | Re-authenticate a broken connection (BofA asks for login again) without creating a new Plaid Item. |

### 1.2 Non-functional

| Concern | Target |
|---|---|
| Security | The Plaid `access_token` is encrypted at rest and never reaches the browser. RLS is on every table. Webhooks are verified. Sign-ups are locked to one email. |
| Correctness | No duplicate transactions. Transfers between my own accounts and credit card payments are never counted as income or expense. Money is stored as integer cents. |
| Freshness | Hours are fine. Plaid itself checks banks a few times a day. |
| Cost | $0: Plaid Trial, Vercel Hobby, Supabase Free. |
| Scale | About 1–5k transactions a year. One Postgres instance is more than enough. |
| Extensibility | Adding a second institution means "link another Item", with no schema changes. |

### 1.3 Out of scope for v1

Budgets and alerts, investments and holdings, multi-currency, a mobile app, CSV import, AI categorization, and sending payment requests from the app (v1 tracks requests; you still send them in Venmo or Zelle).

---

## 2. Hard constraints and gotchas (read before coding)

1. **An Item is one login, not one account.** One BofA login counts as **1 Item**, even if it has checking, savings and a card. The 10-Item cap applies to logins.
2. **Trial Items are never refunded.** Calling `/item/remove` on the Trial plan does **not** free a slot. Every real Plaid Link success uses one of the 10 slots for good. Therefore:
   - Build and test everything in **Sandbox** first. Sandbox is free and unlimited.
   - Never re-link an institution to fix a broken connection. Use Link **update mode** (section 5.5).
   - Before creating an Item, block linking an institution that's already linked (check `institution_id`).
3. **BofA is an OAuth institution.** On the Trial plan, most OAuth institutions work without full registration, but Plaid says *some may still be unavailable on Trial*. **Do one real BofA link as early as possible** (milestone M4) to confirm it works before building the rest of the UI on that assumption.
4. **Transaction history is set when you link.** Pass `transactions.days_requested: 730` in `/link/token/create`. The default is 90 days, and you can't extend it later without re-linking, which costs an Item. *(Verify the field name against the current Plaid docs.)*
5. **The sync webhook only starts after the first sync.** `SYNC_UPDATES_AVAILABLE` only fires for an Item after `/transactions/sync` has been called once. Call it right after the token exchange.
6. **Fetch every page, then persist.** With `/transactions/sync`, loop until `has_more = false`, then write data **and** the new cursor in one database transaction. If Plaid returns `TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION`, restart the loop from the original cursor.
7. **Pending transactions get a new ID when they post.** When a pending transaction posts, Plaid removes the pending ID (`removed`) and adds a new posted transaction whose `pending_transaction_id` points to the old one. Carry user edits (category override, notes, splits) from the pending row to the posted row (section 5.3).
8. **Vercel Hobby cron runs once a day at most,** with about ±59 minutes of timing precision. Webhooks are the main sync trigger. The cron is only a safety net.
9. **Plaid's amount sign is backwards from what you'd expect.** In Plaid, a positive `amount` means money **out** of the account. We store the opposite (section 6.1).
10. **Use Plaid's newer categories.** Request `personal_finance_category_version: "v2"` (PFCv2) on `/transactions/sync`.
11. **Supabase sign-ups must be closed.** The app is public on Vercel. If anyone can sign up, a stranger could link banks and use up your 10 Items. Disable sign-ups in Supabase (Auth → Providers / settings) and also enforce `ALLOWED_EMAIL` in middleware.

---

## 3. Core entities

| Entity | What it is |
|---|---|
| **User** | A Supabase `auth.users` row. Everything is owned by `user_id`. |
| **PlaidItem** | One Plaid connection (one bank login). Holds the encrypted `access_token`, sync `cursor` and status. |
| **Account** | A checking, savings or credit account under an Item. Holds the current balance. |
| **Transaction** | One bank transaction: Plaid's data plus my overrides (category, kind, notes). |
| **Category** | My own category list. Defaults are seeded from Plaid's PFC primary categories, and I can rename or merge them. |
| **CategoryRule** | "If the merchant or description matches X, set category Y and/or kind Z." Applied on sync. |
| **Person** | Someone who can owe me money (a friend or roommate). |
| **Split** | A share of a transaction that a person owes me. Status: `open` → `requested` → `settled`. |
| **BalanceSnapshot** | One balance per account per day. Used for the cash-over-time chart, because Plaid only gives the current balance. |
| **SyncLog** | A record of each sync run or webhook, for debugging. |

**Derived numbers (not stored):**
- `my_amount` = transaction amount − the sum of its splits (my real share).
- Monthly income, expenses, net and savings rate are computed by SQL functions from `transactions` and `splits`.

---

## 4. High-level architecture

Hello Interview style: client → API gateway → services → data stores. In practice this is **one Next.js app**. The services are folders under `lib/` and `app/api/`, not separate deployments.

```mermaid
flowchart LR
  subgraph Client
    UI["Web app<br/>Next.js pages<br/>react-plaid-link"]
  end

  GW["API gateway<br/>Next.js proxy (proxy.ts)<br/>Supabase session + ALLOWED_EMAIL"]

  subgraph Services["Services (Next.js route handlers + lib/)"]
    LINK["Link service<br/>/api/plaid/link-token<br/>/api/plaid/exchange"]
    TXN["Transactions service<br/>/api/transactions"]
    RPT["Reports service<br/>/api/reports/*"]
    SPL["Splits service<br/>/api/people, /api/splits"]
    SYNC["Sync worker<br/>lib/sync/syncItem.ts"]
  end

  HOOK["Webhook endpoint<br/>/api/plaid/webhook<br/>(Plaid JWT verified)"]
  CRON["Vercel cron<br/>/api/cron/daily-sync<br/>(CRON_SECRET)"]

  PLAID["Plaid API"]
  BOFA["Bank of America"]

  DB[("Supabase Postgres<br/>RLS on")]
  SCHEMA["plaid_items · accounts · transactions<br/>categories · category_rules<br/>people · splits<br/>balance_snapshots · sync_log"]

  UI --> GW
  GW --> LINK
  GW --> TXN
  GW --> RPT
  GW --> SPL
  LINK --> PLAID
  LINK --> SYNC
  PLAID --> BOFA
  PLAID -- "SYNC_UPDATES_AVAILABLE,<br/>ITEM events" --> HOOK
  HOOK --> SYNC
  CRON --> SYNC
  SYNC --> PLAID
  LINK --> DB
  TXN --> DB
  RPT --> DB
  SPL --> DB
  SYNC --> DB
  DB -.- SCHEMA
```

### Component responsibilities

| Component | Responsibility | Supabase client used |
|---|---|---|
| Proxy (gateway, `proxy.ts`) | Refreshes the Supabase session, redirects signed-out users to `/login`, rejects any email except `ALLOWED_EMAIL` | `@supabase/ssr` with cookies |
| Link service | Creates link tokens (create and update mode), exchanges `public_token`, encrypts and stores `access_token`, starts the first sync | User client for ownership checks; **service client** to write the token |
| Sync worker | Pulls `/transactions/sync` pages and `/accounts/get`, applies changes in one transaction through a Postgres function, applies category rules, writes the daily snapshot | Service client (it runs without a user session) |
| Webhook endpoint | Verifies Plaid's JWT, logs the event, routes it (sync, or mark the Item as needing re-auth), returns 200 quickly | Service client |
| Cron | Daily: syncs every active Item, writes balance snapshots, keeps the Supabase project active | Service client |
| Transactions / Reports / Splits services | CRUD and read models | **User client**, so RLS is enforced |

**Rule:** the service-role client lives only in `lib/supabase/service.ts`, is imported only by the sync, webhook, cron and token-storage code, and is **never** imported in a client component.

---

## 5. Flows

### 5.1 Sign in

1. The user opens `/login`, then signs in with Supabase Auth (email and password, or magic link).
2. Middleware refreshes the session cookie on every request (`@supabase/ssr`).
3. If `user.email !== ALLOWED_EMAIL`, middleware signs the user out and redirects to `/login?error=not_allowed`.
4. A database trigger on the first sign-in seeds the default `categories` for that user.

### 5.2 Link BofA (Plaid Link + OAuth)

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Next.js
  participant P as Plaid
  participant K as BofA
  participant D as Postgres

  B->>N: POST /api/plaid/link-token {mode:"create"}
  N->>P: /link/token/create (user id, products:[transactions], webhook, redirect_uri, days_requested:730)
  P-->>N: link_token
  N-->>B: link_token (also kept in localStorage for the OAuth return)
  B->>P: Open Plaid Link, choose Bank of America
  P->>K: OAuth redirect, user signs in at BofA
  K-->>B: Redirect to /oauth-redirect?oauth_state_id=...
  B->>P: Re-open Link with receivedRedirectUri and the same link_token
  P-->>B: onSuccess(public_token, metadata)
  B->>N: POST /api/plaid/exchange {public_token, institution}
  N->>D: Reject if institution_id is already linked (protect Item slots)
  N->>P: /item/public_token/exchange
  P-->>N: access_token, item_id
  N->>D: INSERT plaid_items (access_token encrypted, cursor null)
  N->>P: /accounts/get
  N->>D: UPSERT accounts
  N->>N: syncItem(item_id) (first /transactions/sync turns on webhooks)
  N-->>B: 200 {itemId}
```

Notes:
- Register the `redirect_uri` (`https://<your-domain>/oauth-redirect`) under Plaid Dashboard → allowed redirect URIs. Plaid requires HTTPS outside Sandbox. *(Verify current desktop-web OAuth behaviour in Plaid's OAuth guide; a redirect URI is needed at least for mobile web.)*
- The duplicate-institution check happens **before** exchanging the token. If the check fails, still exchange and immediately `/item/remove` the duplicate so it doesn't sit active, and accept that the slot is gone. Better: hide institutions that are already linked in the UI.

### 5.3 Transaction sync (core algorithm)

`syncItem(itemId)` runs on webhook, cron, manual refresh and right after linking.

```
1. Acquire a per-item lock:
   UPDATE plaid_items SET sync_locked_until = now() + interval '2 minutes'
   WHERE id = $1 AND (sync_locked_until IS NULL OR sync_locked_until < now())
   RETURNING cursor;
   No row returned → another sync is running → exit (it will pick up the changes).
2. Decrypt access_token.
3. startCursor = cursor; added = []; modified = []; removed = []
   loop:
     res = /transactions/sync {access_token, cursor, count: 500,
            options: {include_original_description: true, personal_finance_category_version: "v2"}}
     push res.added / res.modified / res.removed
     cursor = res.next_cursor
     if !res.has_more break
   on TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION → reset arrays, cursor = startCursor, retry (max 3)
4. Map each Plaid transaction → our row (section 6.1 mapping).
5. Apply category_rules to new rows. A user override always wins over a rule; a rule wins over Plaid's category.
6. Call the Postgres function apply_plaid_sync(item_id, added, modified, removed, next_cursor),
   which runs as ONE database transaction:
     a. Upsert added + modified ON CONFLICT (plaid_transaction_id).
        Never overwrite user_* override columns.
     b. Pending → posted carry-over: for each added row with pending_transaction_id,
        copy user_category_id, user_kind, notes from the pending row,
        and re-point its splits to the new transaction.
     c. Delete rows whose plaid_transaction_id is in removed
        (splits were already re-pointed in step b; any split left on a removed row
        is set to status 'orphaned' rather than deleted).
     d. UPDATE plaid_items SET cursor = next_cursor, last_synced_at = now(), sync_locked_until = NULL.
7. /accounts/get → update accounts.current_balance / available_balance;
   upsert today's balance_snapshots row (one per account per day).
8. Write a sync_log row (counts, duration, error).
```

Why a Postgres function: supabase-js has no multi-statement transactions. A `plpgsql` function called with `.rpc()` makes "data + cursor" commit together. If it fails, the cursor isn't advanced and the next run retries safely (it's idempotent).

### 5.4 Webhook handling

`POST /api/plaid/webhook`

1. Read the raw body. Verify the `Plaid-Verification` header JWT: get the key with `/webhook_verification_key/get` (cache it by `kid`), check the ES256 signature with `jose`, check `iat` is less than 5 minutes old, and check the body's SHA-256 matches `request_body_sha256`.
2. Insert into `sync_log` (type, code, item_id).
3. Route it:

| `webhook_type` / `webhook_code` | Action |
|---|---|
| `TRANSACTIONS` / `SYNC_UPDATES_AVAILABLE` | `syncItem(item)` |
| `ITEM` / `ERROR` with `ITEM_LOGIN_REQUIRED` | `plaid_items.status = 'login_required'`; show a banner in the UI |
| `ITEM` / `PENDING_DISCONNECT` or `PENDING_EXPIRATION` | `status = 'expiring'`; show a banner |
| `ITEM` / `LOGIN_REPAIRED` | `status = 'active'` |
| `ITEM` / `USER_PERMISSION_REVOKED` | `status = 'revoked'` |
| anything else | log only |

4. Return `200` right away and run the sync with Next.js `after()` (or `waitUntil`), so Plaid isn't kept waiting. At this scale, a sync takes seconds.

### 5.5 Re-authentication (update mode, costs no Item)

1. A banner says "BofA needs you to sign in again". The user clicks **Reconnect**.
2. `POST /api/plaid/link-token {mode:"update", itemId}` → `/link/token/create` with `access_token` (decrypted on the server) and no `products`.
3. Plaid Link opens. The user signs in at BofA through OAuth. `onSuccess` returns. **Do not exchange the token** (the access token doesn't change).
4. `POST /api/plaid/items/:id/sync` → status becomes `active`, then a sync runs.

### 5.6 Daily cron (safety net)

`vercel.json`:
```json
{ "crons": [{ "path": "/api/cron/daily-sync", "schedule": "0 13 * * *" }] }
```
(13:00 UTC is about 5–6 AM Pacific. Hobby can fire any time within that hour.)

The handler checks `Authorization: Bearer ${CRON_SECRET}`, then for each `active` Item: `syncItem`, then a balance snapshot. This also keeps the Supabase free project from pausing for inactivity.

### 5.7 Dashboard read

Server components call `lib/queries/*`, which call SQL functions through the user's Supabase client, with RLS applied. There is no extra HTTP hop for page loads. The `/api/*` read endpoints wrap the same functions for client-side refetching (filters and pagination).

### 5.8 Splits ("who do I need to request money from")

1. In the transaction detail view, click **Split**, pick or create a person, enter an amount (or "split evenly with N people").
2. This creates `splits(status='open')`. `my_amount` for the transaction drops.
3. On the **Owed to me** page, each person shows a total of open and requested splits. Click **Mark requested** (sets `requested_at`; you send the Venmo or Zelle request yourself).
4. When they pay you back:
   - Click **Mark settled**, and optionally choose the incoming transaction (for example, a Zelle from that person).
   - The linked incoming transaction gets `kind = 'reimbursement'`, so it is **not** counted as income.
5. The monthly expense number uses `my_amount`, so a $120 dinner where friends owe you $80 counts as $40 of spending.

### 5.9 Categorization and kind

Each transaction has a **category** (where the money went) and a **kind** (how it counts):

| kind | Counts as | Default source |
|---|---|---|
| `income` | Income | PFC primary `INCOME`, or any inflow not matched by another rule |
| `expense` | Expense (uses `my_amount`) | Any outflow by default |
| `refund` | Negative expense in its category | Inflow whose PFC primary is an expense category (for example, a merchant refund) |
| `transfer` | Excluded | PFC `TRANSFER_IN` / `TRANSFER_OUT` between **my own** accounts, and credit card payments (`LOAN_PAYMENTS` with the credit-card detailed category) |
| `reimbursement` | Excluded | Linked to a settled split |
| `excluded` | Excluded | Manual |

Effective value = `user_kind ?? rule_kind ?? plaid_derived_kind`, and the same for category.

**Trade-off to remember:** with only BofA linked, a payment from BofA checking to a card at **another** bank is a transfer to an unlinked account. Once that card is linked, its purchases are the real expenses and the payment must be `transfer`, otherwise you double count. Until then, you may prefer to leave that payment as `expense`. The default rule: credit card payments are `transfer` only if the receiving card account is linked; otherwise they are `expense` in a "Credit card payment" category. Zelle and Venmo to other people count as `expense` / `income` by default (not `transfer`), because they are real money in and out.

---

## 6. Data model (Postgres / Supabase)

Hello Interview **Data Modeling**: relational, normalized, one owner column (`user_id`) on every table for RLS. The only denormalization is `balance_snapshots`, a precomputed read path, because Plaid doesn't return balance history.

### 6.1 Conventions

- Money: `bigint` **cents**. `amount_cents > 0` means money **in**, `< 0` means money **out**. Mapping: `amount_cents = -Math.round(plaid.amount * 100)`.
- Dates: `txn_date date` = `plaid.authorized_date ?? plaid.date` (the day you actually spent). Also keep `posted_date = plaid.date`.
- IDs: `uuid` primary keys (`gen_random_uuid()`), plus Plaid IDs as unique text columns.
- Every table has `user_id uuid not null references auth.users on delete cascade`, `created_at`, `updated_at`.
- Keep the raw Plaid payload in `raw jsonb` for debugging and future fields.

### 6.2 Tables (DDL sketch — turn into Supabase migrations)

```sql
-- Plaid connections (one per bank login)
create table plaid_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  plaid_item_id text not null unique,
  institution_id text not null,
  institution_name text not null,
  access_token_enc text not null,            -- AES-256-GCM: iv.ciphertext.tag, base64
  cursor text,                               -- /transactions/sync cursor
  status text not null default 'active'
    check (status in ('active','login_required','expiring','revoked','error')),
  last_synced_at timestamptz,
  sync_locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, institution_id)           -- protects Trial Item slots
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  item_id uuid not null references plaid_items on delete cascade,
  plaid_account_id text not null unique,
  name text not null,
  official_name text,
  mask text,
  type text not null,                        -- depository | credit | loan | investment
  subtype text,                              -- checking | savings | credit card ...
  current_balance_cents bigint,
  available_balance_cents bigint,
  iso_currency_code text default 'USD',
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null,
  plaid_pfc_primary text,                    -- e.g. FOOD_AND_DRINK (null for custom)
  color text,
  is_income boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  account_id uuid not null references accounts on delete cascade,
  plaid_transaction_id text not null unique,
  pending_transaction_id text,               -- set on posted txns that replaced a pending one
  pending boolean not null default false,
  amount_cents bigint not null,              -- + in, - out
  iso_currency_code text default 'USD',
  txn_date date not null,
  posted_date date,
  name text not null,                        -- Plaid name / description
  merchant_name text,
  original_description text,
  payment_channel text,                      -- online | in store | other
  pfc_primary text,
  pfc_detailed text,
  pfc_confidence text,
  -- derived by sync (rules + Plaid)
  auto_category_id uuid references categories on delete set null,
  auto_kind text not null
    check (auto_kind in ('income','expense','refund','transfer','reimbursement','excluded')),
  -- user overrides (never touched by sync)
  user_category_id uuid references categories on delete set null,
  user_kind text
    check (user_kind in ('income','expense','refund','transfer','reimbursement','excluded')),
  notes text,
  raw jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table category_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  priority int not null default 100,         -- lower runs first
  match_field text not null check (match_field in ('merchant_name','name','pfc_detailed')),
  match_op text not null check (match_op in ('equals','contains','starts_with')),
  match_value text not null,
  set_category_id uuid references categories on delete cascade,
  set_kind text check (set_kind in ('income','expense','refund','transfer','reimbursement','excluded')),
  created_at timestamptz not null default now()
);

create table people (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  name text not null,
  venmo_handle text,
  phone_or_email text,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table splits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  transaction_id uuid references transactions on delete set null,
  person_id uuid not null references people on delete cascade,
  amount_cents bigint not null check (amount_cents > 0),   -- what they owe me
  status text not null default 'open'
    check (status in ('open','requested','settled','orphaned')),
  requested_at timestamptz,
  settled_at timestamptz,
  settlement_transaction_id uuid references transactions on delete set null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table balance_snapshots (
  account_id uuid not null references accounts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  snapshot_date date not null,
  current_balance_cents bigint,
  available_balance_cents bigint,
  primary key (account_id, snapshot_date)
);

create table sync_log (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete cascade,
  item_id uuid references plaid_items on delete cascade,
  source text not null check (source in ('webhook','cron','manual','link')),
  webhook_type text,
  webhook_code text,
  added int, modified int, removed int,
  error text,
  duration_ms int,
  created_at timestamptz not null default now()
);
```

Useful view:
```sql
create view v_transactions with (security_invoker = true) as
select t.*,
  coalesce(t.user_kind, t.auto_kind)               as kind,
  coalesce(t.user_category_id, t.auto_category_id) as category_id,
  t.amount_cents + coalesce((select sum(s.amount_cents) from splits s
       where s.transaction_id = t.id and s.status <> 'orphaned'), 0) as my_amount_cents
from transactions t;
```
(`amount_cents` is negative for spending, so adding what others owe moves it toward zero: −12000 + 8000 = −4000, my $40 share.)

### 6.3 Indexes (Hello Interview: **Database Indexing**)

Dashboard queries are date ranges per user, which is what B-tree indexes handle well.

```sql
create index on transactions (user_id, txn_date desc);
create index on transactions (account_id, txn_date desc);
create index on transactions (user_id, coalesce(user_category_id, auto_category_id), txn_date);
create index on transactions (pending_transaction_id) where pending_transaction_id is not null;
create index on splits (user_id, status);
create index on splits (person_id, status);
-- uniques already index: plaid_transaction_id, plaid_account_id, plaid_item_id
```

### 6.4 RLS

Enable RLS on **every** table, each with this policy pattern:
```sql
alter table transactions enable row level security;
create policy "owner" on transactions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
```
`plaid_items`: allow `select` on every column **except** `access_token_enc`. Do this by revoking column access from `authenticated` (`revoke select (access_token_enc) on plaid_items from authenticated;`), or expose a `v_plaid_items` view without it. Only the service role reads the token.

### 6.5 Report functions (SQL, `security invoker`)

- `monthly_summary(p_month date)` → `income_cents, expense_cents, refund_cents, net_cents, savings_rate`
- `spending_by_category(p_from date, p_to date)` → `category_id, name, total_cents, txn_count, prev_period_total_cents`
- `spending_by_merchant(p_from date, p_to date, p_limit int)`
- `monthly_trend(p_months int)` → one row per month: income, expense, net
- `owed_to_me()` → `person_id, name, open_cents, requested_cents, oldest_open_date`
- `apply_plaid_sync(item_id uuid, added jsonb, modified jsonb, removed jsonb, next_cursor text)` → `security definer`, **service role only** (section 5.3)

Expense math: `expense = -sum(my_amount_cents) where kind='expense'`, minus refunds. Income: `sum(amount_cents) where kind='income'`. `transfer`, `reimbursement` and `excluded` are ignored.

---

## 7. API endpoints

Hello Interview **API Design**: REST, JSON, cursor pagination, Supabase session cookie for auth. All `/api/*` routes are Next.js route handlers. Validate every body and query with **zod**.

Errors use `{ error: { code: string, message: string } }` with the right HTTP status.

### 7.1 Plaid / connections

| Method | Path | Auth | Body / query | Does |
|---|---|---|---|---|
| POST | `/api/plaid/link-token` | session | `{ mode: "create" } \| { mode: "update", itemId }` | Calls `/link/token/create`; returns `{ linkToken, expiration }` |
| POST | `/api/plaid/exchange` | session | `{ publicToken, institution: { id, name } }` | Duplicate check → exchange → store encrypted → `/accounts/get` → first sync; returns `{ itemId }` |
| GET | `/api/plaid/items` | session | – | Lists connections with status and `last_synced_at` (no token) |
| POST | `/api/plaid/items/:id/sync` | session | – | Manual refresh: `syncItem`; optional `?refresh=true` calls `/transactions/refresh` first |
| DELETE | `/api/plaid/items/:id` | session | `{ confirm: true }` | `/item/remove` and delete rows. The UI warns that this **does not** give the Trial slot back |
| POST | `/api/plaid/webhook` | Plaid JWT | Plaid payload | Section 5.4 |
| GET | `/api/cron/daily-sync` | `CRON_SECRET` | – | Section 5.6 |

### 7.2 Accounts and transactions

| Method | Path | Query / body | Returns |
|---|---|---|---|
| GET | `/api/accounts` | – | Accounts with balances |
| GET | `/api/accounts/balance-history` | `from, to, accountId?` | Snapshot series |
| GET | `/api/transactions` | `from, to, accountId?, categoryId?, kind?, q?, cursor?, limit≤100` | `{ items, nextCursor }`. Cursor = base64 of `(txn_date, id)`; keyset ordering `txn_date desc, id desc` |
| GET | `/api/transactions/:id` | – | Transaction with splits |
| PATCH | `/api/transactions/:id` | `{ userCategoryId?, userKind?, notes?, createRule?: { matchField, matchOp, matchValue } }` | Updated row. With `createRule`, also inserts a rule and applies it to past matching transactions that have **no** user override |

### 7.3 Reports

| Method | Path | Query | Returns |
|---|---|---|---|
| GET | `/api/reports/monthly` | `month=YYYY-MM` | `{ incomeCents, expenseCents, netCents, savingsRate, byCategory[], topMerchants[] }` |
| GET | `/api/reports/trend` | `months=12` | `[{ month, incomeCents, expenseCents, netCents }]` |
| GET | `/api/reports/category` | `categoryId, from, to` | That category's transactions and its total per month |

### 7.4 Categories and rules

| Method | Path | Notes |
|---|---|---|
| GET / POST | `/api/categories` | Create a custom category |
| PATCH / DELETE | `/api/categories/:id` | Delete re-points transactions to "Uncategorized" |
| GET / POST | `/api/rules` | |
| PATCH / DELETE | `/api/rules/:id` | |
| POST | `/api/rules/:id/apply` | Re-run one rule over history |

### 7.5 People and splits

| Method | Path | Body | Notes |
|---|---|---|---|
| GET / POST | `/api/people` | `{ name, venmoHandle?, phoneOrEmail? }` | |
| PATCH / DELETE | `/api/people/:id` | | |
| POST | `/api/transactions/:id/splits` | `{ splits: [{ personId, amountCents }] }` or `{ evenWith: [personId...], includeMe: true }` | Sum of splits must be ≤ \|amount\| |
| PATCH | `/api/splits/:id` | `{ status, settlementTransactionId?, note? }` | Settling with a transaction sets that transaction's `auto_kind = 'reimbursement'` (unless the user overrode its kind) |
| DELETE | `/api/splits/:id` | | |
| GET | `/api/splits` | `status=open,requested&personId?` | |
| GET | `/api/owed` | – | `owed_to_me()` totals per person |

---

## 8. Pages (UI)

| Route | Content |
|---|---|
| `/login` | Supabase Auth form |
| `/` (dashboard) | Month picker; cards for income, expenses, net and savings rate; donut of spending by category; top merchants; 12-month income vs expense bars; "Owed to me" total; connection status banner |
| `/transactions` | Filterable table, inline category and kind edit, split button |
| `/transactions/[id]` | Detail, notes, splits, "create rule from this" |
| `/categories` | Manage categories and rules |
| `/owed` | People with open and requested totals; mark requested or settled; link the repayment transaction |
| `/accounts` | Balances and the balance-over-time chart |
| `/settings/connections` | Link bank, reconnect (update mode), manual sync, last sync and errors, Item usage "n / 10" |
| `/oauth-redirect` | Re-opens Plaid Link with `receivedRedirectUri` |

---

## 9. Trade-offs

| Decision | Chosen | Alternative | Why |
|---|---|---|---|
| Aggregator | Plaid Trial | SimpleFIN ($15/yr), Teller | Free, best categorization (PFC), webhooks, OAuth for BofA. Costs: a hard 10-Item cap that never refunds, and a lock-in risk if you outgrow Trial |
| Sync trigger | Webhooks + daily cron | Cron only | Vercel Hobby cron is daily at most. Webhooks give updates within hours of Plaid seeing them. The cron catches missed webhooks (**Networking Essentials**: server-to-server HTTP push, no WebSockets needed) |
| Sync execution | Inline in the route with `after()` | Queue (Inngest, QStash, Supabase queues) | Tens of transactions per sync; a queue adds infrastructure for nothing. Move to a queue if syncs take more than about 30s or you add many Items |
| Atomic writes | Postgres function through RPC | Multiple supabase-js calls | supabase-js has no transactions; the cursor must commit with the data |
| Concurrency | `sync_locked_until` lease | Advisory locks | Works over PostgREST, survives crashes (the lease expires) |
| Consistency | Eventual | Strong | HI's **CAP Theorem**: strong consistency matters when you move money. Here we only read data that's already hours old |
| Money type | `bigint` cents | `numeric(12,2)` | No float drift in JavaScript; simple sums |
| Reports | Computed live in SQL functions | Materialized tables | At about 5k rows a year, queries take milliseconds (**Numbers to Know**). No cache invalidation problem (**Caching**: not needed) |
| Balance history | Daily snapshot table | None | Plaid has no historical balances; this is the one denormalized read path (**Data Modeling**) |
| Overrides | Separate `user_*` columns | Overwrite Plaid fields | Sync can safely re-upsert Plaid data without losing my edits |
| Token encryption | App-level AES-256-GCM (`node:crypto`) | Supabase Vault | Portable, testable, key in Vercel env. Vault is fine too; this keeps the decrypt path explicit in one file |
| Reads | Server components call `lib/queries` directly | Everything through `/api` | One less hop; RLS still applies because the user's client is used. `/api` is kept for client refetches |
| Sharding / replicas | None | – | HI **Sharding**: only when one instance hits its limits. Nowhere close |
| Auth | Supabase Auth, sign-ups closed | Clerk, NextAuth | Same vendor as the database, so RLS uses `auth.uid()` directly |

---

## 10. Security checklist

- [ ] `access_token` encrypted with AES-256-GCM. `TOKEN_ENCRYPTION_KEY` = 32 random bytes in base64, stored only in Vercel env. A new IV for every encryption.
- [ ] Decryption only in `lib/plaid/tokens.ts`, which only server code imports. Add `import "server-only"` to that file and to the service-client file.
- [ ] RLS on every table; `access_token_enc` not selectable by `authenticated`.
- [ ] Webhook JWT verification (section 5.4); reject anything that isn't verified with 401.
- [ ] Cron requires `CRON_SECRET`.
- [ ] Supabase sign-ups disabled, plus the `ALLOWED_EMAIL` middleware check.
- [ ] No Plaid secret or service key with a `NEXT_PUBLIC_` prefix.
- [ ] Never log access tokens or raw webhook bodies containing tokens.
- [ ] Separate Plaid keys per environment: `PLAID_ENV=sandbox` locally and in preview deployments; `production` only on the production deployment.

---

## 11. Tools and libraries

| Purpose | Tool |
|---|---|
| App | `next` (App Router), `react`, `typescript` (strict) |
| Supabase | `@supabase/supabase-js`, `@supabase/ssr`, Supabase CLI (migrations, `supabase gen types typescript`) |
| Plaid | `plaid` (official Node SDK), `react-plaid-link` |
| Webhook JWT | `jose` |
| Validation | `zod` |
| UI | Tailwind CSS, shadcn/ui |
| Charts | Recharts |
| Dates | `date-fns` |
| Tests | Vitest (unit: mapping, kind derivation, encryption, sync merge); Playwright later |
| Hosting | Vercel (cron in `vercel.json`) |
| Local webhooks | A tunnel (`ngrok` or `cloudflared`) pointing Plaid Sandbox webhooks at localhost |

---

## 12. Project structure

```
.
├── app/
│   ├── (auth)/login/page.tsx
│   ├── (app)/layout.tsx                 # nav + connection banner
│   ├── (app)/page.tsx                   # dashboard
│   ├── (app)/transactions/page.tsx
│   ├── (app)/transactions/[id]/page.tsx
│   ├── (app)/categories/page.tsx
│   ├── (app)/owed/page.tsx
│   ├── (app)/accounts/page.tsx
│   ├── (app)/settings/connections/page.tsx
│   ├── oauth-redirect/page.tsx
│   └── api/
│       ├── plaid/link-token/route.ts
│       ├── plaid/exchange/route.ts
│       ├── plaid/items/route.ts
│       ├── plaid/items/[id]/route.ts
│       ├── plaid/items/[id]/sync/route.ts
│       ├── plaid/webhook/route.ts
│       ├── cron/daily-sync/route.ts
│       ├── accounts/…  transactions/…  reports/…
│       ├── categories/…  rules/…  people/…  splits/…  owed/route.ts
├── lib/
│   ├── supabase/server.ts               # user client (cookies)
│   ├── supabase/browser.ts
│   ├── supabase/service.ts              # service role, server-only
│   ├── plaid/client.ts                  # PlaidApi configured from env
│   ├── plaid/tokens.ts                  # encrypt/decrypt, server-only
│   ├── plaid/webhookVerify.ts
│   ├── sync/syncItem.ts                 # section 5.3
│   ├── sync/mapTransaction.ts           # Plaid → row, sign flip, kind derivation
│   ├── sync/rules.ts
│   ├── queries/*.ts                     # read models used by pages + /api
│   ├── money.ts                         # cents helpers + formatting
│   └── validation/*.ts                  # zod schemas
├── components/                          # PlaidLinkButton, charts, tables
├── supabase/migrations/*.sql
├── proxy.ts
├── vercel.json
├── .env.example
└── DESIGN.md
```

---

## 13. Environment variables (`.env.example`)

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=          # or the publishable key
SUPABASE_SERVICE_ROLE_KEY=              # server only
ALLOWED_EMAIL=

PLAID_CLIENT_ID=
PLAID_SECRET=                           # per environment
PLAID_ENV=sandbox                       # sandbox | production
PLAID_WEBHOOK_URL=https://<domain>/api/plaid/webhook
PLAID_REDIRECT_URI=https://<domain>/oauth-redirect
PLAID_DAYS_REQUESTED=730

TOKEN_ENCRYPTION_KEY=                   # openssl rand -base64 32
CRON_SECRET=                            # openssl rand -hex 32
```

---

## 14. Build plan (milestones for Claude Code)

Each milestone ends in a working, deployable state. **Stay on Sandbox until M4.**

| # | Milestone | Done when |
|---|---|---|
| M0 | Scaffold: Next.js + TS strict + Tailwind + shadcn, Supabase project, CLI linked, `.env.example`, deploy to Vercel | Empty app deployed |
| M1 | Auth: `@supabase/ssr`, middleware, `/login`, `ALLOWED_EMAIL`, sign-ups disabled, category seeding trigger | Only my email can get in |
| M2 | Schema: all migrations from section 6, RLS, indexes, `v_transactions`, generated types | `supabase db reset` passes; RLS test shows user B sees nothing |
| M3 | Plaid Sandbox link + sync: link-token, exchange, encryption, `syncItem`, `apply_plaid_sync`, webhook with verification (tunnel), manual sync. Test with the Sandbox OAuth institution and a dynamic-transactions test user, and fire test webhooks with `/sandbox/item/fire_webhook` | Transactions appear; re-running sync creates no duplicates; pending→posted carries edits over |
| M4 | **Production BofA check (uses 1 of 10 Items):** register the redirect URI, set `PLAID_ENV=production` on the prod deployment, link BofA once | Real BofA accounts and 24 months of transactions in the database. If BofA is unavailable on Trial, stop and decide before going further |
| M5 | Dashboard: `monthly_summary`, category and merchant breakdown, trend chart | Monthly income, expense and net match a manual check of one month's statement |
| M6 | Transactions page: filters, keyset pagination, inline recategorize, kind override, rules | Editing survives the next sync |
| M7 | Splits: people, splits, Owed page, settle and link a repayment | A dinner split reduces that month's expense; the repayment isn't counted as income |
| M8 | Balances: snapshots in sync and cron, accounts page chart, `vercel.json` cron | A snapshot row appears daily |
| M9 | Hardening: re-auth update-mode flow, connection banners, sync_log viewer, Vitest coverage for mapping, kind derivation, encryption and sync merge | Simulated `ITEM_LOGIN_REQUIRED` → reconnect works without a new Item |

---

## 15. Rules for Claude Code

1. **Never** call Plaid production endpoints from local dev or tests. `PLAID_ENV` must be `sandbox` unless running in the Vercel production environment.
2. **Never** create a new Plaid Item to fix a connection. Use update mode.
3. Never write to `user_*` override columns from sync code.
4. All money is integer cents. Convert only at the edges (`lib/money.ts`). Positive means in.
5. Every new table gets `user_id`, RLS, a policy and indexes for its query pattern, all in the same migration.
6. Schema changes only go through `supabase/migrations`. Regenerate types after each one.
7. The service-role client only goes in `lib/supabase/service.ts`, and is used only by sync, webhook, cron and token storage.
8. Validate every route input with zod. Return `{ error: { code, message } }`.
9. Write unit tests for `mapTransaction` (sign flip, kind derivation, date choice) and the sync merge before building UI on top of them.
10. When unsure about a Plaid field or behaviour, check the current Plaid docs. Items marked *(verify)* in this file are known to need checking.

---

## 16. Open questions (decide later)

- Link the credit card when it's at a different bank? It uses another Item, but makes card spending accurate and lets card payments become `transfer`.
- Auto-suggest a settlement: match incoming Zelle or Venmo amounts to open splits for the same person and amount within 30 days.
- Budgets per category, and alerts (would need email or push).
- Moving off Plaid Trial if you ever need more than 10 logins (a paid plan, or SimpleFIN for some institutions).

---

## 17. References

- Plaid billing and Trial plan (10 Items, products included, `/item/remove` doesn't free slots): https://plaid.com/docs/account/billing/
- Plaid OAuth guide and Trial OAuth access: https://plaid.com/docs/link/oauth/ · https://support.plaid.com/hc/en-us/articles/15769780649751
- Plaid Transactions, `/transactions/sync`, webhooks, PFCv2: https://plaid.com/docs/transactions/ · https://plaid.com/docs/transactions/webhooks/ · https://plaid.com/docs/transactions/sync-migration/ · https://plaid.com/docs/transactions/pfc-migration/
- Vercel cron limits (Hobby: once a day, ±59 min): https://vercel.com/docs/cron-jobs/usage-and-pricing
- Hello Interview core concepts: https://www.hellointerview.com/learn/system-design/in-a-hurry/core-concepts
