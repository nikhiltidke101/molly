import type { Source } from "./reports";

export type Trigger = "dashboard" | "direct" | "scheduled" | { tool: string };

export type FetchTool =
  | "fetch_web"
  | "fetch_github"
  | "fetch_feeds"
  | "fetch_x"
  | "fetch_news"
  | "fetch_linkedin"
  | "fetch_youtube"
  | "fetch_reddit"
  | "fetch_hackernews";

export type ToolCall = {
  startedAt: number;
  finishedAt: number;
  error?: string;
} & (
  | {
      name: "read_watchlist" | "read_artifact" | "write_artifact";
      bytes?: number;
      artifact: string;
      result?: { companies: number; pages: number; feeds?: number; profiles: number; additional?: number };
      batch?: never;
    }
  | {
      name: FetchTool;
      artifact?: never;
      result?: never;
      batch: { total: number; read: number; failed: number; unavailable: number; requests: number };
    }
);

export type HttpRequest = {
  method: "GET" | "POST";
  endpoint?: string;
  costUsd?: number;
  maxCostUsd?: number;
  url: string;
  startedAt: number;
  durationMs: number;
  status?: number;
  bytes?: number;
  error?: string;
};

export type SourceCheck = {
  tool?: FetchTool;
  warning?: string;
  site: string;
  evidence?: { url: string; text: string };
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
