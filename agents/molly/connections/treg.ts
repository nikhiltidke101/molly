import { defineMcpClientConnection } from "eve/connections";

export default defineMcpClientConnection({
  url: "https://treg.to/mcp/",
  description: "Look up Treg research capabilities and pricing.",
  // Catalog only. Paid requests are disabled.
  tools: { allow: ["catalog_search", "catalog_get"] },
  auth: {
    principalType: "app",
    async getToken() {
      const token = process.env.TREG_TOKEN?.trim();
      if (!token) {
        throw new Error("Set TREG_TOKEN in the GTM server environment.");
      }
      return { token };
    },
  },
});
