import { z } from "zod";

export const specialists = ["competitor_monitor","content_strategist","seo_research","seo_monitor","competitor_research"] as const;
export const specialist = z.enum(specialists);
export type Specialist = z.infer<typeof specialist>;
export const requestSchema = z.object({
  agent: specialist, topic:z.string().trim().max(500).default(""),
  versionIds:z.array(z.string().min(1).max(160)).max(12).default([]),
});
export type ResearchRequest = z.infer<typeof requestSchema>;
export const citationSchema = z.object({
  versionId:z.string().min(1).max(160),
  locator:z.string().regex(/^(?:(?:md|web):[1-9]\d*|csv:(?:[2-9]|[1-9]\d+)|json:(?:\/[\s\S]*)?)$/),
});
export type EvidenceRef = z.infer<typeof citationSchema>;
export type ResearchResult = {
  name:string; text:string; citations: EvidenceRef[];
  sources?: {url:string;text:string;at:number}[];
};
export const approvalSchema = z.strictObject({
  id:z.string().min(1), decision:z.enum(["approve","reject"]),
});
