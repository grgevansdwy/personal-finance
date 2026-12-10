import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · Finance" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const notAllowed = sp.error === "not_allowed";
  return (
    <main className="min-h-screen grid place-items-center px-4">
      <div className="w-full max-w-sm card p-7">
        <span className="size-11 rounded-full bg-brand text-brand-ink flex items-center justify-center mb-5" aria-hidden>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17 17 7M9 7h8v8" /></svg>
        </span>
        <h1 className="text-3xl mb-1">Finance</h1>
        <p className="text-sm text-muted mb-6">Sign in to see your income and spending.</p>
        {notAllowed && (
          <p className="mb-4 rounded-xl bg-warn-bg text-warn-ink text-sm px-3 py-2">That account isn&apos;t allowed here.</p>
        )}
        <LoginForm />
      </div>
    </main>
  );
}
