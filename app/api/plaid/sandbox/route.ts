import { after } from "next/server";
import { z } from "zod";
import { Products, SandboxItemFireWebhookRequestWebhookCodeEnum } from "plaid/legacy";
import { requireApiUser, errorResponse, HttpError } from "@/lib/auth";
import { env } from "@/lib/env";
import { plaid, plaidErrorMessage } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { credsForItem, credsForUser, itemClientId } from "@/lib/plaid/credentials";
import { decryptToken, encryptToken } from "@/lib/plaid/tokens";
import { syncUntilReady, upsertAccounts } from "@/lib/sync/syncItem";
import { logPlaidItem } from "@/lib/plaid/limits";

export const maxDuration = 180; // room for the background sync after linking

// Sandbox-only helpers for testing without real banks. Disabled outside PLAID_ENV=sandbox.
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create") }),
  z.object({ action: z.literal("reset_login"), itemId: z.uuid() }),
  z.object({ action: z.literal("fire_webhook"), itemId: z.uuid() }),
]);

export async function POST(req: Request) {
  try {
    if (env.plaidEnv() !== "sandbox") throw new HttpError(404, "not_found", "Not available");
    const { user, supabase } = await requireApiUser();
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new HttpError(400, "bad_request", "Invalid body");
    const body = parsed.data;
    const db = serviceClient();

    if (body.action === "create") {
      const creds = await credsForUser(user);
      if (!creds) throw new HttpError(409, "needs_plaid_keys", "Add your own Plaid keys in Connections first.");
      const institution = { id: "ins_109508", name: "First Platypus Bank (Sandbox)" };
      const { data: dup } = await db.from("plaid_items").select("id").eq("user_id", user.id).eq("institution_id", institution.id).maybeSingle();
      if (dup) throw new HttpError(409, "already_linked", "The Sandbox test bank is already linked.");
      const pt = await plaid(creds).sandboxPublicTokenCreate({
        institution_id: institution.id,
        initial_products: [Products.Transactions, Products.Investments],
        options: {
          webhook: env.plaidWebhookUrl(),
          override_username: "user_transactions_dynamic",
          override_password: "any",
          transactions: { days_requested: env.plaidDaysRequested() },
        },
      });
      const ex = await plaid(creds).itemPublicTokenExchange({ public_token: pt.data.public_token });
      await logPlaidItem({ plaid_item_id: ex.data.item_id, user_id: user.id, plaid_client_id: itemClientId(creds), institution_id: institution.id });
      const { data: item, error } = await db
        .from("plaid_items")
        .insert({
          user_id: user.id,
          plaid_item_id: ex.data.item_id,
          institution_id: institution.id,
          institution_name: institution.name,
          access_token_enc: encryptToken(ex.data.access_token),
          plaid_client_id: itemClientId(creds),
        })
        .select("id, user_id")
        .single();
      if (error) throw new Error(error.message);
      const acc = await plaid(creds).accountsGet({ access_token: ex.data.access_token });
      await upsertAccounts(item, acc.data.accounts);
      // History takes a moment to prepare; keep syncing in the background after responding.
      after(() => syncUntilReady(item.id));
      return Response.json({ ok: true, itemId: item.id });
    }

    const { data: owned } = await supabase.from("plaid_items").select("id").eq("id", body.itemId).maybeSingle();
    if (!owned) throw new HttpError(404, "not_found", "Not found");
    const { data: item } = await db.from("plaid_items").select("user_id, plaid_client_id, access_token_enc").eq("id", body.itemId).single();
    const access_token = decryptToken(item!.access_token_enc);
    const client = plaid(await credsForItem(item!));

    if (body.action === "reset_login") {
      await client.sandboxItemResetLogin({ access_token });
      await db.from("plaid_items").update({ status: "login_required" }).eq("id", body.itemId);
      return Response.json({ ok: true });
    }
    await client.sandboxItemFireWebhook({ access_token, webhook_code: SandboxItemFireWebhookRequestWebhookCodeEnum.SyncUpdatesAvailable });
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e);
    return errorResponse(new HttpError(502, "plaid_error", plaidErrorMessage(e)));
  }
}
