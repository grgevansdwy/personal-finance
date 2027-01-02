"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { applyRules, ruleMatches, type Rule } from "@/lib/sync/rules";
import { splitEvenly } from "@/lib/money";
import { serviceClient } from "@/lib/supabase/service";
import { checkCreds, saveCreds } from "@/lib/plaid/credentials";
import { safeTz } from "@/lib/dates";
import { env } from "@/lib/env";
import { INTRO_VERSION } from "@/lib/intro";
import { AUTOPAY_MODES, type AutopayMode } from "@/lib/networth";

export type ActionResult = { ok: true; message?: string } | { ok: false, error: string };

const ok = (message?: string): ActionResult => ({ ok: true, message });
const fail = (error: string): ActionResult => ({ ok: false, error });

function done(): void {
  revalidatePath("/", "layout");
}

const uuid = z.uuid();
const uuids = z.array(z.uuid()).min(1).max(1000);

// ---------------------------------------------------------------------------
// transactions
// ---------------------------------------------------------------------------

/** counted=true -> income/expense by direction; false -> excluded. null resets to automatic. */
async function countedToKinds(db: Awaited<ReturnType<typeof requireUser>>["supabase"], ids: string[], counted: boolean | null) {
  if (counted === null) {
    const { error } = await db.from("transactions").update({ user_kind: null }).in("id", ids);
    return error?.message;
  }
  if (!counted) {
    const { error } = await db.from("transactions").update({ user_kind: "excluded" }).in("id", ids);
    return error?.message;
  }
  const { data, error } = await db.from("transactions").select("id, amount_cents, user_amount_cents").in("id", ids);
  if (error) return error.message;
  const amt = (t: { amount_cents: number; user_amount_cents: number | null }) => t.user_amount_cents ?? t.amount_cents;
  const inflow = (data ?? []).filter((t) => amt(t) > 0).map((t) => t.id);
  const outflow = (data ?? []).filter((t) => amt(t) <= 0).map((t) => t.id);
  if (inflow.length) {
    const r = await db.from("transactions").update({ user_kind: "income" }).in("id", inflow);
    if (r.error) return r.error.message;
  }
  if (outflow.length) {
    const r = await db.from("transactions").update({ user_kind: "expense" }).in("id", outflow);
    if (r.error) return r.error.message;
  }
}

const BulkInput = z.object({
  ids: uuids,
  categoryId: z.uuid().nullable().optional(),
  counted: z.boolean().nullable().optional(),
  reviewed: z.boolean().optional(),
  notes: z.string().max(2000).nullable().optional(),
  /** Custom display name; empty string or null resets to the bank's name. */
  name: z.string().max(120).nullable().optional(),
  /** Corrected date (YYYY-MM-DD); null resets to the bank's date. */
  date: z.iso.date().nullable().optional(),
  /** Corrected signed amount in cents (negative = money out); null resets. Single transaction only. */
  amountCents: z.number().int().refine((n) => n !== 0 && Math.abs(n) < 1e11).nullable().optional(),
});

