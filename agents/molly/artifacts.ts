import { existsSync, closeSync, constants, fstatSync, openSync, readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import { z } from "zod";

// The dashboard, Molly and its subagents share one catalog and database.
export function projectRoot() {
  let dir = process.cwd();
  for (let depth = 0; depth <= 4; depth++) {
    if (existsSync(resolve(dir, "blueprints"))) return dir;
    dir = resolve(dir, "..");
  }
  throw new Error("Start Molly from the project root or its agents directory.");
}

export class ArtifactError extends Error {}

const inputSchema = z.strictObject({
  path: z.string().regex(/^artifacts\/(?:[\w-]+\/)*[\w-][\w.-]*\.json$/),
});

// Keep the tool independent of any particular artifact's schema.
export const readArtifact = {
  description: "Read one local JSON file under artifacts/, for example artifacts/watchlist.json.",
  inputSchema,
  execute(input: z.infer<typeof inputSchema>): unknown {
    if (!inputSchema.safeParse(input).success) throw new ArtifactError("Use a JSON path under artifacts/.");
    const { path } = input;
    const root = realpathSync(projectRoot());
    const file = resolve(root, path);
    let contents: string;
    try {
      if (!file.startsWith(resolve(root, "artifacts") + sep) || realpathSync(file) !== file)
        throw new ArtifactError("Artifact links are not supported.");
      const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > 5 * 1024 * 1024)
          throw new ArtifactError("Expected a regular JSON file up to 5 MiB.");
        contents = readFileSync(fd, "utf8");
      } finally {
        closeSync(fd);
      }
    } catch (error) {
      if (error instanceof ArtifactError) throw error;
      throw new ArtifactError("Cannot read " + path + ". Check that the file exists.");
    }
    try {
      return JSON.parse(contents);
    } catch {
      throw new ArtifactError(path + " contains invalid JSON.");
    }
  },
};
