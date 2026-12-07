import { expect, type Page } from "@playwright/test";
import { makeImei } from "../../src/domain/engine";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { selectOption } from "./select";
import type { DemoState } from "../../src/domain/types";
export async function enter(page: Page, role = "Owner") {
  await page.goto("/");
  await page
    .getByRole("button", { name: new RegExp(`Continue as ${role}`) })
    .first()
    .click();
  await expect(page.locator(".page-head")).toBeVisible({ timeout: 30000 });
}
export async function state(page: Page): Promise<DemoState> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    WORKSPACE_STORAGE,
  );
}
export async function purchaseDraft(page: Page, count = 1) {
  await page.goto("/inventory/purchases/new");
  await page
    .getByRole("combobox", { name: "Supplier name", exact: true })
    .fill("Client Supplier");
  await page.getByLabel("Mobile number", { exact: true }).fill("01711223344");
  await page.getByLabel("Supplier address").fill("Dhaka");
  await page.getByLabel("Bill number", { exact: true }).fill("BILL-CLIENT");
  for (let i = 1; i <= count; i++) {
    if (i > 1)
      await page
        .getByRole("button", { name: "Add phone", exact: true })
        .click();
    for (const [field, value] of [
      ["Brand", "Client Brand"],
      ["Model", "Client Model"],
      ["ROM", "256 GB"],
      ["RAM", "8 GB"],
      ["Color", "Black"],
    ]) {
      await page
        .getByRole("combobox", { name: `${field} for phone ${i}`, exact: true })
        .fill(value);
    }
    await page
      .getByLabel(`IMEI for phone ${i}`, { exact: true })
      .fill(makeImei(96000 + i));
    await page.getByLabel(`Purchase rate for phone ${i}`).fill("10000");
    await page
      .getByLabel(`Target price for phone ${i}`)
      .fill(String(12000 + i));
  }
}
export async function savePurchase(page: Page, count = 1) {
  await purchaseDraft(page, count);
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/inventory\/purchases\/PUR-/, {
    timeout: 60000,
  });
}
export async function saleDraft(page: Page, deviceIds?: string[]) {
  const data = await state(page);
  const ids = deviceIds ?? [
    data.devices.find((d) => d.status === "In Stock")!.id,
  ];
  await page.goto("/sales/new");
  await page
    .getByRole("combobox", { name: "Customer name", exact: true })
    .fill("Client Customer");
  await page.getByLabel("Customer number").fill("01811223344");
  await page.getByLabel("Customer address").fill("Dhaka");
  for (let i = 0; i < ids.length; i++) {
    if (i)
      await page
        .getByRole("button", { name: "Add phone", exact: true })
        .click();
    const device = data.devices.find((d) => d.id === ids[i])!;
    const variant = data.variants.find((v) => v.id === device.variantId)!;
    const model = data.models.find((m) => m.id === variant.modelId)!;
    for (const [field, value] of [
      ["Brand", model.brandId],
      ["Model", model.id],
      ["ROM", variant.storage],
      ["RAM", variant.ram || "__none"],
      ["Color", variant.color],
    ]) {
      await selectOption(
        page.getByRole("combobox", {
          name: `${field} for phone ${i + 1}`,
          exact: true,
        }),
        value,
      );
    }
    await chooseImei(page, device.imei1, i + 1);
    await page
      .getByLabel(`Price for phone ${i + 1}`, { exact: true })
      .fill("15000");
  }
}
export async function chooseImei(page: Page, imei: string, row = 1) {
  await page
    .getByRole("combobox", { name: `IMEI for phone ${row}`, exact: true })
    .fill(imei);
  await page.getByRole("option", { name: imei, exact: true }).click();
}
export async function confirmSale(page: Page) {
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", {
      name: "Invoice preview - not yet saved",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page).toHaveURL(/\/invoice$/, { timeout: 60000 });
}
export async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth + 1,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          ".content,.content-inner,.transaction-entry,.card,.entry-fields,.phone-entry",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    ),
  ).toEqual([]);
}
