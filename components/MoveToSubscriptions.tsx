"use client";

import { moveToSubscriptions } from "@/app/actions";
import { useBusy } from "@/components/useBusy";
import { useToast } from "@/components/useToast";

export function MoveToSubscriptions({ matchValues, count }: { matchValues: string[]; count: number }) {
  const { isBusy, pending, begin } = useBusy();
  const { toast, Toast } = useToast();
  return (
    <>
      <button
        className="btn btn-sm"
        disabled={pending}
        aria-busy={isBusy("move")}
        title="Puts these in the Subscriptions category, now and for future charges"
        onClick={() =>
          begin("move", async () => {
            const r = await moveToSubscriptions(matchValues);
            toast(r.ok ? r.message ?? "Moved" : r.error, r.ok ? "info" : "error");
          })
        }
      >
        Move {count} to Subscriptions
      </button>
      <Toast />
    </>
  );
}
