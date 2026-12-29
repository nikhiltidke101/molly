"use server";
import { after } from "next/server";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { requestSchema } from "@/lib/contracts";
import { reserve } from "@/lib/jobs";
import { runJob } from "@/lib/runner";
import { z } from "zod";

export async function start(form: FormData) {
  await requireOwner();
  const id = z.uuid().parse(form.get("token"));
  const job = await reserve(
    requestSchema.parse({
      agent: form.get("agent"),
      topic: form.get("topic") ?? "",
      versionIds: form.getAll("versionId"),
    }),
    "manual",
    id,
  );
  after(async () => {
    await runJob(job.id);
  });
  redirect("/agents/runs/" + job.id);
}
