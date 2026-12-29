import { test, expect, type Page } from "@playwright/test";

async function upload(page: Page, name: string, content: string) {
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({
    name, mimeType: "text/plain", buffer: Buffer.from(content),
  });
}

test("Store keeps old evidence after replacement, supports keyboard inspection and rejects malformed files", async ({ page }) => {
  await page.goto("/store");
  const rows = Array.from({ length: 16 }, (_, i) => "Other " + i + ",0").join("\n");
  const csv = "company,clicks\n" + rows + "\nGlean,120";
  await upload(page, "ranking.csv", csv);
  const old = page.getByRole("link", { name: "Saved ranking.csv · Version 1" });
  await expect(old).toBeVisible();
  const firstLink = await old.getAttribute("href");
  await upload(page, "ranking.csv", csv.replace("Glean", "Slack"));
  await page.getByRole("link", { name: "Saved ranking.csv · Version 2" }).press("Enter");
  await expect(page.getByRole("cell", { name: "Slack" })).toBeVisible();
  await page.getByText("Version history").click();
  await expect(page.getByRole("link", { name: "Version 1" })).toHaveAttribute("href", firstLink!);
  await page.getByRole("link", { name: "Version 1" }).click();
  await expect(page.getByRole("cell", { name: "Glean" })).toBeVisible();
  const row = page.getByRole("button", { name: "Row 18" });
  await row.press("Enter");
  const panel = page.getByRole("dialog", { name: "Source evidence" });
  await expect(panel.locator("mark")).toContainText("company: Glean");
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();

  for (const [name, text, label, expected] of [
    ["notes.md", "# Notes\n\nA paragraph", "Passage 2", "A paragraph"],
    ["numbers.json", '{"stats":[{"clicks":120}]}', "/stats/0/clicks", "120"],
  ]) {
    await page.goto("/store");
    await upload(page, name, text);
    await page.getByRole("link", { name: "Saved " + name + " · Version 1" }).press("Enter");
    if (name.endsWith(".md")) await page.getByText("Choose a passage for a goal").press("Enter");
    const button = page.getByRole("button", { name: label });
    await button.press("Enter");
    await expect(panel.locator("mark")).toContainText(expected);
    await panel.getByRole("button", { name: "Close evidence" }).press("Enter");
    await expect(button).toBeFocused();
  }
  await page.goto("/store");
  await upload(page, "broken.json", "{");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("invalid JSON");
  await page.getByRole("button", { name: "List view" }).press("Enter");
  await page.getByRole("searchbox", { name: "Search files" }).fill("ranking");
  await expect(page.getByRole("link", { name: /ranking.csv/ })).toHaveCount(1);
  await expect(page.getByRole("link", { name: /notes.md/ })).toHaveCount(0);
  await page.goto("/reports");
  await expect(page.getByRole("main")).toBeVisible();
});
