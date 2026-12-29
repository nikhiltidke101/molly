import { test, expect } from "@playwright/test";

test("resume a chat, inspect a source, then save an answer", async ({ page }) => {
  await page.goto("/store");
  await page
    .getByLabel("Choose a file", { exact: true })
    .setInputFiles({
      name: "guide.md",
      mimeType: "text/markdown",
      buffer: Buffer.from("Albatross positioning guide"),
    });
  await expect(page.getByRole("link", { name: /Saved guide.md/ })).toBeVisible();
  await page.getByRole("link", { name: "New chat" }).click();
  const input = page.getByLabel("Ask Molly");
  await input.fill("Albatross");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.waitForURL(/\/chat\/[^/]+$/);
  await page.reload();
  await expect(page.getByText(/Albatross positioning guide/).first()).toBeVisible({ timeout: 10000 });
  await page.getByRole("button", { name: "[1]", exact: true }).first().click();
  await expect(page.locator("dialog mark")).toHaveText("Albatross positioning guide");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Save to Store" }).click();
  await page.getByRole("link", { name: "View saved reply" }).click();
  await expect(page.locator("#report-body")).toContainText("Albatross positioning");
});
