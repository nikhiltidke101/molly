export function blueprintName(slug: string) {
  return slug.charAt(0).toUpperCase() + slug.slice(1).replaceAll("-", " ");
}

export function dateTime(at: number, timeZone = "Asia/Kolkata") {
  return (
    new Date(at).toLocaleString("en-US", {
      timeZone,
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) + (timeZone === "Asia/Kolkata" ? " IST" : " " + timeZone)
  );
}

export function duration(ms: number) {
  if (ms < 1000) return ms + " ms";
  if (ms < 60_000) return (ms / 1000).toFixed(1) + " s";
  return Math.floor(ms / 60_000) + "m " + Math.floor((ms % 60_000) / 1000) + "s";
}

export function runUrl(blueprint: string, id?: string) {
  return "/blueprint/" + blueprint + "?tab=runs" + (id ? "&run=" + id : "");
}

export function watchlistSummary({
  companies,
  pages,
  feeds,
  profiles,
  additional,
}: {
  companies: number;
  pages: number;
  feeds?: number;
  profiles: number;
  additional?: number;
}) {
  return [
    companies + (companies === 1 ? " company" : " companies"),
    pages + (pages === 1 ? " page" : " pages"),
    ...(feeds ? [feeds + (feeds === 1 ? " feed" : " feeds")] : []),
    profiles + (profiles === 1 ? " X profile" : " X profiles"),
    ...(additional ? [additional + (additional === 1 ? " other source" : " other sources")] : []),
  ].join(" · ");
}
