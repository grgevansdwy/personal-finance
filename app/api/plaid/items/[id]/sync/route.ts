import { requireApiUser, errorResponse, HttpError } from "@/lib/auth";
import { syncItem } from "@/lib/sync/syncItem";
import { plaid, plaidErrorMessage } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { credsForItem } from "@/lib/plaid/credentials";
import { decryptToken } from "@/lib/plaid/tokens";

export const maxDuration = 60;

export async function POST(req: Request, ctx: RouteContext<"/api/plaid/items/[id]/sync">) {
  try {
    const { supabase } = await requireApiUser();
    const { id } = await ctx.params;
    const { data: owned } = await supabase.from("plaid_items").select("id").eq("id", id).maybeSingle();
    if (!owned) throw new HttpError(404, "not_found", "Connection not found");

    const url = new URL(req.url);
    if (url.searchParams.get("reconnected") === "1") {
      await serviceClient().from("plaid_items").update({ status: "active", last_error: null }).eq("id", id);
    }
    if (url.searchParams.get("refresh") === "1") {
      const { data } = await serviceClient().from("plaid_items").select("user_id, plaid_client_id, access_token_enc").eq("id", id).single();
      await plaid(await credsForItem(data!)).transactionsRefresh({ access_token: decryptToken(data!.access_token_enc) }).catch(() => {});
    }
    try {
      const result = await syncItem(id, "manual");
      return Response.json(result);
    } catch (e) {
      throw new HttpError(502, "sync_failed", plaidErrorMessage(e));
    }
  } catch (e) {
    return errorResponse(e);
  }
}
