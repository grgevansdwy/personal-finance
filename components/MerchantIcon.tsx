/* Real merchant logos come from Plaid's logo_url; otherwise a neutral initial. */
export function MerchantIcon({ name, logoUrl, size = 24 }: { name: string; logoUrl: string | null; size?: number }) {
  if (logoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={logoUrl} alt="" width={size} height={size} className="rounded-sm bg-surface-2 shrink-0 object-contain" loading="lazy" />;
  }
  return (
    <span
      className="grid place-items-center rounded-sm bg-surface-2 text-muted font-semibold shrink-0"
      style={{ width: size, height: size, fontSize: size * 0.45 }}
      aria-hidden
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