export async function updateTransactions(input: z.input<typeof BulkInput>): Promise<ActionResult> {
  const parsed = BulkInput.safeParse(input);
  if (!parsed.success) return fail("Invalid input");
  const { supabase } = await requireUser();
  const { ids, categoryId, counted, reviewed, notes, name, date, amountCents } = parsed.data;

  if (amountCents !== undefined) {
    if (ids.length !== 1) return fail("Edit amounts one transaction at a time");
    const { data: t } = await supabase.from("transactions").select("amount_cents, pending").eq("id", ids[0]).maybeSingle();
    if (!t) return fail("Transaction not found");
    if (t.pending) return fail("Pending amounts can change at the bank. Edit it once it posts.");
    const next = amountCents ?? t.amount_cents;
    const { data: sp } = await supabase.from("splits").select("amount_cents").eq("transaction_id", ids[0]);
    const owed = (sp ?? []).reduce((a, x) => a + x.amount_cents, 0);
    if (owed > 0 && (next >= 0 || owed > Math.abs(next))) return fail("Friends owe more than that amount. Change the split first.");
  }

  const patch: Record<string, unknown> = {};
  if (categoryId !== undefined) patch.user_category_id = categoryId;
  if (notes !== undefined) patch.notes = notes?.trim() ? notes.trim() : null;
  if (date !== undefined) patch.user_date = date;
  if (amountCents !== undefined) patch.user_amount_cents = amountCents;
  if (name !== undefined) patch.user_name = name?.trim() ? name.trim().replace(/\s+/g, " ") : null;
  if (Object.keys(patch).length) {
    const { error } = await supabase.from("transactions").update(patch).in("id", ids);
    if (error) return fail(error.message);
  }
  let skippedPending = 0;
  if (reviewed === false) {
    const { error } = await supabase.from("transactions").update({ reviewed_at: null }).in("id", ids);
    if (error) return fail(error.message);
  } else if (reviewed === true) {
    // Pending amounts can still change, so they stay in To review until they post.
    const { data, error } = await supabase
      .from("transactions").update({ reviewed_at: new Date().toISOString() })
      .in("id", ids).eq("pending", false).select("id");
    if (error) return fail(error.message);
    skippedPending = ids.length - (data?.length ?? 0);
    if (skippedPending === ids.length) return fail("Pending transactions can't be marked done until they post.");
  }
  if (counted !== undefined) {
    const err = await countedToKinds(supabase, ids, counted);
    if (err) return fail(err);
  }
  done();
  return ok(skippedPending ? `Done. ${skippedPending} pending left in To review until they post.` : undefined);
}

export async function markAllReviewed(): Promise<ActionResult> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.from("v_transactions").select("id").is("reviewed_at", null).eq("pending", false).limit(5000);
  if (error) return fail(error.message);
  const ids = (data ?? []).map((r) => r.id as string);
  for (let i = 0; i < ids.length; i += 500) {
    const r = await supabase.from("transactions").update({ reviewed_at: new Date().toISOString() }).in("id", ids.slice(i, i + 500));
    if (r.error) return fail(r.error.message);
  }
  done();
  return ok(`${ids.length} marked done`);
}

// ---------------------------------------------------------------------------
// rules
// ---------------------------------------------------------------------------

const RuleInput = z.object({
  matchField: z.enum(["merchant", "description", "any"]),
  matchOp: z.enum(["equals", "contains", "starts_with"]),
  matchValue: z.string().trim().min(2).max(200),
  setCategoryId: z.uuid().nullable(),
  setKind: z.enum(["income", "expense", "transfer", "excluded"]).nullable(),
  priority: z.number().int().min(0).max(1000).default(50),
});

/** Re-derive auto_category/auto_kind for past rows matching the new rule (only where the user hasn't overridden). */
async function applyRuleToHistory(db: Awaited<ReturnType<typeof requireUser>>["supabase"], rule: Rule) {
  const { data: allRules } = await db.from("category_rules").select("*");
  const rules = (allRules ?? []) as Rule[];
  let updated = 0;
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await db
      .from("transactions")
      .select("id, name, merchant_name, original_description, user_category_id, user_kind, auto_category_id, auto_kind")
      .is("removed_at", null)
      .is("reviewed_at", null) // reviewed transactions are frozen
      .range(offset, offset + 999);
    if (error) throw new Error(error.message);
    for (const t of data ?? []) {
      if (!ruleMatches(rule, t)) continue;
      const r = applyRules(rules, t);
      const patch: Record<string, unknown> = {};
      if (r.categoryId && !t.user_category_id && r.categoryId !== t.auto_category_id) patch.auto_category_id = r.categoryId;
      if (r.kind && !t.user_kind && r.kind !== t.auto_kind) patch.auto_kind = r.kind;
      if (Object.keys(patch).length) {
        await db.from("transactions").update(patch).eq("id", t.id);
        updated++;
      }
    }
    if (!data || data.length < 1000) break;
  }
  return updated;
}

