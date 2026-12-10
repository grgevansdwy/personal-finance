import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { decodeProtectedHeader, importJWK, jwtVerify, type JWK } from "jose";
import { plaid, type PlaidCreds } from "@/lib/plaid/client";

const keyCache = new Map<string, { key: CryptoKey | Uint8Array; expiredAt: number | null }>();

async function getKey(kid: string, creds: PlaidCreds) {
  const cacheKey = `${creds.clientId}:${kid}`;
  const cached = keyCache.get(cacheKey);
  if (cached && (cached.expiredAt === null || cached.expiredAt > Date.now() / 1000)) return cached.key;
  const res = await plaid(creds).webhookVerificationKeyGet({ key_id: kid });
  const jwk = res.data.key as unknown as JWK & { expired_at?: number | null };
  if (jwk.expired_at) throw new Error("Webhook verification key has expired");
  const key = await importJWK(jwk, "ES256");
  keyCache.set(cacheKey, { key, expiredAt: jwk.expired_at ?? null });
  return key;
}

/**
 * Throws if the Plaid-Verification JWT doesn't match the raw body. `creds` are the keys of
 * the Plaid account that owns the bank login the webhook is about.
 */
export async function verifyPlaidWebhook(rawBody: string, jwt: string | null, creds: PlaidCreds): Promise<void> {
  if (!jwt) throw new Error("Missing Plaid-Verification header");
  const header = decodeProtectedHeader(jwt);
  if (header.alg !== "ES256" || !header.kid) throw new Error("Unexpected webhook JWT header");
  const key = await getKey(header.kid, creds);
  const { payload } = await jwtVerify(jwt, key, { algorithms: ["ES256"], maxTokenAge: "5 min" });
  const expected = String(payload.request_body_sha256 ?? "");
  const actual = createHash("sha256").update(rawBody, "utf8").digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("Webhook body hash mismatch");
}
