/** The Finance mark: an "F" made of rounded bars on the brand orange. */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden>
      <rect width="64" height="64" rx="18" fill="var(--color-brand, #EC5B2C)" />
      <rect x="19" y="15" width="10" height="34" rx="5" fill="#fff" />
      <rect x="19" y="15" width="27" height="10" rx="5" fill="#fff" />
      <rect x="19" y="30" width="19" height="9" rx="4.5" fill="#fff" />
    </svg>
  );
}
