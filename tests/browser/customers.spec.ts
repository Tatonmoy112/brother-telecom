import { test, expect } from "@playwright/test";
import {
  enter,
  savePurchase,
  saleDraft,
  confirmSale,
  state,
} from "../fixtures/transactions";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
test("customer contact saves with sale and invoice retains its contact snapshot", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  await saleDraft(page);
  await confirmSale(page);
  const data = await state(page);
  expect(data.customers).toHaveLength(1);
  expect(data.sales[0]).toMatchObject({
    customer: "Client Customer",
    phone: "01811223344",
    customerAddress: "Dhaka",
  });
  await page.goto(`/customers/${data.customers![0].id}`);
  await expect(
    page.getByRole("heading", { name: "Client Customer", exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "Sales", exact: true }).click();
  await expect(
    page.getByRole("link", { name: data.sales[0].id, exact: true }).first(),
  ).toBeVisible();
});
test("invalid customer mobile and denied storage never persist an inline customer or sale", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  await saleDraft(page);
  const before = await state(page);
  await page.getByLabel("Customer number").fill("123");
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await expect(
    page.getByText(/valid Bangladesh mobile|valid mobile/),
  ).toBeVisible();
  expect(await state(page)).toEqual(before);
  await page.getByLabel("Customer number").fill("01811223344");
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      return original.call(this, name, value);
    };
  }, WORKSPACE_STORAGE);
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page.getByText(/No changes were committed/)).toBeVisible();
  expect(await state(page)).toEqual(before);
});
