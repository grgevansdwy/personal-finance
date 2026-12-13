"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { dismissIntro } from "@/app/actions";

export function WhatsNew({ hasBanks }: { hasBanks: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [pending, start] = useTransition();
  if (!open) return null;

  function close(goTo?: string) {
    setOpen(false);
    start(async () => {
      await dismissIntro();
      if (goTo) router.push(goTo);
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="whats-new-title">
      <div className="card w-full max-w-lg p-6 sm:p-7 shadow-xl max-h-[90vh] overflow-y-auto">
        <p className="badge bg-brand-soft text-brand">New</p>
        <h2 id="whats-new-title" className="text-2xl mt-3">Two new things to try</h2>
        <ul className="mt-5 space-y-4">
          <li className="flex gap-3">
            <span className="icon-circle shrink-0" aria-hidden>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l6-6 4 4 8-8" /><path d="M14 7h7v7" /></svg>
            </span>
            <div>
              <p className="font-medium text-ink">Investments</p>
              <p className="text-sm text-muted">See Robinhood, Fidelity, your 401(k), Roth IRA, and more in one place: every ticker, what you&apos;ve gained, and your net worth including them.</p>
            </div>
          </li>
          <li className="flex gap-3">
            <span className="icon-circle shrink-0" aria-hidden>
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5" /><path d="M3 10h18M7 15h3" /></svg>
            </span>
            <div>
              <p className="font-medium text-ink">Credit cards</p>
              <p className="text-sm text-muted">Each card&apos;s balance, statement, minimum payment, and due date, plus what autopay will pay. Find it in the account menu at the top right.</p>
            </div>
          </li>
        </ul>
        <div className="mt-6 rounded-2xl bg-bg px-4 py-3 text-sm">
          {hasBanks ? (
            <><b className="text-ink">One quick step:</b> open <b className="text-ink">Connections</b> and press <b className="text-ink">Reconnect</b> on each of your banks, so they share card due dates and investments. It takes a minute and doesn&apos;t use one of your bank logins.</>
          ) : (
            <><b className="text-ink">Get started:</b> open <b className="text-ink">Connections</b> to link your banks and investment accounts.</>
          )}
        </div>
        <div className="mt-6 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button className="btn" onClick={() => close()} disabled={pending}>Maybe later</button>
          <button className="btn btn-primary" onClick={() => close("/connections")} disabled={pending} aria-busy={pending}>Go to Connections</button>
        </div>
      </div>
    </div>
  );
}