export async function createRule(input: z.input<typeof RuleInput>): Promise<ActionResult> {
  const parsed = RuleInput.safeParse(input);
  if (!parsed.success) return fail("Invalid rule");
  const v = parsed.data;
  if (!v.setCategoryId && !v.setKind) return fail("A rule must set a category or counted/not counted");
  const { supabase, user } = await requireUser();
  const { data, error } = await supabase
    .from("category_rules")
    .insert({
      user_id: user.id,
      priority: v.priority,
      match_field: v.matchField,
      match_op: v.matchOp,
      match_value: v.matchValue.toLowerCase(),
      set_category_id: v.setCategoryId,
      set_kind: v.setKind,
    })
    .select("*")
    .single();
  if (error) return fail(error.message);
  const n = await applyRuleToHistory(supabase, data as Rule);
  done();
  return ok(n ? `Rule saved and applied to ${n} past transaction${n === 1 ? "" : "s"}` : "Rule saved");
}

/**
 * "Apply to future from this merchant": copy this transaction's category and counted choice
 * into a rule, then apply it to past transactions without manual edits.
 */
export async function createRuleFromTransaction(txnId: string): Promise<ActionResult> {
  if (!uuid.safeParse(txnId).success) return fail("Invalid id");
  const { supabase } = await requireUser();
  const { data: t, error } = await supabase
    .from("v_transactions")
    .select("merchant_name, name, kind, category_id, amount_cents")
    .eq("id", txnId)
    .maybeSingle();
  if (error || !t) return fail("Transaction not found");
  const kind = t.kind as Rule["set_kind"];
  // Direction-specific kinds would be wrong for the opposite direction, so only keep "not counted".
  const setKind = kind === "excluded" || kind === "transfer" ? kind : null;
  return createRule({
    matchField: t.merchant_name ? "merchant" : "description",
    matchOp: "equals",
    matchValue: (t.merchant_name ?? t.name) as string,
    setCategoryId: t.category_id as string | null,
    setKind,
    priority: 50,
  });
}

export async function deleteRule(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return fail("Invalid id");
  const { supabase } = await requireUser();
  const { error } = await supabase.from("category_rules").delete().eq("id", id);
  if (error) return fail(error.message);
  done();
  return ok("Rule deleted. Past transactions keep their current values.");
}

// ---------------------------------------------------------------------------
// categories
// ---------------------------------------------------------------------------

const CatInput = z.object({ name: z.string().trim().min(1).max(60), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional() });

export async function createCategory(input: z.input<typeof CatInput>): Promise<ActionResult> {
  const parsed = CatInput.safeParse(input);
  if (!parsed.success) return fail("Invalid category");
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("categories").insert({ user_id: user.id, name: parsed.data.name, color: parsed.data.color ?? "#52707a", sort: 50 });
  if (error) return fail(error.code === "23505" ? "A category with that name already exists" : error.message);
  done();
  return ok();
}

export async function renameCategory(id: string, name: string): Promise<ActionResult> {
  const parsed = CatInput.safeParse({ name });
  if (!uuid.safeParse(id).success || !parsed.success) return fail("Invalid input");
  const { supabase } = await requireUser();
  const { error } = await supabase.from("categories").update({ name: parsed.data.name }).eq("id", id);
  if (error) return fail(error.code === "23505" ? "A category with that name already exists" : error.message);
  done();
  return ok();
}

/** Move every transaction and rule from `fromId` into `intoId`, then delete `fromId`. */
export async function mergeCategory(fromId: string, intoId: string): Promise<ActionResult> {
  if (!uuid.safeParse(fromId).success || !uuid.safeParse(intoId).success || fromId === intoId) return fail("Invalid input");
  const { supabase } = await requireUser();
  for (const [col, table] of [["user_category_id", "transactions"], ["auto_category_id", "transactions"], ["set_category_id", "category_rules"]] as const) {
    const { error } = await supabase.from(table).update({ [col]: intoId }).eq(col, fromId);
    if (error) return fail(error.message);
  }
  const { data: from } = await supabase.from("categories").select("plaid_key").eq("id", fromId).single();
  const { error } = await supabase.from("categories").delete().eq("id", fromId);
  if (error) return fail(error.message);
  // Keep future Plaid mapping pointing somewhere sensible.
  if (from?.plaid_key) {
    const { data: into } = await supabase.from("categories").select("plaid_key").eq("id", intoId).single();
    if (into && !into.plaid_key) await supabase.from("categories").update({ plaid_key: from.plaid_key }).eq("id", intoId);
  }
  done();
  return ok("Merged");
}

// ---------------------------------------------------------------------------
// people and splits
// ---------------------------------------------------------------------------

