import type { z } from "zod";
import type { Company, Report } from "../../../lib/report";
import type { ReportWindow } from "../../../lib/window";
import type { SourceCheck, ToolCall } from "../../../lib/trace";
import {
  monitor,
  optionsSchema,
  type PageReader,
} from "../subagents/competitor_monitor/lib/monitor";

// A page reader returns HTML for a website or JSON for a provider feed.
export type { PageReader };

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
