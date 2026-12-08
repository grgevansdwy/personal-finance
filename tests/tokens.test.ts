import { describe, expect, it } from "vitest";
import { randomBytes } from "node:crypto";
import { encryptToken, decryptToken } from "@/lib/plaid/tokens";

const key = randomBytes(32).toString("base64");

describe("token encryption", () => {
  it("round-trips with a fresh IV each time", () => {
    const a = encryptToken("access-sandbox-123", key);
    const b = encryptToken("access-sandbox-123", key);
    expect(a).not.toBe(b);
    expect(decryptToken(a, key)).toBe("access-sandbox-123");
  });
  it("rejects tampering and wrong keys", () => {
    const enc = encryptToken("secret", key);
    const [iv, ct, tag] = enc.split(".");
    const flipped = Buffer.from(ct, "base64"); flipped[0] ^= 1;
    expect(() => decryptToken([iv, flipped.toString("base64"), tag].join("."), key)).toThrow();
    expect(() => decryptToken(enc, randomBytes(32).toString("base64"))).toThrow();
  });
  it("requires a 32-byte key", () => {
    expect(() => encryptToken("x", randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
  });
});
