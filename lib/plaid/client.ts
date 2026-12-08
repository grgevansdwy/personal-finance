import "server-only";
import { Configuration, PlaidApi, PlaidEnvironments } from "plaid/legacy";
import { env } from "@/lib/env";

let client: PlaidApi | null = null;

export function plaid(): PlaidApi {
  if (!client) {
    client = new PlaidApi(
      new Configuration({
        basePath: PlaidEnvironments[env.plaidEnv()],
        baseOptions: {
          headers: {
            "PLAID-CLIENT-ID": env.plaidClientId(),
            "PLAID-SECRET": env.plaidSecret(),
            "Plaid-Version": "2020-09-14",
          },
        },
      }),
    );
  }
  return client;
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
