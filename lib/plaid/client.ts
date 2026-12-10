import "server-only";
import { createHash } from "node:crypto";
import { Configuration, PlaidApi, PlaidEnvironments } from "plaid/legacy";
import { env } from "@/lib/env";

export type PlaidCreds = {
  clientId: string;
  secret: string;
  env: "sandbox" | "production";
  /** True for the app's own keys (environment variables). */
  isApp: boolean;
};

export function appCreds(): PlaidCreds {
  return { clientId: env.plaidClientId(), secret: env.plaidSecret(), env: env.plaidEnv(), isApp: true };
}

const clients = new Map<string, PlaidApi>();

/** A Plaid API client for the given keys. Always pass the keys of the bank login's owner. */
export function plaid(creds: PlaidCreds): PlaidApi {
  const cacheKey = createHash("sha256").update(`${creds.env}|${creds.clientId}|${creds.secret}`).digest("hex");
  let c = clients.get(cacheKey);
  if (!c) {
    c = new PlaidApi(
      new Configuration({
        basePath: PlaidEnvironments[creds.env],
        baseOptions: {
          headers: {
            "PLAID-CLIENT-ID": creds.clientId,
            "PLAID-SECRET": creds.secret,
            "Plaid-Version": "2020-09-14",
          },
        },
      }),
    );
    clients.set(cacheKey, c);
  }
  return c;
}

/** Pull Plaid's error code out of an axios error, if any. */
export function plaidErrorCode(e: unknown): string | undefined {
  const data = (e as { response?: { data?: { error_code?: string } } })?.response?.data;
  return data?.error_code;
}

export function plaidErrorMessage(e: unknown): string {
  const data = (e as { response?: { data?: { error_code?: string; error_message?: string } } })?.response?.data;
  if (data?.error_code) return `${data.error_code}: ${data.error_message ?? ""}`.trim();
  return e instanceof Error ? e.message : String(e);
}
