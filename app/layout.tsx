import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import "./globals.css";
import { Header } from "./controls";

export const metadata: Metadata = {
  title: { default: "Molly", template: "%s · Molly" },
  description: "Monitor competitor sites and public X posts in one source-linked report.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable}`}>
      <body>
        <Header />
        <main className="wrap">{children}</main>
      </body>
    </html>
  );
}
