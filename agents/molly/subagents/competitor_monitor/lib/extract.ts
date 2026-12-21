import { channel } from "./channel";
import { postTime } from "./dates";
import { load } from "cheerio/slim";
import { PageError } from "./web";

export type Observation = { title: string; url: string; date?: string; at?: number };

// A press aggregator mentioning another company is not evidence for this one.
const mentions: Record<string, RegExp> = {
  "calcalistech.com": /\bwonderful\b/i,
  "thenextweb.com": /\bserval\b/i,
  "prnewswire.com": /\bleena[ .-]?ai\b/i,
  "bvp.com/atlas": /\bleena[ .-]?ai\b/i,
  "globenewswire.com": /\bfireflies\b/i,
  "techcrunch.com": /\bdream[ -]?team\b/i,
  "stories.eqtventures.com": /\bedra\b/i,
  "investor.cdw.com": /\bdevrev\b/i,
  "techcommunity.microsoft.com": /\bcopilot\b/i,
};
function filterFor(company: string, site: string) {
  if (site === "dealroom.co/news") return company === "Edra" ? /\bedra\b/i : /\bfuture secure ai\b/i;
  if (site === "openai.com/index" && company === "DevRev") return /\bdevrev\b/i;
  return mentions[site];
}

function tidy(text: string) {
  return text
    .replace(/[\u200B-\u200D\u2060]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
function link(href: string | undefined, base: string) {
  if (!href) return base;
  const url = URL.parse(href, base);
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password) return base;
  return url.href;
}
const boilerplate =
  /^(?:the latest articles|advancing modern teamwork|building with AI|contact our press team|partner inquiries|media inquiries|earnings release|featured (posts?|article|press releases)|latest (articles|news|posts|quarterly report|events|presentation)|recent (posts|news)|press releases|filter by product|coming soon|previous incidents|major launches|corporate overview|the .* blog|.*release notes|this is the default text value|glean betas|product and feature retirements|.*newsletter|read more|in the news|lorem ipsum.*|contact sales|subscribe|view all.*|book a demo|press [＆&] media|about parloa|explore the newsroom|what.s new at databricks|databricks in the news|check out our press kit|additional content)$/i;

export function extract(company: string, site: string, page: { url: string; html: string }) {
  const $ = load(page.html);
  $("script, style, svg, noscript, template, nav, footer, aside, [role=navigation]").remove();
  const results: Observation[] = [];
  const filter = filterFor(company, site);
  function add(raw: string, href?: string, date?: string) {
    const text = tidy(raw).replace(/^(.{24,})\1$/, "$1");
    if (text.length < 8 || boilerplate.test(text) || (filter && !filter.test(text))) return;
    const url = link(href, page.url);
    results.push({ title: text, url, date: date ? tidy(date) : undefined });
  }

  if (channel(site) === "X") {
    const handle = site.split("/")[1];
    $("article").each((_, article) => {
      const post = $(article);
      const anchor = post.find('a[href*="/status/"]').first();
      const url = new URL(link(anchor.attr("href"), page.url));
      if (
        !/^\/[^/]+\/status\/\d+$/.test(url.pathname) ||
        url.hostname !== "x.com" ||
        url.pathname.split("/")[1]?.toLowerCase() !== handle.toLowerCase()
      )
        return;
      const text = post.find('[data-testid="tweetText"], [id$="-text"], [lang][dir=auto]').first().text();
      const date =
        anchor.find("time[datetime]").attr("datetime") ||
        post.find("time[datetime]").first().attr("datetime") ||
        postTime(url.pathname.split("/")[3]) ||
        anchor.text();
      add(text, url.href, date);
    });
    if (!results.length) throw new PageError("No public posts readable for this handle.");
    return results;
  }

  const main = $("main").text().trim().length > 80 ? $("main") : $("body");
  main.find("[hidden]").remove();
  // Keep dates local to their own entry. A page-wide timestamp can describe an unrelated edit.
  function itemDate(element: typeof main) {
    const card = element.closest("article, .release-notes-entry, .rkv-card, li, [itemtype*='Article']");
    const link = element.closest("a[href]");
    const selector =
      'time, [itemprop="datePublished"], [itemprop="dateModified"], [class*="postDate"], [class*="publish-date"], [class*="card-date"], .date, [data-date]';
    for (const dates of [
      element.find(selector),
      link.find(selector),
      element.siblings(selector),
      card.find(selector),
    ]) {
      const updated = dates.filter('[itemprop="dateModified"], .updated');
      const date = updated.length === 1 ? updated : dates;
      if (date.length === 1) {
        return date.attr("datetime") || date.attr("content") || date.attr("data-date") || date.text();
      }
    }
    const previous = element.prev().text().trim();
    if (/^[a-z]+ \d{1,2}, 20\d{2}$/i.test(previous)) return previous;
    return (link.attr("href") || element.find("a[href]").attr("href"))?.match(
      /\/(20\d{2}-\d{2}-\d{2})(?:[-/]|$)/,
    )?.[1];
  }
  if (channel(site) === "Pricing") {
    main.find("br, p, div, span, li, h1, h2, h3, h4, button").after(" ");
    const text = tidy(main.text());
    const prices = Array.from(
      text.matchAll(
        /(?:[$€£]\s?\d[\d,.]*|\d[\d,.]*\s?[€£])(?:\s?(?:\/|per )\s?(?:user|seat|month|year|mo))?/gi,
      ),
    );
    for (const price of prices) {
      if (site === "lindy.ai/pricing" && results.length === 2) break;
      const before = text.slice(Math.max(0, price.index - 53), price.index);
      const after = text.slice(price.index + price[0].length, price.index + price[0].length + 18);
      if (
        /start with\s*$/i.test(before) ||
        /credits?\s*$/i.test(before) ||
        /^\s*(?:in |free )?credits/i.test(after) ||
        results.some((r) => r.title.endsWith(" " + price[0]))
      )
        continue;
      if (site.includes("copilot/pricing") && !before.includes("Microsoft 365 Copilot")) continue;
      const plan = before.match(
        /\b(Microsoft 365 Copilot|Professional|Teams?|Advanced|Starter|Business|Free|Pro|Max|Enterprise)\b(?!.+\b(?:Professional|Teams?|Advanced|Starter|Business|Free|Pro|Max|Enterprise)\b)/i,
      );
      if (plan) {
        add(plan[1] + " · " + price[0]);
        continue;
      }
      add((price.index > 53 ? "…" + before.replace(/^\S*\s/, "") : before) + price[0]);
    }
    if (!results.length)
      add(text.match(/.{0,24}(?:contact sales|talk to sales|tailored quote).{0,90}/i)?.[0] ?? "");
  } else {
    if (site === "ir.freshworks.com") {
      main.find("a[href*='/news/news-details/']").each((_, element) => {
        const release = $(element).attr("href");
        if (release)
          add(release.split("/").at(-2)?.replaceAll("-", " ") ?? "", release, itemDate($(element)));
      });
    }
    if (site === "usepylon.com/changelog") {
      main.find(".cr_features-row").each((_, row) => {
        const id = $(row).attr("id");
        add($(row).find(".cr_entry-text").text(), id && "#" + id, id?.slice(0, 10));
      });
    }
    const headings =
      site === "parloa.com/parloa-in-the-press"
        ? "h5"
        : site === "docs.glean.com/release-notes"
          ? "h4"
          : site === "notion.com/releases"
            ? "h2"
            : "h1, h2, h3, h4";
    let date: string | undefined;
    let dateParent: unknown;
    main.find(headings).each((_, element) => {
      const heading = $(element);
      const text = tidy(heading.clone().find("time").remove().end().text());
      const id = heading.attr("id");
      const anchor =
        heading.closest("a[href]").attr("href") ||
        heading.find("a[href]").first().attr("href") ||
        heading.closest(".rkv-card").find("a[href]").first().attr("href") ||
        heading.siblings('a[href*="/news/"]').first().attr("href");
      if (/^(?:[A-Z][a-z]+ \d{1,2}, 20\d{2}|20\d{2}-\d{2}-\d{2})$/.test(text)) {
        date = text;
        dateParent = element.parent;
        heading.nextUntil("h2", ".devsite-release-note").each((_, note) => {
          add($(note).find("p").first().text(), id && "#" + id, date);
        });
        return;
      }
      if (/^\S{31,}$/.test(text)) return;
      if (element.name === "h1" && text.length < 29 && !anchor && site !== "status.devrev.ai") return;
      add(
        text,
        anchor || (id && "#" + id),
        itemDate(heading) || (element.parent === dateParent ? date : undefined),
      );
    });

    // Some card grids (and shared news sites) use links without heading tags.
    main.find("a[href]").each((_, element) => {
      const a = $(element);
      if (
        !filter &&
        !/\/(blog|news|index|changelog|press|updates|release|posts|parloa-in-the-press)\//i.test(
          a.attr("href") ?? "",
        )
      )
        return;
      if (a.closest(headings).length || a.find(headings).length) return;
      const date = itemDate(a);
      a.find("time, [aria-hidden=true]").remove();
      a.find("div,p,span").after(" ");
      const title = tidy(a.text()).replace(/\s*read more\s*$/i, "");
      if (title.length > 14) add(title, a.attr("href"), date);
    });
  }
  if (!results.length && !filter) throw new PageError("No readable updates found in the page HTML.");
  return results;
}
