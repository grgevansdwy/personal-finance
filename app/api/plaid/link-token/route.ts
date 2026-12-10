import { z } from "zod";
import { CountryCode, Products, type LinkTokenCreateRequest } from "plaid/legacy";
import { requireApiUser, errorResponse, HttpError } from "@/lib/auth";
import { plaid, plaidErrorCode, plaidErrorMessage } from "@/lib/plaid/client";
import { serviceClient } from "@/lib/supabase/service";
import { decryptToken } from "@/lib/plaid/tokens";
import { env } from "@/lib/env";
import { bankLoginsUsed, BANK_LOGIN_LIMIT } from "@/lib/plaid/limits";
import { credsForItem, credsForUser, itemClientId } from "@/lib/plaid/credentials";
import type { PlaidCreds } from "@/lib/plaid/client";

const Body = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("create") }),
  z.object({ mode: z.literal("update"), itemId: z.uuid() }),
]);

export async function POST(req: Request) {
  try {
    const { user, supabase } = await requireApiUser();
    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) throw new HttpError(400, "bad_request", "Invalid body");
    const body = parsed.data;

    const base: LinkTokenCreateRequest = {
      user: { client_user_id: user.id },
      client_name: "Finance Dashboard",
      language: "en",
      country_codes: [CountryCode.Us],
      webhook: env.plaidWebhookUrl(),
      redirect_uri: env.plaidRedirectUri(),
    };

    let request: LinkTokenCreateRequest;
    let creds: PlaidCreds;
    if (body.mode === "create") {
      const mine = await credsForUser(user);
      if (!mine) throw new HttpError(409, "needs_plaid_keys", "Add your own Plaid keys in Settings before connecting a bank.");
      creds = mine;
      if (env.plaidEnv() === "production" && (await bankLoginsUsed(itemClientId(creds))) >= BANK_LOGIN_LIMIT) {
        throw new HttpError(409, "limit_reached", `All ${BANK_LOGIN_LIMIT} bank logins on this Plaid account are used. Use Reconnect on an existing bank instead.`);
      }
      request = {
        ...base,
        products: [Products.Transactions],
        transactions: { days_requested: env.plaidDaysRequested() },
      };
    } else {
      // Ownership check through RLS, then read the token with the service client.
      const { data: owned } = await supabase.from("plaid_items").select("id").eq("id", body.itemId).maybeSingle();
      if (!owned) throw new HttpError(404, "not_found", "Connection not found");
      const { data: item } = await serviceClient().from("plaid_items").select("user_id, plaid_client_id, access_token_enc").eq("id", body.itemId).single();
      creds = await credsForItem(item!);
      request = { ...base, access_token: decryptToken(item!.access_token_enc) };
    }

    try {
      const res = await plaid(creds).linkTokenCreate(request);
      return Response.json({ linkToken: res.data.link_token, expiration: res.data.expiration });
    } catch (e) {
      // A personal Plaid account that hasn't registered our redirect link: retry without it.
      // On a computer, Plaid then opens bank sign-in (OAuth) in a pop-up instead of redirecting.
      if (!creds.isApp && request.redirect_uri && plaidErrorCode(e) === "INVALID_FIELD" && /redirect/i.test(plaidErrorMessage(e))) {
        console.warn("Personal Plaid account rejected redirect_uri; retrying without it");
        try {
          const res = await plaid(creds).linkTokenCreate({ ...request, redirect_uri: undefined });
          return Response.json({ linkToken: res.data.link_token, expiration: res.data.expiration });
        } catch (e2) {
          throw new HttpError(502, "plaid_error", plaidErrorMessage(e2));
        }
      }
      throw new HttpError(502, "plaid_error", plaidErrorMessage(e));
    }
  } catch (e) {
    return errorResponse(e);
  }
}
