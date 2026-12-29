import { requireOwner } from "@/lib/owner";
import type { Metadata } from "next";
import { Suspense } from "react";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Workspace } from "./workspace";
import { navigationData } from "./navigation-data";

export const metadata: Metadata = {
  title: { default: "Molly", template: "%s · Molly" },
  description: "Marketing research, evidence and goals for DevRev.",
};

async function Shell({ children }: { children: React.ReactNode }) {
  await requireOwner();
  return <Workspace {...await navigationData()}>{children}</Workspace>;
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <Suspense fallback={<p role="status">Opening Molly…</p>}>
          <Shell>{children}</Shell>
        </Suspense>
      </body>
    </html>
  );
}
