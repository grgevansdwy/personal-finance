"use client";

import { useEffect } from "react";
import { saveTimezone } from "@/app/actions";

/** Saves the browser's time zone so "today" and month boundaries follow you. */
export function TimezoneSync({ saved }: { saved: string }) {
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && tz !== saved) void saveTimezone(tz);
  }, [saved]);
  return null;
}
