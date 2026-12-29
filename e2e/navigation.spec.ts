import { test,expect } from "@playwright/test";
for(const width of [390,1280]) test("workspace keyboard navigation at "+width,async({page})=>{
  await page.setViewportSize({width,height:800});
  await page.goto("/reports");
  if(width===390) await page.getByRole("button",{name:"Open sidebar"}).click();
  await page.getByRole("button",{name:"Collapse sidebar"}).click();
  await page.getByRole("button",{name:"Open sidebar"}).press("Enter");
  for(const label of ["Store","Agents","Goals","New chat"]) await expect(page.getByRole("link",{name:label}).first()).toBeVisible();
  await expect(page.getByRole("searchbox").or(page.getByLabel("Search workspace"))).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(width);
});
