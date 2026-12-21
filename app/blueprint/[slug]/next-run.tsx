"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { dateTime } from "../../format";

export function NextRun({ at, timezone }: { at: number; timezone: string }) {
  const router = useRouter();
  useEffect(() => {
    // Refresh the displayed date and latest trace when the tab stays open past the scheduled time.
    const timer = setTimeout(() => router.refresh(), Math.max(1000, at - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [at, router]);
  return <time dateTime={new Date(at).toISOString()}>{dateTime(at, timezone)}</time>;
}
