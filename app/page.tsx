import { redirect } from "next/navigation";

export default async function Home({ searchParams }: PageProps<"/">) {
  const { report } = await searchParams;
  redirect(typeof report === "string" && report ? "/reports/" + encodeURIComponent(report) : "/reports");
}
