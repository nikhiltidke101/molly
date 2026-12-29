import { defineTool } from "eve/tools";
import { readArtifact, ArtifactError } from "../../../artifacts";
import type { Session } from "../agent";

export const knowledge = ["artifacts/watchlist.json"];
export type Entry = {
  name: string;
  own?: boolean;
  domain?: string;
  sources?: { web?: string[]; x?: string[] };
};

export function readAttached({ path }: { path: string }) {
  if (!knowledge.includes(path)) throw new ArtifactError("This artifact is not attached to the agent.");
  return readArtifact.execute({ path });
}

export function readTool(session?: Session) {
  return {
    ...readArtifact,
    description: "Read an attached JSON artifact. Available paths include " + knowledge.join(", "),
    async execute({ path }: { path: string }) {
      const call = { name: "read_artifact" as const, artifact: path, startedAt: Date.now() };
      try {
        const data = readAttached({ path });
        if (session && Array.isArray(data)) {
          session.entries = data;
          const companies = data.map((c) => c.name);
          const profiles = data.flatMap((c) => c.sources?.x ?? []).length;
          const pages = data.flatMap((c) => c.sources?.web ?? []).length;
          session.record(
            { ...call, finishedAt: Date.now(), result: { companies: companies.length, profiles, pages } },
            companies,
          );
        } else {
          session?.record({ ...call, finishedAt: Date.now() });
        }
        return data;
      } catch (error) {
        const message = error instanceof ArtifactError ? error.message : "Cannot read the attached artifact.";
        session?.record({ ...call, finishedAt: Date.now(), error: message });
        return { error: message };
      }
    },
  };
}

export default defineTool(readTool());
