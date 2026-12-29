import { defineTool } from "eve/tools";
import { z } from "zod";

import { ArtifactError } from "../../../artifacts";
import type { Session } from "../agent";

const reportInput = z.strictObject({
  markdown: z.string().min(1).max(250_000).regex(/\S/),
  findings: z
    .array(
      z.strictObject({
        company: z.string().min(1),
        url: z.url({ protocol: /^https?$/ }),
        title: z.string().min(1),
        date: z.string().nullable().optional(),
      }),
    )
    .max(500)
    .optional(),
});
type ReportArtifact = z.infer<typeof reportInput>;

export function writeTool(session?: Session) {
  return {
    description: session?.publish
      ? "Submit report.md with complete Markdown and optional findings. Use exact company names and evidence URLs from fetched pages."
      : "Return a report draft in chat. Only a blueprint run can save it.",
    inputSchema: reportInput,
    async execute({ markdown, findings = [] }: ReportArtifact) {
      if (!session?.publish) return { draft: markdown };
      const call = { name: "write_artifact" as const, startedAt: Date.now(), artifact: "report.md" };
      try {
        const { entries, checks, pages } = session;
        if (!entries) throw new ArtifactError("Read the attached watchlist first.");
        const companies = entries.map(({ name, own = false, domain }) => ({
          name,
          own,
          domain,
          sources: checks.flatMap(({ site, outcomes }) =>
            outcomes
              .filter((o) => o.company === name)
              .map(({ items, error }) => ({ site, items, error, baseline: false })),
          ),
        }));
        // Link the agent's findings to the corresponding source checks in the UI.
        const linked = findings.map(({ company, url, title, date }) => {
          const page = pages.find(
            (p) => p.companies.includes(company) && (p.url === url || p.text?.split(/\s+/).includes(url)),
          );
          const source = companies
            .find((c) => c.name === company)
            ?.sources.find((s) => s.site === page?.site && !s.error);
          if (!source) throw new ArtifactError("Invalid evidence URL for " + company);
          return { source, item: { title, url, date: date ?? undefined, changed: true } };
        });
        session.publish({ markdown, companies });
        for (const { source, item } of linked) source.items.push(item);
        session.record({ ...call, finishedAt: Date.now(), bytes: Buffer.byteLength(markdown) });
        return { accepted: true };
      } catch (error) {
        const message = error instanceof ArtifactError ? error.message : "Cannot submit the report.";
        session.record({ ...call, finishedAt: Date.now(), error: message });
        return { error: message };
      }
    },
  };
}

export default defineTool(writeTool());
