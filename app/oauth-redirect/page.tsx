import { OAuthReturn } from "./OAuthReturn";

export const metadata = { title: "Connecting bank… · Finance" };

export default function OAuthRedirectPage() {
  return (
    <main className="min-h-screen grid place-items-center px-4">
      <OAuthReturn />
    </main>
  );
}
