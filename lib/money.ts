/** All money is integer cents. Positive = money in, negative = money out. */
export function toCents(dollars: number): number {
  return Math.round(dollars * 100);
}

/** Plaid: positive amount = money OUT. We store the opposite. */
export function plaidAmountToCents(plaidAmount: number): number {
  const c = -Math.round(plaidAmount * 100);
  return c === 0 ? 0 : c; // avoid -0
}

const fmt = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const fmt0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function formatCents(cents: number, opts: { sign?: boolean; whole?: boolean } = {}): string {
  const f = opts.whole ? fmt0 : fmt;
  const s = f.format(Math.abs(cents) / 100);
  if (cents < 0) return `−${s}`;
  if (opts.sign && cents > 0) return `+${s}`;
  return s;
}

/** Parse "12.34" / "$1,234.5" into cents (positive). Returns null if invalid. */
export function parseDollarsToCents(input: string): number | null {
  const cleaned = input.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** Split `total` cents evenly between `n` parts; remainder cents go to the first parts. */
export function splitEvenly(total: number, n: number): number[] {
  if (n <= 0) return [];
  const base = Math.floor(total / n);
  const rem = total - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}
