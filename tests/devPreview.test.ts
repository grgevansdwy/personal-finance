import { describe, expect, it } from "vitest";
import { isDevPreviewPath } from "@/lib/dev/preview";

describe("isDevPreviewPath", () => {
  it("opens the preview without sign-in only on a development server", () => {
    expect(isDevPreviewPath("/dev/screens/cards", "development")).toBe(true);
    expect(isDevPreviewPath("/dev/screens/cards", "production")).toBe(false);
    expect(isDevPreviewPath("/dev/screens/cards", undefined)).toBe(false);
    expect(isDevPreviewPath("/investments", "development")).toBe(false);
  });
});
