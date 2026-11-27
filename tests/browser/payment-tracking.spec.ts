import { test, expect, type Page } from "@playwright/test";
import { createSeed } from "../fixtures/seed";
import { selectOption } from "../fixtures/select";
import { today, transact, supplierBalance } from "../../src/domain/engine";
import { saleSettlement } from "../../src/domain/customers";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import type { DemoState } from "../../src/domain/types";
const saved = (page: Page): Promise<DemoState> =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    WORKSPACE_STORAGE,
  );
function fixture() {
  const original = createSeed();
  const device = original.devices.find(
    (d) => d.variantId === "variant-1" && d.status === "In Stock",
  )!;
  const result = transact(
    original,
    "owner",
    {
      type: "saleEntry",
      newCustomer: {
        name: "Tracking Customer",
        phone: "01933110022",
        email: "",
        address: "Dhaka",
        notes: "",
      },
      input: {
        date: today(),
        customer: "",
        phone: "",
        paymentMode: "Credit sale",
        dueDate: today(),
        lines: [{ deviceId: device.id, price: 11000000, discount: 0 }],
        received: 6000000,
        tendered: 6000000,
        method: "Cash",
        reference: "",
      },
    },
    crypto.randomUUID(),
  );
  return { data: result.state, saleId: result.reference };
}
async function load(page: Page, data: DemoState, route: string) {
  await page.addInitScript(
    ({ key, data }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ data, userId: "owner" }));
    },
    { key: WORKSPACE_STORAGE, data },
  );
  await page.goto(route);
}
test("mobile-wallet customer collections store transaction details and receipts mask the receiving number", async ({
  page,
}) => {
  const { data, saleId } = fixture();
  await load(page, data, `/sales/${saleId}`);
  await page
    .getByRole("button", { name: "Collect payment", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Collect customer payment",
    exact: true,
  });
  await dialog.getByLabel("Collection amount", { exact: true }).fill("30000");
  await selectOption(
    dialog
      .locator(".field")
      .filter({ hasText: /Collection method/ })
      .getByRole("combobox"),
    "Mobile wallet",
  );
  await dialog
    .getByRole("combobox", { name: "MFS / provider name", exact: true })
    .fill("bKash");
  await dialog
    .getByLabel("Transaction ID", { exact: true })
    .fill("MFS-COLLECTION-UI");
  await dialog
    .getByLabel("Receiving wallet / mobile number", { exact: true })
    .fill("01700123456");
  await dialog
    .getByRole("button", { name: "Save collection", exact: true })
    .click();
  await expect(page).toHaveURL(/\/customers\/payments\/COL-/);
  await expect(page.locator(".invoice")).toContainText("bKash");
  await expect(page.locator(".invoice")).not.toContainText("01700123456");
  const after = await saved(page);
  expect(
    saleSettlement(
      after,
      after.sales.find((s) => s.id === saleId)!,
    ).due,
  ).toBe(2000000);
  expect(after.payments.at(-1)?.paymentDetails).toMatchObject({
    kind: "mobile",
    walletNumber: "01700123456",
  });
});
test("bank supplier payments preserve account numbers, allocations and printed receipt details", async ({
  page,
}) => {
  const data = createSeed();
  const supplier = data.suppliers.find(
    (s) => supplierBalance(data, s.id) > 1000000,
  )!;
  const before = supplierBalance(data, supplier.id);
  await load(page, data, "/suppliers/payments");
  await selectOption(
    page.getByRole("combobox", { name: "Select supplier", exact: true }),
    supplier.id,
  );
  await page.getByLabel("Payment amount *", { exact: true }).fill("10000");
  await selectOption(
    page.getByRole("combobox", { name: "Select payment method", exact: true }),
    "Bank transfer",
  );
  await page.getByLabel("Bank name", { exact: true }).fill("City Bank");
  await page
    .getByLabel("Transaction ID", { exact: true })
    .fill("BANK-SUPPLIER-UI");
  await page
    .getByLabel("Receiving account number", { exact: true })
    .fill("000123456789");
  await page.getByLabel("Branch", { exact: true }).fill("Dhanmondi");
  await page
    .getByRole("button", { name: "Record payment", exact: true })
    .click();
  const receipt = page.getByRole("dialog", {
    name: "Supplier payment receipt",
    exact: true,
  });
  await expect(receipt).toContainText("City Bank");
  const after = await saved(page);
  expect(supplierBalance(after, supplier.id)).toBe(before - 1000000);
  expect(after.payments.at(-1)?.reference).toBe("BANK-SUPPLIER-UI");
  expect(after.payments.at(-1)?.paymentDetails).toMatchObject({
    kind: "bank",
    accountNumber: "000123456789",
    branch: "Dhanmondi",
  });
  const csv = page.waitForEvent("download");
  await receipt
    .getByRole("button", { name: "Download receipt", exact: true })
    .click();
  expect((await csv).suggestedFilename()).toMatch(/\.csv$/);
});
