import type { z } from "zod";
import type { Company, Report } from "../../../lib/report";
import type { ReportWindow } from "../../../lib/window";
import type { HttpRequest, SourceCheck, ToolCall } from "../../../lib/trace";
import { monitor, optionsSchema } from "../subagents/competitor_monitor/lib/monitor";

export type PageReader = (
  site: string,
  record?: (request: HttpRequest) => void,
) => Promise<{ url: string; html: string }>;

export type Subagent = {
  options: z.ZodType;
  run: (context: {
    task: string;
    recordTool: (call: ToolCall, companies?: string[]) => void;
    window: ReportWindow;
    history: Report[];
    previous: Company[];
    options: Record<string, unknown>;
    read?: PageReader;
    checks: SourceCheck[];
  }) => Promise<Company[]>;
};

// Only registered code can execute. A subagent returns the findings for the next step.
export const subagents: Record<string, Subagent> = {
  competitor_monitor: {
    options: optionsSchema,
    run: monitor,
  },
};