export async function createPerson(name: string): Promise<ActionResult & { id?: string }> {
  const n = z.string().trim().min(1).max(80).safeParse(name);
  if (!n.success) return fail("Name required");
  const { supabase, user } = await requireUser();
  const { data: existing } = await supabase.from("people").select("id").ilike("name", n.data).maybeSingle();
  if (existing) return { ok: true, id: existing.id };
  const { data, error } = await supabase.from("people").insert({ user_id: user.id, name: n.data }).select("id").single();
  if (error) return fail(error.message);
  done();
  return { ok: true, id: data.id };
}

const SplitInput = z.object({
  transactionId: z.uuid(),
  splits: z.array(z.object({ personId: z.uuid(), amountCents: z.number().int().positive() })).min(1).max(30),
  replace: z.boolean().default(true),
});

/** Set who owes me for a transaction. Replaces existing open splits by default. */
export async function saveSplits(input: z.input<typeof SplitInput>): Promise<ActionResult> {
  const parsed = SplitInput.safeParse(input);
  if (!parsed.success) return fail("Invalid split");
  const { supabase, user } = await requireUser();
  const { transactionId, splits, replace } = parsed.data;
  const { data: t } = await supabase.from("transactions").select("amount_cents, user_amount_cents, pending").eq("id", transactionId).maybeSingle();
  if (!t) return fail("Transaction not found");
  if (t.pending) return fail("Pending transactions can't be split until they post.");
  const amount = t.user_amount_cents ?? t.amount_cents;
  if (amount >= 0) return fail("Only money going out can be split");

  const { data: existing } = await supabase.from("splits").select("id, status, amount_cents").eq("transaction_id", transactionId);
  const keepRequested = (existing ?? []).filter((s) => s.status === "requested");
  const keptTotal = replace ? keepRequested.reduce((a, s) => a + s.amount_cents, 0) : (existing ?? []).reduce((a, s) => a + s.amount_cents, 0);
  const total = splits.reduce((a, s) => a + s.amountCents, 0) + keptTotal;
  if (total > Math.abs(amount)) return fail("Friends can't owe more than the transaction amount");

  if (replace) {
    const openIds = (existing ?? []).filter((s) => s.status === "open").map((s) => s.id);
    if (openIds.length) {
      const { error } = await supabase.from("splits").delete().in("id", openIds);
      if (error) return fail(error.message);
    }
  }
  const { error } = await supabase.from("splits").insert(
    splits.map((s) => ({ user_id: user.id, transaction_id: transactionId, person_id: s.personId, amount_cents: s.amountCents })),
  );
  if (error) return fail(error.message);
  done();
  return ok("Split saved");
}

/** Even split: total divided by (people + me), people get their shares. */
export async function splitEvenlyWith(transactionId: string, personIds: string[], includeMe = true): Promise<ActionResult> {
  if (!uuid.safeParse(transactionId).success || !uuids.safeParse(personIds).success) return fail("Invalid input");
  const { supabase } = await requireUser();
  const { data: t } = await supabase.from("transactions").select("amount_cents, user_amount_cents, pending").eq("id", transactionId).maybeSingle();
  if (!t) return fail("Transaction not found");
  if (t.pending) return fail("Pending transactions can't be split until they post.");
  const parts = splitEvenly(Math.abs(t.user_amount_cents ?? t.amount_cents), personIds.length + (includeMe ? 1 : 0));
  // I take the last share so any leftover cent is on friends (first shares get the remainder).
  return saveSplits({ transactionId, splits: personIds.map((personId, i) => ({ personId, amountCents: parts[i] })) });
}

export async function deleteSplit(id: string): Promise<ActionResult> {
  if (!uuid.safeParse(id).success) return fail("Invalid id");
  const { supabase } = await requireUser();
  const { error } = await supabase.from("splits").delete().eq("id", id);
  if (error) return fail(error.message);
  done();
  return ok();
}

export async function markSplitsRequested(ids: string[], requested = true): Promise<ActionResult> {
  if (!uuids.safeParse(ids).success) return fail("Invalid input");
  const { supabase } = await requireUser();
  const { error } = await supabase
    .from("splits")
    .update(requested ? { status: "requested", requested_at: new Date().toISOString() } : { status: "open", requested_at: null })
    .in("id", ids);
  if (error) return fail(error.message);
  done();
  return ok();
}

