import { after } from "next/server";
import { z } from "zod";
import { requireApiUser, errorResponse, HttpError } from "@/lib/auth";
import { plaid, plaidErrorMessage } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { encryptToken } from "@/lib/plaid/tokens";
import { syncUntilReady, upsertAccounts } from "@/lib/sync/syncItem";

export const maxDuration = 180; // room for the background sync after linking

const Body = z.object({
  publicToken: z.string().min(1),
  institution: z.object({ id: z.string().min(1), name: z.string().min(1) }),
});

export async function POST(req: Request) {
  try {
    const { user } = await requireApiUser();
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new HttpError(400, "bad_request", "Invalid body");
    const { publicToken, institution } = parsed.data;
    const db = serviceClient();

    const { data: existing } = await db
      .from("plaid_items")
      .select("id, status")
      .eq("user_id", user.id)
      .eq("institution_id", institution.id)
      .maybeSingle();

    let accessToken: string;
    let plaidItemId: string;
    try {
      const ex = await plaid().itemPublicTokenExchange({ public_token: publicToken });
      accessToken = ex.data.access_token;
      plaidItemId = ex.data.item_id;
    } catch (e) {
      throw new HttpError(502, "plaid_error", plaidErrorMessage(e));
    }

    if (existing) {
      // Duplicate bank: the slot is already spent, but don't leave a second Item active.
      await plaid().itemRemove({ access_token: accessToken }).catch(() => {});
      throw new HttpError(409, "already_linked", `${institution.name} is already linked. Use Reconnect instead.`);
    }

    const { data: item, error } = await db
      .from("plaid_items")
      .insert({
        user_id: user.id,
        plaid_item_id: plaidItemId,
        institution_id: institution.id,
        institution_name: institution.name,
        access_token_enc: encryptToken(accessToken),
      })
      .select("id, user_id")
      .single();
    if (error) throw new Error(error.message);

    const acc = await plaid().accountsGet({ access_token: accessToken });
    await upsertAccounts(item, acc.data.accounts);

    // First sync turns on SYNC_UPDATES_AVAILABLE webhooks. Data may still be preparing; that's fine.
    // History takes a moment to prepare; keep syncing in the background after responding.
    after(() => syncUntilReady(item.id));

    return Response.json({ itemId: item.id });
  } catch (e) {
    return errorResponse(e);
  }
}
