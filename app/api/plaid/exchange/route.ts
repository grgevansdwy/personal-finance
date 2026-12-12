import { after } from "next/server";
import { z } from "zod";
import type { AccountBase } from "plaid/legacy";
import { requireApiUser, errorResponse, HttpError } from "@/lib/auth";
import { plaid, plaidErrorMessage } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { credsForUser, itemClientId } from "@/lib/plaid/credentials";
import { encryptToken } from "@/lib/plaid/tokens";
import { syncUntilReady, upsertAccounts } from "@/lib/sync/syncItem";
import { logPlaidItem } from "@/lib/plaid/limits";

export const maxDuration = 180; // room for the background sync after linking

const Body = z.object({
  publicToken: z.string().min(1),
  institution: z.object({ id: z.string().min(1), name: z.string().min(1) }),
});

/**
 * Point the old account rows of a re-linked bank at the new Plaid account ids, matched by
 * type + subtype + last 4 digits, so balances history and transactions stay on them.
 */
async function adoptAccounts(itemId: string, fresh: AccountBase[]) {
  const db = serviceClient();
  const { data: old } = await db.from("accounts").select("id, plaid_account_id, type, subtype, mask").eq("item_id", itemId);
  const freshIds = new Set(fresh.map((a) => a.account_id));
  const unclaimed = (old ?? []).filter((o) => !freshIds.has(o.plaid_account_id));
  const key = (type: string, subtype: string | null, mask: string | null) => `${type}|${subtype ?? ""}|${mask ?? ""}`;
  for (const a of fresh) {
    if (!a.mask) continue;
    const k = key(String(a.type), a.subtype ? String(a.subtype) : null, a.mask);
    const matches = unclaimed.filter((o) => key(o.type, o.subtype, o.mask) === k);
    if (matches.length !== 1) continue; // ambiguous or new: leave it to upsertAccounts
    const { error } = await db.from("accounts").update({ plaid_account_id: a.account_id }).eq("id", matches[0].id);
    if (error) throw new Error(`adopt account: ${error.message}`);
    unclaimed.splice(unclaimed.indexOf(matches[0]), 1);
  }
}

export async function POST(req: Request) {
  try {
    const { user } = await requireApiUser();
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new HttpError(400, "bad_request", "Invalid body");
    const { publicToken, institution } = parsed.data;
    const db = serviceClient();
    const creds = await credsForUser(user);
    if (!creds) throw new HttpError(409, "needs_plaid_keys", "Add your own Plaid keys in Connections before connecting a bank.");

    const { data: existing } = await db
      .from("plaid_items")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("institution_id", institution.id)
      .maybeSingle();

    let accessToken: string;
    let plaidItemId: string;
    try {
      const ex = await plaid(creds).itemPublicTokenExchange({ public_token: publicToken });
      accessToken = ex.data.access_token;
      plaidItemId = ex.data.item_id;
    } catch (e) {
      throw new HttpError(502, "plaid_error", plaidErrorMessage(e));
    }
    // Plaid counts this login from now on, whatever happens next.
    await logPlaidItem({ plaid_item_id: plaidItemId, user_id: user.id, plaid_client_id: itemClientId(creds), institution_id: institution.id });
    // Brokerage-only logins (linked for Investments) have no transactions to sync.
    const products = await plaid(creds).itemGet({ access_token: accessToken }).then((r) => r.data.item.products.map(String)).catch(() => ["transactions"]);
    const hasTransactions = products.includes("transactions");

    if (existing && (existing.status === "disconnected" || existing.status === "revoked")) {
      // Linking a disconnected bank again: reuse its row so history, edits and splits stay.
      const { error: upErr } = await db
        .from("plaid_items")
        .update({
          plaid_item_id: plaidItemId,
          access_token_enc: encryptToken(accessToken),
          plaid_client_id: itemClientId(creds),
          institution_name: institution.name,
          status: "active",
          last_error: null,
          cursor: null,
          relinked_at: new Date().toISOString(),
          has_transactions: hasTransactions,
          investments_status: null,
          investments_checked_at: null,
          liabilities_status: null,
          liabilities_checked_at: null,
        })
        .eq("id", existing.id);
      if (upErr) throw new Error(upErr.message);
      const item = { id: existing.id, user_id: user.id };
      const acc = await plaid(creds).accountsGet({ access_token: accessToken });
      await adoptAccounts(item.id, acc.data.accounts);
      await upsertAccounts(item, acc.data.accounts);
      // The old connection's pending charges will never update; the new one re-sends them.
      await db.from("transactions").update({ removed_at: new Date().toISOString() })
        .in("account_id", (await db.from("accounts").select("id").eq("item_id", item.id)).data?.map((a) => a.id) ?? [])
        .eq("pending", true).is("removed_at", null);
      after(() => syncUntilReady(item.id));
      return Response.json({ itemId: item.id, relinked: true });
    }

    if (existing) {
      // Duplicate bank: the slot is already spent, but don't leave a second Item active.
      await plaid(creds).itemRemove({ access_token: accessToken }).catch(() => {});
      throw new HttpError(409, "already_linked", `${institution.name} is already linked. Press Reconnect on it in Connections to add accounts (including investments) without using another login.`);
    }

    const { data: item, error } = await db
      .from("plaid_items")
      .insert({
        user_id: user.id,
        plaid_item_id: plaidItemId,
        institution_id: institution.id,
        institution_name: institution.name,
        access_token_enc: encryptToken(accessToken),
        plaid_client_id: itemClientId(creds),
        has_transactions: hasTransactions,
      })
      .select("id, user_id")
      .single();
    if (error) throw new Error(error.message);

    const acc = await plaid(creds).accountsGet({ access_token: accessToken });
    await upsertAccounts(item, acc.data.accounts);

    // First sync turns on SYNC_UPDATES_AVAILABLE webhooks. Data may still be preparing; that's fine.
    // History takes a moment to prepare; keep syncing in the background after responding.
    after(() => syncUntilReady(item.id));

    return Response.json({ itemId: item.id });
  } catch (e) {
    return errorResponse(e);
  }
}
