import { test, expect } from "@playwright/test";
import { makeImei } from "../../src/domain/engine";
import {
  enter,
  state,
  savePurchase,
  purchaseDraft,
} from "../fixtures/transactions";
test("purchase saves supplier, catalog, per-device target prices and full Cash payment together", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page, 2);
  const data = await state(page);
  expect(data.suppliers).toHaveLength(1);
  expect(data.variants).toHaveLength(1);
  expect(data.devices.map((d) => d.targetPrice)).toEqual([1200100, 1200200]);
  expect(data.payments[0]).toMatchObject({
    method: "Cash",
    amount: 2000000,
    advance: 0,
  });
  expect(data.payments[0].allocations[0].purchaseId).toBe(data.purchases[0].id);
  await page.reload();
  expect((await state(page)).devices).toEqual(data.devices);
  await page.goto(`/inventory/devices/${data.devices[0].id}`);
  await expect(page.getByText("Target price", { exact: true })).toBeVisible();
});
test("invalid IMEI rolls back inline records and leaves draft editable", async ({
  page,
}) => {
  await enter(page);
  await purchaseDraft(page);
  const before = await state(page);
  await page.getByLabel("IMEI for phone 1", { exact: true }).fill("123");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page.getByText(/valid checksum/)).toBeVisible();
  expect(await state(page)).toEqual(before);
});

test("a later purchase reuses the supplier and catalog while keeping its own target price", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  const before = await state(page);
  await purchaseDraft(page);
  await page
    .getByLabel("IMEI for phone 1", { exact: true })
    .fill(makeImei(97001));
  await page.getByLabel("Target price for phone 1").fill("18000");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/inventory\/purchases\/PUR-/);
  const after = await state(page);
  expect(after.suppliers).toHaveLength(1);
  expect(after.variants).toHaveLength(1);
  expect(after.devices[1].variantId).toBe(before.devices[0].variantId);
  expect(after.devices[1].targetPrice).toBe(1800000);
  expect(after.devices[0].targetPrice).toBe(before.devices[0].targetPrice);
});
