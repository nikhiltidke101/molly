import type { Source } from "./report";

export type Trigger = "dashboard" | "direct" | "scheduled" | { tool: string };

export type ToolCall = {
  name: "read_watchlist";
  artifact: string;
  startedAt: number;
  finishedAt: number;
  result?: { companies: number; pages: number; feeds?: number; profiles: number };
  error?: string;
};

export type HttpRequest = {
  method: "GET";
  url: string;
  startedAt: number;
  durationMs: number;
  status?: number;
  bytes?: number;
  error?: string;
};

export type SourceCheck = {
  site: string;
  startedAt?: number;
  durationMs?: number;
  // Earlier snapshots lack request details. An empty array means no HTTP calls were recorded.
  reader?: "http" | "custom" | "skipped" | "unavailable";
  requests?: HttpRequest[];
  outcomes: {
    company: string;
    error?: string;
    unavailable?: string;
    extracted?: number;
    skipped?: Source["skipped"];
    content?: { changed: boolean; added: number; removed: number };
    items: Source["items"];
    baseline?: boolean;
  }[];
};
