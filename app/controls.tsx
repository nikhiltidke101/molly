"use client";

import { Suspense, useActionState } from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import Link from "next/link";
import { FileText, LoaderCircle, Play, Workflow } from "lucide-react";
import { startBlueprint } from "./actions";

function Navigation({ section }: { section: string | null }) {
  return (
    <nav>
      <Link aria-current={section === "reports" ? "page" : undefined} href="/reports">
        <FileText />
        Reports
      </Link>
      <Link aria-current={section === "blueprint" ? "page" : undefined} href="/blueprint">
        <Workflow />
        Blueprint
      </Link>
    </nav>
  );
}

function ActiveNavigation() {
  return <Navigation section={useSelectedLayoutSegment()} />;
}

export function Header() {
  return (
    <header>
      <div className="wrap topbar">
        <Link href="/reports" className="brand">
          <span />
          Molly
        </Link>
        <Suspense fallback={<Navigation section={null} />}>
          <ActiveNavigation />
        </Suspense>
        <span className="local">
          <i />
          Local
        </span>
      </div>
    </header>
  );
}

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