// ---------------------------------------------------------------------------
// settings and connections
// ---------------------------------------------------------------------------

export async function saveTimezone(tz: string): Promise<ActionResult> {
  if (safeTz(tz) !== tz) return fail("Unknown time zone");
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, timezone: tz });
  if (error) return fail(error.message);
  return ok();
}

export async function saveStartDate(date: string): Promise<ActionResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("Invalid date");
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, start_date: date });
  if (error) return fail(error.message);
  done();
  return ok("Start date saved");
}

export async function setAccountHidden(accountId: string, hidden: boolean): Promise<ActionResult> {
  if (!uuid.safeParse(accountId).success) return fail("Invalid id");
  const { supabase } = await requireUser();
  const { error } = await supabase.from("accounts").update({ is_hidden: hidden }).eq("id", accountId);
  if (error) return fail(error.message);
  done();
  return ok();
}

const AutopayInput = z
  .object({
    accountId: uuid,
    mode: z.enum(AUTOPAY_MODES as [AutopayMode, ...AutopayMode[]]),
    fixedCents: z.number().int().positive().max(100_000_000).nullable(),
  })
  .refine((v) => v.mode !== "fixed" || v.fixedCents != null, { message: "Enter the fixed amount" });

/** Record how a credit card's autopay is set up (banks don't share this). */
export async function setAutopay(input: z.input<typeof AutopayInput>): Promise<ActionResult> {
  const parsed = AutopayInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid input");
  const { accountId, mode, fixedCents } = parsed.data;
  const { supabase } = await requireUser();
  const { data, error } = await supabase
    .from("accounts")
    .update({ autopay: mode, autopay_fixed_cents: mode === "fixed" ? fixedCents : null })
    .eq("id", accountId)
    .eq("type", "credit")
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("Card not found");
  done();
  return ok();
}

export async function signOut() {
  const { supabase } = await requireUser();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
}

/**
 * Put detected subscriptions in the Subscriptions category: one "contains" rule per
 * merchant (so future charges land there too), then move their past transactions,
 * reviewed ones included since the user asked for it. Hand-picked categories are kept.
 */
export async function moveToSubscriptions(matchValues: string[]): Promise<ActionResult> {
  const vals = z.array(z.string().trim().toLowerCase().min(2).max(200)).min(1).max(100).safeParse(matchValues);
  if (!vals.success) return fail("Invalid input");
  const { supabase, user } = await requireUser();
  const { data: cat } = await supabase.from("categories").select("id").eq("plaid_key", "SUBSCRIPTIONS").maybeSingle();
  if (!cat) return fail("Subscriptions category not found");

  const { data: existing } = await supabase.from("category_rules").select("match_value").eq("set_category_id", cat.id);
  const have = new Set((existing ?? []).map((r) => r.match_value as string));
  const fresh = [...new Set(vals.data)].filter((v) => !have.has(v));
  if (fresh.length) {
    const { error } = await supabase.from("category_rules").insert(
      fresh.map((v) => ({ user_id: user.id, priority: 20, match_field: "any", match_op: "contains", match_value: v, set_category_id: cat.id })),
    );
    if (error) return fail(error.message);
  }

  const rules = vals.data.map((v) => ({ id: v, priority: 20, match_field: "any", match_op: "contains", match_value: v, set_category_id: cat.id, set_kind: null }) as Rule);
  const ids: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabase
      .from("transactions")
      .select("id, name, merchant_name, original_description, auto_category_id, auto_kind")
      .is("removed_at", null)
      .is("user_category_id", null)
      .range(offset, offset + 999);
    if (error) return fail(error.message);
    for (const t of data ?? []) {
      if (t.auto_category_id === cat.id || t.auto_kind === "transfer" || t.auto_kind === "excluded") continue;
      if (rules.some((r) => ruleMatches(r, t))) ids.push(t.id);
    }
    if (!data || data.length < 1000) break;
  }
  for (let i = 0; i < ids.length; i += 500) {
    const { error } = await supabase.from("transactions").update({ auto_category_id: cat.id }).in("id", ids.slice(i, i + 500));
    if (error) return fail(error.message);
  }
  done();
  return ok(`Moved ${ids.length} transaction${ids.length === 1 ? "" : "s"} to Subscriptions`);
}

