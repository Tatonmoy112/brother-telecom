import { test, expect } from "@playwright/test";
import {
  enter,
  savePurchase,
  saleDraft,
  confirmSale,
  state,
} from "../fixtures/transactions";
import { switchAccount } from "../fixtures/select";
test("purchase and sale synchronize inventory, reports and explicit reset", async ({
  page,
}) => {
  test.setTimeout(180000);
  await enter(page);
  await savePurchase(page, 2);
  const bought = await state(page);
  await saleDraft(page);
  await confirmSale(page);
  for (const route of [
    "/dashboard",
    "/inventory",
    "/suppliers",
    "/customers",
    "/reports/purchases",
    "/reports/sales",
    "/reports/gross-profit",
    "/reports/payments",
  ]) {
    await page.goto(route);
    await expect(page.locator(".page-head")).toBeVisible();
  }
  const before = await state(page);
  expect(before.devices.filter((d) => d.status === "In Stock")).toHaveLength(1);
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Workspace data", exact: true }).click();
  await page
    .getByRole("button", { name: "Reset workspace", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Reset all workspace data", exact: true })
    .click();
  const after = await state(page);
  expect(after.devices).toEqual([]);
  expect(after.settings).toEqual(before.settings);
  expect(after.settings.invoiceSequence).toBe(
    bought.settings.invoiceSequence + 1,
  );
});
test("staff can sell existing stock but cannot access supplier costs or settings", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  await switchAccount(page, "staff");
  await saleDraft(page);
  await confirmSale(page);
  for (const route of [
    "/suppliers",
    "/reports",
    "/settings",
    "/inventory/purchases/new",
  ]) {
    await page.goto(route);
    await expect(
      page.getByRole("heading", { name: "Owner access required", exact: true }),
    ).toBeVisible();
  }
});
