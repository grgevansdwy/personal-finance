import { after } from "next/server";
import { verifyPlaidWebhook } from "@/lib/plaid/webhookVerify";
import { serviceClient } from "@/lib/supabase/service";
import { syncItem } from "@/lib/sync/syncItem";

export const maxDuration = 60;

type Hook = { webhook_type?: string; webhook_code?: string; item_id?: string; error?: { error_code?: string } | null };

export async function POST(req: Request) {
  const raw = await req.text();
  try {
    await verifyPlaidWebhook(raw, req.headers.get("plaid-verification"));
  } catch (e) {
    console.warn("Rejected webhook:", e instanceof Error ? e.message : e);
    return Response.json({ error: { code: "unauthorized", message: "Invalid signature" } }, { status: 401 });
  }

  const hook = JSON.parse(raw) as Hook;
  const db = serviceClient();
  const { data: item } = await db
    .from("plaid_items")
    .select("id, user_id")
    .eq("plaid_item_id", hook.item_id ?? "")
    .maybeSingle();
  if (!item) return Response.json({ ok: true, ignored: "unknown item" });

  const type = hook.webhook_type ?? "";
  const code = hook.webhook_code ?? "";
  const setStatus = (status: string) => db.from("plaid_items").update({ status }).eq("id", item.id);

  if (type === "TRANSACTIONS" && (code === "SYNC_UPDATES_AVAILABLE" || code === "DEFAULT_UPDATE" || code === "INITIAL_UPDATE" || code === "HISTORICAL_UPDATE")) {
    after(async () => {
      try {
        await syncItem(item.id, "webhook", { webhookType: type, webhookCode: code });
      } catch (e) {
        console.error("webhook sync failed", e instanceof Error ? e.message : e);
      }
    });
    return Response.json({ ok: true });
  }

  if (type === "ITEM") {
    if (code === "ERROR" && hook.error?.error_code === "ITEM_LOGIN_REQUIRED") await setStatus("login_required");
    else if (code === "ERROR") await setStatus("error");
    else if (code === "PENDING_DISCONNECT" || code === "PENDING_EXPIRATION") await setStatus("expiring");
    else if (code === "LOGIN_REPAIRED") await setStatus("active");
    else if (code === "USER_PERMISSION_REVOKED" || code === "USER_ACCOUNT_REVOKED") await setStatus("revoked");
  }

  await db.from("sync_log").insert({ user_id: item.user_id, item_id: item.id, source: "webhook", webhook_type: type, webhook_code: code });
  return Response.json({ ok: true });
}