// ---------------------------------------------------------------------------
// personal Plaid keys
// ---------------------------------------------------------------------------

const CredsInput = z.object({
  clientId: z.string().trim().regex(/^[A-Za-z0-9]{10,64}$/, "That doesn't look like a Plaid Client ID"),
  secret: z.string().trim().regex(/^[A-Za-z0-9]{10,64}$/, "That doesn't look like a Plaid secret"),
});

/** Save (or replace) this person's own Plaid keys after checking them with Plaid. */
export async function savePlaidKeys(input: z.input<typeof CredsInput>): Promise<ActionResult> {
  const parsed = CredsInput.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid keys");
  const { supabase, user } = await requireUser();
  const plaidEnv = env.plaidEnv();
  const { clientId, secret } = parsed.data;

  // Bank logins are tied to the Plaid account that created them, so the Client ID
  // can't change while banks made with the old one are still connected.
  const { data: current } = await supabase.from("plaid_credentials").select("client_id").eq("plaid_env", plaidEnv).maybeSingle();
  if (current && current.client_id !== clientId) {
    const { count } = await serviceClient()
      .from("plaid_items").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).eq("plaid_client_id", current.client_id).neq("status", "disconnected");
    if (count) return fail("Banks are connected with your current Plaid account, so the Client ID can't change. You can still update the secret.");
  }

  const problem = await checkCreds({ clientId, secret, env: plaidEnv, isApp: false });
  if (problem) return fail(problem);
  await saveCreds(user.id, clientId, secret);
  done();
  return ok("Plaid keys saved. You can connect your banks now.");
}

/** Remove this person's Plaid keys. Not allowed while banks made with them are connected. */
export async function removePlaidKeys(): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  const plaidEnv = env.plaidEnv();
  const { data: current } = await supabase.from("plaid_credentials").select("client_id").eq("plaid_env", plaidEnv).maybeSingle();
  if (!current) return ok();
  const { count } = await serviceClient()
    .from("plaid_items").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("plaid_client_id", current.client_id).neq("status", "disconnected");
  if (count) return fail("Banks are connected with these keys, so they can't be removed. You can update the secret instead.");
  const { error } = await serviceClient().from("plaid_credentials").delete().eq("user_id", user.id).eq("plaid_env", plaidEnv);
  if (error) return fail(error.message);
  done();
  return ok("Plaid keys removed");
}

/** Hide the one-time "what's new" intro for good. */
export async function dismissIntro(): Promise<ActionResult> {
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("user_settings").update({ seen_intro: INTRO_VERSION }).eq("user_id", user.id);
  if (error) return fail(error.message);
  return ok();
}

// ---------------------------------------------------------------------------
// pay & benefits
// ---------------------------------------------------------------------------

const PayLines = z.array(z.object({
  label: z.string().trim().min(1).max(80),
  detail: z.string().trim().max(200),
  cents: z.number().int().min(0).max(1e9),
})).max(30);
const pct = (max: number) => z.number().min(0).max(max);
const PayInput = z.object({
  paystub_date: z.iso.date(),
  gross_cents: z.number().int().positive().max(1e10),
  taxes: PayLines,
  benefits: PayLines,
  benefits_start: z.iso.date(),
  k401_provider: z.string().trim().max(80),
  k401_pct: pct(100),
  match_pct: pct(999),
  match_up_to_pct: pct(100),
  k401_balance_cents: z.number().int().min(0).max(1e12),
  k401_balance_date: z.iso.date(),
  growth_pct: pct(20),
});

/** Save the person's paystub, benefits and 401(k) details. */
export async function savePayProfile(input: z.input<typeof PayInput>): Promise<ActionResult> {
  const parsed = PayInput.safeParse(input);
  if (!parsed.success) return fail("Check the dates and amounts");
  const { supabase, user } = await requireUser();
  const { error } = await supabase.from("pay_profiles").upsert({ user_id: user.id, ...parsed.data });
  if (error) return fail(error.message);
  done();
  return ok();
}
