import { describe, expect, it } from "vitest";
import { mapTransaction, deriveKind, categoryKeyFor, type PlaidTxn } from "@/lib/sync/mapTransaction";
import type { Rule } from "@/lib/sync/rules";

const cats = new Map([
  ["INCOME", "c-income"], ["FOOD_AND_DRINK", "c-food"], ["GROCERIES", "c-groc"], ["TRANSFER", "c-transfer"],
  ["INVESTMENTS", "c-invest"], ["OTHER", "c-other"], ["GENERAL_MERCHANDISE", "c-shop"],
]);
const accounts = new Map([
  ["chk", { type: "depository", subtype: "checking" }],
  ["cc", { type: "credit", subtype: "credit card" }],
]);
const investRule: Rule = { id: "r1", priority: 10, match_field: "any", match_op: "contains", match_value: "robinhood", set_category_id: "c-invest", set_kind: "excluded" };

function txn(p: Partial<PlaidTxn>): PlaidTxn {
  return { transaction_id: "t1", account_id: "chk", pending: false, amount: 10, date: "2026-11-05", name: "Thing", ...p };
}
const ctx = { categoryIdByKey: cats, rules: [investRule], accounts };

describe("mapTransaction", () => {
  it("uses authorized_date when present, keeps posted date", () => {
    const r = mapTransaction(txn({ authorized_date: "2026-11-03", date: "2026-11-05" }), ctx);
    expect(r.txn_date).toBe("2026-11-03");
    expect(r.posted_date).toBe("2026-11-05");
  });
  it("Starbucks purchase = expense in Food & Drink", () => {
    const r = mapTransaction(txn({ amount: 3.45, merchant_name: "Starbucks", personal_finance_category: { primary: "FOOD_AND_DRINK", detailed: "FOOD_AND_DRINK_COFFEE" } }), ctx);
    expect(r.amount_cents).toBe(-345);
    expect(r.auto_kind).toBe("expense");
    expect(r.auto_category_id).toBe("c-food");
  });
  it("groceries split out", () => {
    expect(categoryKeyFor("FOOD_AND_DRINK", "FOOD_AND_DRINK_GROCERIES")).toBe("GROCERIES");
  });
  it("paycheck = income", () => {
    const r = mapTransaction(txn({ amount: -2500, name: "ACME PAYROLL", personal_finance_category: { primary: "INCOME", detailed: "INCOME_WAGES" } }), ctx);
    expect(r.auto_kind).toBe("income");
    expect(r.auto_category_id).toBe("c-income");
  });
  it("incoming Zelle = not counted", () => {
    const r = mapTransaction(txn({ amount: -40, name: "Zelle payment from ALEX KIM", personal_finance_category: { primary: "TRANSFER_IN", detailed: "TRANSFER_IN_ACCOUNT_TRANSFER" } }), ctx);
    expect(r.auto_kind).toBe("excluded");
  });
  it("outgoing Zelle to a person = spending", () => {
    const r = mapTransaction(txn({ amount: 50, name: "Zelle payment to JAMIE", personal_finance_category: { primary: "TRANSFER_OUT", detailed: "TRANSFER_OUT_ACCOUNT_TRANSFER" } }), ctx);
    expect(r.auto_kind).toBe("expense");
  });
  it("credit card payment from checking = transfer", () => {
    const r = mapTransaction(txn({ amount: 800, name: "BANK OF AMERICA CREDIT CARD Bill Payment", personal_finance_category: { primary: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" } }), ctx);
    expect(r.auto_kind).toBe("transfer");
    expect(r.auto_category_id).toBe("c-transfer");
  });
  it("payment received on the card = transfer", () => {
    const r = mapTransaction(txn({ account_id: "cc", amount: -800, name: "PAYMENT - THANK YOU", personal_finance_category: { primary: "LOAN_PAYMENTS", detailed: "LOAN_PAYMENTS_CREDIT_CARD_PAYMENT" } }), ctx);
    expect(r.auto_kind).toBe("transfer");
  });
  it("card purchase refund on credit account is still income for now", () => {
    const r = mapTransaction(txn({ account_id: "cc", amount: -60, name: "J.CREW RETURN", personal_finance_category: { primary: "GENERAL_MERCHANDISE", detailed: "GENERAL_MERCHANDISE_CLOTHING_AND_ACCESSORIES" } }), ctx);
    expect(r.auto_kind).toBe("income");
  });
  it("Robinhood rule beats Plaid: not counted", () => {
    const r = mapTransaction(txn({ amount: 500, name: "ROBINHOOD DES:FUNDS", personal_finance_category: { primary: "TRANSFER_OUT", detailed: "TRANSFER_OUT_OTHER_TRANSFER_OUT" } }), ctx);
    expect(r.auto_kind).toBe("excluded");
    expect(r.auto_category_id).toBe("c-invest");
  });
  it("Robinhood withdrawal back to checking also not counted", () => {
    const r = mapTransaction(txn({ amount: -500, name: "Robinhood Securities", personal_finance_category: { primary: "TRANSFER_IN", detailed: "TRANSFER_IN_OTHER_TRANSFER_IN" } }), ctx);
    expect(r.auto_kind).toBe("excluded");
  });
  it("savings transfer between own accounts = transfer", () => {
    expect(deriveKind({ amount_cents: -10000, text: "online transfer to sav", pfc_primary: "TRANSFER_OUT", pfc_detailed: "TRANSFER_OUT_SAVINGS", account: accounts.get("chk") })).toBe("transfer");
  });
  it("unknown category falls back to Uncategorized", () => {
    const r = mapTransaction(txn({ personal_finance_category: { primary: "SOMETHING_NEW", detailed: "SOMETHING_NEW_X" } }), ctx);
    expect(r.auto_category_id).toBe("c-other");
  });
});
