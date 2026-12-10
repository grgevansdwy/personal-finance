import "server-only";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/lib/env";

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** For pages and server actions: returns the user + RLS client, or redirects to /login. */
export async function requireUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user || !env.allowedEmails().includes(user.email?.toLowerCase() ?? "")) redirect("/login");
  return { supabase, user };
}

/** For route handlers: throws 401 instead of redirecting. */
export async function requireApiUser() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  const user = data.user;
  if (!user || !env.allowedEmails().includes(user.email?.toLowerCase() ?? "")) {
    throw new HttpError(401, "unauthorized", "Sign in first.");
  }
  return { supabase, user };
}

export function errorResponse(e: unknown) {
  if (e instanceof HttpError) {
    return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
  }
  console.error(e);
  const message = e instanceof Error ? e.message : "Unexpected error";
  return Response.json({ error: { code: "internal", message } }, { status: 500 });
}
