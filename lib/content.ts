import { load } from "cheerio/slim";
import { contentHash } from "./identity";

// Long enough to cover a pricing table or a changelog page, small enough to keep
// a report readable. The text is kept so the next run can diff against it.
export const maxContentChars = 6000;

export function readableText(html: string) {
  const $ = load(html);
  $("script, style, svg, noscript, template, nav, footer, aside, header, form, [role=navigation]").remove();
  const main = $("main").text().trim().length > 80 ? $("main") : $("body");
  // Keep block boundaries so a diff reads as changed sentences, not one blob.
  main.find("br").replaceWith("\n");
  main.find("p, li, h1, h2, h3, h4, h5, h6, tr, div, section, article").after("\n");
  return main
    .text()
    .replace(/[\u200B-\u200D\u2060]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim()
    .slice(0, maxContentChars);
}

export function pageContent(html: string) {
  const text = readableText(html);
  return { hash: contentHash(text), words: text ? text.split(" ").length : 0, text };
}

// Sentences are the unit of change: a rewritten pricing page shows up as new
// sentences even when no dated item moved.
export function textDiff(previous: string, next: string) {
  const sentences = (text: string) =>
    text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length >= 24);
  const before = new Map(sentences(previous).map((sentence) => [sentence.toLowerCase(), sentence]));
  const after = new Map(sentences(next).map((sentence) => [sentence.toLowerCase(), sentence]));
  const cut = (sentence: string) => (sentence.length > 160 ? sentence.slice(0, 157) + "…" : sentence);
  return {
    added: [...after].filter(([key]) => !before.has(key)).slice(0, 5).map(([, value]) => cut(value)),
    removed: [...before].filter(([key]) => !after.has(key)).slice(0, 5).map(([, value]) => cut(value)),
  };
}
