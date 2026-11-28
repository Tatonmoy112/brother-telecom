import { test, expect } from "@playwright/test";
import {
  enter,
  savePurchase,
  saleDraft,
  state,
} from "../fixtures/transactions";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
test("preview is read-only, back preserves values, confirmation posts once", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  await saleDraft(page);
  const before = await state(page);
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  expect(await state(page)).toEqual(before);
  await page.getByRole("button", { name: "Back to edit", exact: true }).click();
  await expect(
    page.getByLabel("Price for phone 1", { exact: true }),
  ).toHaveValue("15000");
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm sale", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page).toHaveURL(/invoice$/);
  const after = await state(page);
  expect(after.sales).toHaveLength(1);
  expect(after.settings.invoiceSequence).toBe(
    before.settings.invoiceSequence + 1,
  );
});
test("stale preview cannot post and keeps the draft", async ({ page }) => {
  await enter(page);
  await savePurchase(page);
  await saleDraft(page);
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await page.evaluate((key) => {
    const snapshot = JSON.parse(localStorage.getItem(key)!);
    snapshot.data.settings.name = "Updated shop";
    localStorage.setItem(key, JSON.stringify(snapshot));
  }, WORKSPACE_STORAGE);
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page.getByText(/Workspace changed/)).toBeVisible();
  expect((await state(page)).sales).toHaveLength(0);
});
