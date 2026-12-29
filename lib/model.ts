import { chatgpt, openai } from "eve/models/openai";

export const model = process.env.VERCEL || process.env.OPENAI_API_KEY
  ? openai(process.env.MOLLY_MODEL || undefined)
  : chatgpt(process.env.MOLLY_MODEL || undefined);
