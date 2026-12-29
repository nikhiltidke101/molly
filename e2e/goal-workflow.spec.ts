import { test, expect } from "@playwright/test";

test("a cited play needs review, and measurements remain independent of the checklist", async ({ page }) => {
  await page.goto("/store");
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({
    name: "support-page.csv", mimeType: "text/csv",
    buffer: Buffer.from("subject,source,windowDays,end,clicks\n/support,GSC,28,2026-02-25,1120"),
  });
  await page.getByRole("link", { name: "Saved support-page.csv · Version 1" }).click();
  await page.getByRole("link", { name: "Use in goal" }).click();
  await page.getByLabel("Goal name").fill("Increase organic clicks");
  await page.getByLabel("Primary subject").fill("/support");
  await page.getByLabel("Metric", { exact: true }).fill("clicks");
  await page.getByLabel("Source", { exact: true }).fill("GSC");
  await page.getByLabel("Target", { exact: true }).fill("1250");
  await page.getByLabel("Review date").fill("2030-03-31");
  await page.getByLabel("Play name").fill("Revise the search snippet");
  await page.getByLabel("Why this play?").fill("Clarify the page intent");
  await page.getByLabel("Tasks", { exact: true }).fill("Review the copy");
  await page.getByRole("button", { name: "Create goal" }).click();

  const task = page.getByRole("checkbox", { name: /Review the copy/ });
  await expect(task).toBeDisabled();
  await page.getByRole("button", { name: "Approve play" }).click();
  await expect(task).toBeEnabled();
  await task.click();
  await expect(page.getByText("monitoring", { exact: true })).toBeVisible();
  await expect(page.getByText("No measurements yet")).toBeVisible();
  await task.click();
  await expect(page.getByText("in progress", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Add measurement" }).click();
  await page.getByLabel("Measured value").fill("1000");
  await page.getByLabel("Period ending").fill("2026-01-28");
  await page.getByRole("button", { name: "Save measurement" }).click();
  await expect(page.getByText("Through 2026-01-28")).toBeVisible();
  await page.getByRole("button", { name: "Add measurement" }).click();
  await page.getByLabel("Use data from").selectOption({ label: "support-page.csv · v1" });
  await expect(page.getByLabel("Period ending")).toHaveValue("2026-02-25");
  await page.getByRole("button", { name: "Save measurement" }).click();
  await expect(page.getByText(/12%.*since baseline/)).toBeVisible();
  await page.getByRole("button", { name: "Subjects", exact: true }).click();
  await expect(page.getByText("/support · Primary")).toBeVisible();
  await page.getByRole("button", { name: "Evidence", exact: true }).click();
  await page.getByRole("button", { name: "clicks · Source" }).click();
  await expect(page.getByRole("dialog").locator("mark")).toContainText("1120");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Activity", exact: true }).click();
  await expect(page.getByText(/Reopened Review the copy/)).toBeVisible();
});
