import { defineTool } from "eve/tools";
import { z } from "zod";

import { ArtifactError } from "../../../artifacts";
import type { Company, ReportWindow } from "../../../reports";
import type { Session } from "../agent";
import type { Page } from "./fetch_web";

const reportInput = z.strictObject({
  // Kept for existing draft clients. Only verified findings enter saved Markdown.
  markdown: z.string().max(250_000).optional(),
  findings: z
    .array(
      z.strictObject({
        company: z.string().trim().min(1),
        url: z.url({ protocol: /^https?$/ }),
        title: z.string().trim().min(1).max(300),
        date: z.string().trim().max(80).nullable().optional(),
      }),
    )
    .max(500),
});
type ReportArtifact = z.infer<typeof reportInput>;
type Finding = ReportArtifact["findings"][number];

function publicationTime(value: string) {
  if (z.iso.datetime({ offset: true }).safeParse(value).success) return Date.parse(value);
  // A day without a time has one stable interpretation on both the Mac and the host.
  if (z.iso.date().safeParse(value).success) return Date.parse(value);
  if (/^(?:[A-Za-z]{3,9} \d{1,2},?|\d{1,2} [A-Za-z]{3,9}) \d{4}$/.test(value)) {
    return Date.parse(value + " 00:00:00 UTC");
  }
  return NaN;
}

// Match all three fields in one passage, before modifying any source checks.
function evidence({ company, title, url, date }: Finding, pages: Page[], window: ReportWindow) {
  const at = publicationTime(date ?? "");
  if (!date || !(at > window.start && at <= window.end)) {
    throw new ArtifactError("Use an exact publication date inside the last 24 hours for " + company);
  }
  for (const page of pages) {
    if (!page.text || !page.companies.includes(company)) continue;
    for (const block of page.text.split("\n")) {
      const i = block.indexOf(title);
      if (i < 0) continue;
      const passage = block.slice(Math.max(0, i - 360), i + title.length + 360);
      const plain = passage.replace(/https?:\/\/\S+/g, "");
      if (!plain.includes(title)) continue;
      const start = plain.indexOf(date);
      if (start < 0 || /\d/.test(plain[start - 1] ?? "") || /[\dT]/.test(plain[start + date.length] ?? ""))
        continue;
      if (page.url !== url && !passage.split(/\s+/).includes(url)) continue;
      return { site: page.site, item: { title, url, date, at, passage, changed: true } };
    }
  }
  throw new ArtifactError(
    "Invalid evidence for " + company + ". Copy a title, URL and date from one fetched entry.",
  );
}

const escapeText = (value: string) => value.replace(/[\\[\]*_`<>]/g, "\\$&").replace(/\s+/g, " ");

function briefing(companies: Company[], session: Session) {
  const { start, end } = session.window;
  const listed = new Set(
    session.entries!.flatMap((e) => e.sources?.web ?? []).map((url) => url.replace(/^https:\/\//i, "")),
  );
  const attempted = new Set(session.pages.filter((p) => p.companies.length).map((p) => p.site));
  const read = new Set(session.pages.filter((p) => p.text).map((p) => p.site));
  const lines = [
    "# Competitor updates · " + new Date(end).toISOString().slice(0, 10),
    "Last 24 hours · " + new Date(start).toISOString() + " to " + new Date(end).toISOString(),
    "## Coverage",
    read.size +
      " of " +
      listed.size +
      " watchlist pages read · " +
      (attempted.size - read.size) +
      " failed · " +
      (listed.size - attempted.size) +
      " unchecked",
  ];
  for (const own of [false, true]) {
    const findings = companies
      .filter((company) => company.own === own)
      .flatMap(({ name, sources }) =>
        sources.flatMap(({ items }) =>
          items.map(
            ({ title, url, date }) =>
              "- **" + escapeText(name) + "** · [" + escapeText(title) + "](<" + url + ">) · " + date,
          ),
        ),
      );
    if (findings.length) lines.push(own ? "## DevRev" : "## Competitors", findings.join("\n"));
    else if (!own)
      lines.push(
        read.size
          ? "No verified competitor releases were found on the pages read."
          : "Insufficient evidence. No watchlist pages could be read.",
      );
  }
  return lines.join("\n\n");
}

export function writeTool(session?: Session) {
  let submitted = false;
  return {
    description: session?.publish
      ? "Submit findings to generate report.md. Copy each company name, exact title, date and URL from fetched entries. Use ISO dates, timestamps with zone, or English dates with year. Date-only values count at midnight UTC. Use [] if no findings qualify. Omit markdown."
      : "Return a report draft in chat. Only a blueprint run can save it.",
    inputSchema: reportInput,
    async execute({ markdown: draft, findings }: ReportArtifact) {
      if (!session?.publish) return { draft, findings };
      const call = { name: "write_artifact" as const, startedAt: Date.now(), artifact: "report.md" };
      try {
        if (submitted) throw new ArtifactError("A report was already submitted.");
        const { entries, checks, pages, window } = session;
        if (!entries) throw new ArtifactError("Read the attached watchlist first.");
        if (!pages.some((page) => page.companies.length)) {
          throw new ArtifactError("Fetch at least one watchlist page before submitting a report.");
        }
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
        const linked = findings.map((finding) => {
          const { site, item } = evidence(finding, pages, window);
          const source = companies
            .find((c) => c.name === finding.company)
            ?.sources.find((s) => s.site === site && !s.error);
          if (!source) throw new ArtifactError("Invalid evidence URL for " + finding.company);
          return { source, item };
        });
        // Commit only after validating the entire batch. A rejected call may be retried.
        for (const { source, item } of linked) {
          if (!source.items.some((i) => i.url === item.url && i.title === item.title))
            source.items.push(item);
        }
        const markdown = briefing(companies, session);
        session.publish({ markdown, companies });
        submitted = true;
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
