import { LoginForm } from "./LoginForm";

export const metadata = { title: "Sign in · Finance" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const sp = await searchParams;
  const notAllowed = sp.error === "not_allowed";
  return (
    <main className="min-h-screen grid place-items-center px-4">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl mb-1">Finance</h1>
        <p className="text-sm text-muted mb-6">Sign in to see your income and spending.</p>
        {notAllowed && (
          <p className="mb-4 rounded-sm bg-warn-bg text-warn-ink text-sm px-3 py-2">That account isn&apos;t allowed here.</p>
        )}
        <LoginForm />
      </div>
    </main>
  );
}
