import { timingSafeEqual } from "node:crypto";
import { serviceClient } from "@/lib/supabase/service";
import { syncItem, snapshotBalances } from "@/lib/sync/syncItem";
import { env } from "@/lib/env";

export const maxDuration = 300;

function authorized(req: Request) {
  const got = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${env.cronSecret()}`);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function GET(req: Request) {
  if (!authorized(req)) return Response.json({ error: { code: "unauthorized", message: "Bad cron secret" } }, { status: 401 });
  const db = serviceClient();
  const { data: items, error } = await db
    .from("plaid_items")
    .select("id, user_id, status")
    .in("status", ["active", "expiring", "error"]);
  if (error) return Response.json({ error: { code: "db", message: error.message } }, { status: 500 });

  const results: Record<string, unknown> = {};
  for (const item of items ?? []) {
    try {
      results[item.id] = await syncItem(item.id, "cron");
    } catch (e) {
      results[item.id] = { error: e instanceof Error ? e.message : String(e) };
    }
  }
  // Snapshot every user's balances even if a sync failed (uses last known balances).
  const users = new Set((items ?? []).map((i) => i.user_id));
  for (const u of users) await snapshotBalances(u).catch(() => {});
  return Response.json({ ok: true, results });
}
