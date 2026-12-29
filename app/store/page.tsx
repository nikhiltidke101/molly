import { io } from "next/cache";
import { requireOwner } from "@/lib/owner";
import { listSummaries } from "@/lib/store";
import { Library } from "./library";

export const metadata = { title: "Store" };

export default async function Store({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await io();
  await requireOwner();
  const { q } = await searchParams;
  const query = typeof q === "string" ? q : "";
  return <Library key={query} initialQuery={query} files={await listSummaries()} />;
}
