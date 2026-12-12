import "server-only";
import { PersonalFinanceCategoryVersion, type Transaction, type RemovedTransaction, type AccountBase } from "plaid/legacy";
import { serviceClient } from "@/lib/supabase/service";
import { plaid, plaidErrorCode, plaidErrorMessage } from "@/lib/plaid/client";
import { decryptToken } from "@/lib/plaid/tokens";
import { credsForItem } from "@/lib/plaid/credentials";
import { refreshLiabilities } from "@/lib/plaid/liabilities";
import { refreshInvestments } from "@/lib/plaid/investments";
import { mapTransaction, type AccountInfo } from "@/lib/sync/mapTransaction";
import type { Rule } from "@/lib/sync/rules";
import { toCents } from "@/lib/money";
import { todayInTz } from "@/lib/dates";

export type SyncSource = "webhook" | "cron" | "manual" | "link";

type ItemRow = { id: string; user_id: string; access_token_enc: string; status: string; plaid_client_id: string | null; liabilities_status: string | null; liabilities_checked_at: string | null; relinked_at: string | null; has_transactions: boolean; investments_status: string | null; investments_checked_at: string | null };

const LOGIN_ERRORS = new Set(["ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "ACCESS_NOT_GRANTED", "INVALID_CREDENTIALS"]);

export async function upsertAccounts(item: { id: string; user_id: string }, accounts: AccountBase[]) {
  const db = serviceClient();
  if (accounts.length === 0) return;
  const rows = accounts.map((a) => ({
    user_id: item.user_id,
    item_id: item.id,
    plaid_account_id: a.account_id,
    name: a.name,
    official_name: a.official_name ?? null,
    mask: a.mask ?? null,
    type: String(a.type),
    subtype: a.subtype ? String(a.subtype) : null,
    current_balance_cents: a.balances.current == null ? null : toCents(a.balances.current),
    available_balance_cents: a.balances.available == null ? null : toCents(a.balances.available),
    credit_limit_cents: a.balances.limit == null ? null : toCents(a.balances.limit),
    iso_currency_code: a.balances.iso_currency_code ?? "USD",
  }));
  const { error } = await db.from("accounts").upsert(rows, { onConflict: "plaid_account_id" });
  if (error) throw new Error(`accounts upsert: ${error.message}`);
}

/** Write one balance row per account for "today" in the user's time zone. */
export async function snapshotBalances(userId: string, itemId?: string) {
  const db = serviceClient();
  const { data: settings } = await db.from("user_settings").select("timezone").eq("user_id", userId).maybeSingle();
  const today = todayInTz(settings?.timezone ?? "America/Los_Angeles");
  let q = db.from("accounts").select("id, user_id, current_balance_cents, available_balance_cents").eq("user_id", userId);
  if (itemId) q = q.eq("item_id", itemId);
  const { data: accounts, error } = await q;
  if (error) throw new Error(error.message);
  if (!accounts?.length) return;
  const rows = accounts.map((a) => ({
    account_id: a.id,
    user_id: a.user_id,
    snapshot_date: today,
    current_balance_cents: a.current_balance_cents,
    available_balance_cents: a.available_balance_cents,
  }));
  const { error: e2 } = await db.from("balance_snapshots").upsert(rows, { onConflict: "account_id,snapshot_date" });
  if (e2) throw new Error(e2.message);
}

async function loadContext(userId: string, itemId: string) {
  const db = serviceClient();
  const [cats, rules, accts] = await Promise.all([
    db.from("categories").select("id, plaid_key").eq("user_id", userId),
    db.from("category_rules").select("*").eq("user_id", userId),
    db.from("accounts").select("plaid_account_id, type, subtype").eq("item_id", itemId),
  ]);
  if (cats.error) throw new Error(cats.error.message);
  if (rules.error) throw new Error(rules.error.message);
  if (accts.error) throw new Error(accts.error.message);
  const categoryIdByKey = new Map<string, string>();
  for (const c of cats.data ?? []) if (c.plaid_key) categoryIdByKey.set(c.plaid_key, c.id);
  const accounts = new Map<string, AccountInfo>();
  for (const a of accts.data ?? []) accounts.set(a.plaid_account_id, { type: a.type, subtype: a.subtype });
  return { categoryIdByKey, rules: (rules.data ?? []) as Rule[], accounts };
}

/**
 * Pull everything new from Plaid for one Item and apply it atomically.
 * Safe to call any number of times; concurrent calls are skipped by a lease lock.
 */
const TRANSIENT_ERRORS = new Set(["INTERNAL_SERVER_ERROR", "PLANNED_MAINTENANCE", "RATE_LIMIT_EXCEEDED", "RATE_LIMIT"]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Right after linking, Plaid needs a few seconds to minutes to prepare history.
 * Webhooks normally announce it, but they can't reach a laptop, so poll for a while.
 */
export async function syncUntilReady(itemId: string, maxMs = 120_000) {
  const deadline = Date.now() + maxMs;
  for (let wait = 3000; ; wait = Math.min(wait * 2, 20_000)) {
    try {
      const r = await syncItem(itemId, "link");
      if ("updateStatus" in r && (r.updateStatus === "HISTORICAL_UPDATE_COMPLETE" || r.updateStatus === "investments_only")) return;
    } catch (e) {
      console.error("sync after link", plaidErrorMessage(e));
    }
    if (Date.now() + wait > deadline) return;
    await sleep(wait);
  }
}

export async function syncItem(itemId: string, source: SyncSource, meta: { webhookType?: string; webhookCode?: string } = {}) {
  const db = serviceClient();
  const started = Date.now();

  const { data: item, error: itemErr } = await db
    .from("plaid_items")
    .select("id, user_id, access_token_enc, status, plaid_client_id, liabilities_status, liabilities_checked_at, relinked_at, has_transactions, investments_status, investments_checked_at")
    .eq("id", itemId)
    .maybeSingle<ItemRow>();
  if (itemErr) throw new Error(itemErr.message);
  if (!item) throw new Error("Item not found");
  if (item.status === "disconnected" || item.status === "revoked") return { skipped: "inactive" as const };

  const { data: claim, error: claimErr } = await db.rpc("claim_sync", { p_item: itemId, p_seconds: 120 });
  if (claimErr) throw new Error(claimErr.message);
  const row = (claim as { claimed: boolean; item_cursor: string | null }[])[0];
  if (!row?.claimed) return { skipped: "locked" as const };

  const log = { added: 0, modified: 0, removed: 0, error: null as string | null };
  try {
    const accessToken = decryptToken(item.access_token_enc);
    const client = plaid(await credsForItem(item));

    // Accounts first: transactions reference them. Also refreshes balances.
    const acc = await client.accountsGet({ access_token: accessToken });
    await upsertAccounts(item, acc.data.accounts);
    // Credit card due dates and statements. Best effort; never blocks transaction sync.
    const force = source === "link" || source === "manual" || meta.webhookType === "HOLDINGS";
    await refreshLiabilities(client, accessToken, item, { force: source === "link" || source === "manual" });
    // Investment holdings and their values. Also best effort.
    const inv = await refreshInvestments(client, accessToken, item, { force });

    // Brokerage-only logins have no transactions to sync (and asking would add a billed product).
    if (!item.has_transactions) {
      if (item.status !== "active") await db.from("plaid_items").update({ status: "active", last_error: null }).eq("id", item.id);
      await db.from("plaid_items").update({ sync_locked_until: null, last_synced_at: new Date().toISOString() }).eq("id", item.id);
      await snapshotBalances(item.user_id, item.id);
      return { added: 0, modified: 0, removed: 0, updateStatus: inv === "pending" ? "investments_pending" : "investments_only" };
    }

    const ctx = await loadContext(item.user_id, item.id);

    const startCursor = row.item_cursor ?? undefined;
    let added: Transaction[] = [];
    let modified: Transaction[] = [];
    let removed: RemovedTransaction[] = [];
    let cursor = startCursor;
    let updateStatus: string | undefined;

    for (let attempt = 0; ; attempt++) {
      try {
        added = []; modified = []; removed = []; cursor = startCursor;
        let hasMore = true;
        while (hasMore) {
          const res = await client.transactionsSync({
            access_token: accessToken,
            cursor,
            count: 500,
            options: { include_original_description: true, personal_finance_category_version: PersonalFinanceCategoryVersion.V2 },
          });
          added.push(...res.data.added);
          modified.push(...res.data.modified);
          removed.push(...res.data.removed);
          hasMore = res.data.has_more;
          cursor = res.data.next_cursor;
          updateStatus = res.data.transactions_update_status;
        }
        break;
      } catch (e) {
        const code = plaidErrorCode(e);
        if (code === "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION" && attempt < 3) continue;
        // Plaid's own temporary failures: wait and try again (1s, 2s, 4s).
        if (code && TRANSIENT_ERRORS.has(code) && attempt < 3) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw e;
      }
    }

    const upserts = [...added, ...modified].map((t) => mapTransaction(t as never, ctx));
    // A re-linked bank sends its history again under new ids: pair those with the rows we
    // already have (keeping edits, reviews and splits) before inserting anything.
    if (item.relinked_at && Date.now() - Date.parse(item.relinked_at) < 30 * 86_400_000 && upserts.length) {
      const { error: adoptErr } = await db.rpc("relink_adopt_transactions", { p_item: item.id, p_new: upserts });
      if (adoptErr) throw new Error(`relink_adopt_transactions: ${adoptErr.message}`);
    }
    const { error: applyErr } = await db.rpc("apply_plaid_sync", {
      p_item: item.id,
      p_upserts: upserts,
      p_removed: removed.map((r) => r.transaction_id),
      p_cursor: cursor ?? "",
    });
    if (applyErr) throw new Error(`apply_plaid_sync: ${applyErr.message}`);

    log.added = added.length;
    log.modified = modified.length;
    log.removed = removed.length;

    if (item.status !== "active") {
      await db.from("plaid_items").update({ status: "active" }).eq("id", item.id);
    }
    await snapshotBalances(item.user_id, item.id);
    return { added: log.added, modified: log.modified, removed: log.removed, updateStatus };
  } catch (e) {
    log.error = plaidErrorMessage(e);
    const code = plaidErrorCode(e);
    await db
      .from("plaid_items")
      .update({
        sync_locked_until: null,
        last_error: log.error,
        ...(code && LOGIN_ERRORS.has(code) ? { status: "login_required" } : {}),
      })
      .eq("id", item.id);
    throw e;
  } finally {
    await db.from("sync_log").insert({
      user_id: item.user_id,
      item_id: item.id,
      source,
      webhook_type: meta.webhookType ?? null,
      webhook_code: meta.webhookCode ?? null,
      added: log.added,
      modified: log.modified,
      removed: log.removed,
      error: log.error,
      duration_ms: Date.now() - started,
    });
  }
}
