import "server-only";

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}. See .env.example.`);
  return v;
}

export function parseAllowedEmails(v: string | undefined): string[] {
  return (v ?? "").split(/[,\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export const env = {
  supabaseUrl: () => req("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: () => req("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceKey: () => req("SUPABASE_SERVICE_ROLE_KEY"),
  /** ALLOWED_EMAIL may list several addresses separated by commas. */
  allowedEmails: () => parseAllowedEmails(req("ALLOWED_EMAIL")),
  plaidClientId: () => req("PLAID_CLIENT_ID"),
  plaidSecret: () => req("PLAID_SECRET"),
  plaidEnv: (): "sandbox" | "production" => {
    const v = process.env.PLAID_ENV ?? "sandbox";
    if (v !== "sandbox" && v !== "production") throw new Error("PLAID_ENV must be sandbox or production");
    // Safety rule: production Plaid only on the Vercel production deployment.
    if (v === "production" && process.env.VERCEL_ENV !== "production" && process.env.ALLOW_LOCAL_PLAID_PRODUCTION !== "1") {
      throw new Error("PLAID_ENV=production is only allowed on the Vercel production deployment.");
    }
    return v;
  },
  plaidWebhookUrl: () => process.env.PLAID_WEBHOOK_URL || undefined,
  plaidRedirectUri: () => process.env.PLAID_REDIRECT_URI || undefined,
  plaidDaysRequested: () => Number(process.env.PLAID_DAYS_REQUESTED ?? 730),
  tokenKey: () => req("TOKEN_ENCRYPTION_KEY"),
  cronSecret: () => req("CRON_SECRET"),
};
