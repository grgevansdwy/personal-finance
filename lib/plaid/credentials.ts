import "server-only";
import { CountryCode } from "plaid/legacy";
import { env } from "@/lib/env";
import { serviceClient } from "@/lib/supabase/service";
import { decryptToken, encryptToken } from "@/lib/plaid/tokens";
import { appCreds, plaid, plaidErrorCode, plaidErrorMessage, type PlaidCreds } from "@/lib/plaid/client";

/** The first email in ALLOWED_EMAIL owns the app; their banks use the app's Plaid keys. */
export function isAppOwner(email: string | null | undefined): boolean {
  return !!email && env.allowedEmails()[0] === email.toLowerCase();
}

async function storedCreds(userId: string): Promise<PlaidCreds | null> {
  const plaidEnv = env.plaidEnv();
  const { data, error } = await serviceClient()
    .from("plaid_credentials")
    .select("client_id, secret_enc")
    .eq("user_id", userId)
    .eq("plaid_env", plaidEnv)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return { clientId: data.client_id, secret: decryptToken(data.secret_enc), env: plaidEnv, isApp: false };
}

/**
 * Keys to use when this person connects a new bank: their own if they saved some,
 * otherwise the app's keys for the app owner, otherwise none (they must add keys first).
 */
export async function credsForUser(user: { id: string; email?: string | null }): Promise<PlaidCreds | null> {
  const own = await storedCreds(user.id);
  if (own) return own;
  return isAppOwner(user.email) ? appCreds() : null;
}

/** Keys for an existing bank login: always the Plaid account that created it. */
export async function credsForItem(item: { user_id: string; plaid_client_id: string | null }): Promise<PlaidCreds> {
  if (!item.plaid_client_id) return appCreds();
  const own = await storedCreds(item.user_id);
  if (!own || own.clientId !== item.plaid_client_id) {
    throw new Error("The Plaid keys that connected this bank were removed or changed. Add them again in Connections.");
  }
  return own;
}

/** Value to store in plaid_items.plaid_client_id for a new bank login. */
export const itemClientId = (creds: PlaidCreds) => (creds.isApp ? null : creds.clientId);

/** Calls Plaid with the keys to make sure they work before saving them. */
export async function checkCreds(creds: PlaidCreds): Promise<string | null> {
  try {
    await plaid(creds).institutionsGet({ count: 1, offset: 0, country_codes: [CountryCode.Us] });
    return null;
  } catch (e) {
    const code = plaidErrorCode(e);
    if (code === "INVALID_API_KEYS") return `Plaid rejected these keys. Check that the Client ID and the ${creds.env} secret are copied exactly.`;
    return `Couldn't check the keys with Plaid: ${plaidErrorMessage(e)}`;
  }
}

export async function saveCreds(userId: string, clientId: string, secret: string): Promise<void> {
  const { error } = await serviceClient()
    .from("plaid_credentials")
    .upsert(
      { user_id: userId, plaid_env: env.plaidEnv(), client_id: clientId, secret_enc: encryptToken(secret) },
      { onConflict: "user_id,plaid_env" },
    );
  if (error) throw new Error(error.message);
}
