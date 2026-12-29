import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";

export const read = ["read_artifact", { path: "artifacts/watchlist.json" }] as const;
export const write = (markdown: string, findings: unknown[] = []) =>
  ["write_artifact", { markdown, findings }] as const;

// Script only the model's replies. The AI SDK still validates and executes
// the real tools, streams the results back and observes the step limit.
export function fixture(...turns: (string | readonly [string, unknown])[]) {
  let index = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const next = turns[index++];
      if (!next) throw new Error("Unexpected model turn");
      const id = "call-" + index;
      const text = typeof next === "string";
      return {
        stream: convertArrayToReadableStream([
          { type: "stream-start", warnings: [] },
          ...(text
            ? [
                { type: "text-start" as const, id },
                { type: "text-delta" as const, id, delta: next },
                { type: "text-end" as const, id },
              ]
            : [
                {
                  type: "tool-call" as const,
                  toolCallId: id,
                  toolName: next[0],
                  input: JSON.stringify(next[1]),
                },
              ]),
          {
            type: "finish",
            finishReason: { unified: text ? "stop" : "tool-calls", raw: undefined },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
          },
        ]),
      };
    },
  });
}
