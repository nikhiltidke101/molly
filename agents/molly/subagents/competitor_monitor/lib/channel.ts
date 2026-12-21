export function channel(site: string) {
  if (site.startsWith("x.com/")) return "X";
  if (site.includes("/pricing")) return "Pricing";
  if (/release|changelog|updates|status\./.test(site)) return "Product";
  if (site.includes("blog")) return "Blog";
  return "News";
}
