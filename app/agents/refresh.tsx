"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useFormStatus } from "react-dom";
import { Play } from "lucide-react";

export function Refresh() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 2500);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
export function RunButton() {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending}>
      <Play size={14} />
      {pending ? "Starting…" : "Run now"}
    </button>
  );
}
