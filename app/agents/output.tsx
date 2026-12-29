import Markdown from "react-markdown";
import { getText } from "@/db/workspace";
import type { ResearchResult } from "@/lib/contracts";
export async function Output({ id }: { id: string }) {
  const report: ResearchResult = JSON.parse(await getText(id));
  return (
    <article className="document">
      <Markdown skipHtml disallowedElements={["img"]}>
        {report.text}
      </Markdown>
    </article>
  );
}
