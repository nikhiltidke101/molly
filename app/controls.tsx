"use client";

import { useActionState } from "react";
import { LoaderCircle, Play } from "lucide-react";
import { startBlueprint } from "./actions";

export function RunBlueprint({ blueprint }: { blueprint: string }) {
  const [error, run, busy] = useActionState(startBlueprint.bind(null, blueprint), "");
  return (
    <form action={run} className="run-blueprint">
      <button type="submit" className="button primary" disabled={busy}>
        {busy ? (
          <>
            <LoaderCircle className="spin" /> Running…
          </>
        ) : (
          <>
            <Play fill="currentColor" /> Run blueprint
          </>
        )}
      </button>
      {busy && <small role="status">Running the blueprint. Keep this tab open.</small>}
      {error && !busy && (
        <small role="alert" className="trace-error">
          {error}
        </small>
      )}
    </form>
  );
}
