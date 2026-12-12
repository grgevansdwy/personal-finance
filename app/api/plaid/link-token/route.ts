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
  // kind "investment" = a brokerage or retirement login (Robinhood, Fidelity, a 401(k)…).
  z.object({ mode: z.literal("create"), kind: z.enum(["bank", "investment"]).default("bank") }),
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
      if (!mine) throw new HttpError(409, "needs_plaid_keys", "Add your own Plaid keys in Connections before connecting a bank.");
      creds = mine;
      if (env.plaidEnv() === "production" && (await bankLoginsUsed(itemClientId(creds))) >= BANK_LOGIN_LIMIT) {
        throw new HttpError(409, "limit_reached", `All ${BANK_LOGIN_LIMIT} bank logins on this Plaid account are used. Use Reconnect on an existing bank instead.`);
      }
      request =
        body.kind === "investment"
          ? {
              ...base,
              // Only brokerages that support holdings are listed; no transactions product.
              products: [Products.Investments],
            }
          : {
              ...base,
              products: [Products.Transactions],
              // Card due dates, and holdings for any investment accounts at the same bank.
              optional_products: [Products.Liabilities, Products.Investments],
              transactions: { days_requested: env.plaidDaysRequested() },
            };
    } else {
      // Ownership check through RLS, then read the token with the service client.
      const { data: owned } = await supabase.from("plaid_items").select("id").eq("id", body.itemId).maybeSingle();
      if (!owned) throw new HttpError(404, "not_found", "Connection not found");
      const db = serviceClient();
      const { data: item } = await db.from("plaid_items").select("user_id, plaid_client_id, access_token_enc, liabilities_status, investments_status").eq("id", body.itemId).single();
      creds = await credsForItem(item!);
      // Account selection lets Reconnect add accounts (e.g. a brokerage at the same bank)
      // without spending a new bank login.
      request = { ...base, access_token: decryptToken(item!.access_token_enc), update: { account_selection_enabled: true } };
      // Ask for permission to share card details if this bank has cards and we don't have it yet.
      const { data: types } = await db.from("accounts").select("type").eq("item_id", body.itemId);
      const has = (t: string) => (types ?? []).some((a) => a.type === t);
      const extra: Products[] = [];
      if (has("credit") && item!.liabilities_status !== "ok") extra.push(Products.Liabilities);
      if (has("investment") && item!.investments_status !== "ok") extra.push(Products.Investments);
      if (extra.length) request.additional_consented_products = extra;
    }

    const client = plaid(creds);
    // Fall back step by step rather than fail: card details are extra, and a personal Plaid
    // account may not have registered our redirect link (bank sign-in then opens in a pop-up).
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await client.linkTokenCreate(request);
        return Response.json({ linkToken: res.data.link_token, expiration: res.data.expiration });
      } catch (e) {
        const code = plaidErrorCode(e);
        const msg = plaidErrorMessage(e);
        const asksCards = !!(request.optional_products?.length || request.additional_consented_products?.length);
        if (asksCards && (code === "INVALID_PRODUCT" || code === "PRODUCT_NOT_ENABLED" || /liabilit|investment|consented_products|optional_products/i.test(msg))) {
          console.warn("Plaid account can't request extra products; continuing without:", code);
          request = { ...request, optional_products: undefined, additional_consented_products: undefined };
          continue;
        }
        if (!creds.isApp && request.redirect_uri && code === "INVALID_FIELD" && /redirect/i.test(msg)) {
          console.warn("Personal Plaid account rejected redirect_uri; retrying without it");
          request = { ...request, redirect_uri: undefined };
          continue;
        }
        if (request.products?.includes(Products.Investments) && (code === "INVALID_PRODUCT" || code === "PRODUCT_NOT_ENABLED")) {
          throw new HttpError(409, "investments_not_enabled", "Investments isn't turned on for this Plaid account yet. Request it in Plaid's dashboard (Production access), then try again.");
        }
        throw new HttpError(502, "plaid_error", msg);
      }
    }
    throw new HttpError(502, "plaid_error", "Couldn't start Plaid Link");
  } catch (e) {
    return errorResponse(e);
  }
}
