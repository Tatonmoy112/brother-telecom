import { selectOption, switchAccount } from "../fixtures/select";
import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createSeed } from "../fixtures/seed";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { customerBalance, saleSettlement } from "../../src/domain/customers";
import { purchaseDue, supplierBalance } from "../../src/domain/engine";
import type { DemoState } from "../../src/domain/types";

const key = WORKSPACE_STORAGE;
const oldKey = "brother-telecom-demo-v1";
const widths = [320, 360, 390, 480, 768, 820, 1024, 1280, 1440];
async function enter(page: Page) {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await expect(page.locator(".page-head")).toBeVisible();
}
async function data(page: Page): Promise<DemoState> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    key,
  );
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() => ({
      document: document.documentElement.scrollWidth > innerWidth + 1,
      containers: [
        ...document.querySelectorAll<HTMLElement>(
          ".topbar,.content,.content-inner,.card,.page-head,.modal,.form-grid",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    })),
  ).toEqual({ document: false, containers: [] });
}

test("fresh workspace ignores old data and empty modules fit all established widths", async ({
  page,
}) => {
  // Ninety route loads plus screenshots can exceed three minutes in a concurrent Windows run.
  test.setTimeout(300000);
  const old = JSON.stringify({ data: createSeed(), userId: "owner" });
  await page.addInitScript(
    ({ oldKey, old }) => {
      if (!localStorage.getItem(oldKey)) localStorage.setItem(oldKey, old);
    },
    { oldKey, old },
  );
  await enter(page);
  const initial = await data(page);
  for (const field of [
    "suppliers",
    "customers",
    "brands",
    "models",
    "variants",
    "devices",
    "sales",
    "purchases",
    "payments",
    "audit",
  ] as const)
    expect(initial[field]).toEqual([]);
  expect(initial.users.map((u) => u.name)).toEqual(["Owner", "Sales Staff"]);
  expect(initial.settings.phone).toBe("");
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 640 : 800 });
    for (const route of [
      "dashboard",
      "suppliers",
      "products",
      "inventory",
      "customers",
      "sales",
      "reports/stock-summary",
      "settings",
      "sales/new",
      "inventory/purchases/new",
    ]) {
      await page.goto(`/${route}`);
      await expect(page.locator(".page-head")).toBeVisible();
      await fits(page);
      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).toHaveCount(0);
      if (
        [390, 1280].includes(width) &&
        ["dashboard", "sales/new", "inventory/purchases/new"].includes(route)
      )
        await page.screenshot({
          path: `artifacts/clean-${route.replaceAll("/", "-")}-${width}.png`,
          fullPage: true,
        });
    }
  }
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.locator(".page-head")).toBeVisible();
    expect(await data(page)).toEqual(initial);
  }
  expect(await page.evaluate((key) => localStorage.getItem(key), oldKey)).toBe(
    old,
  );
  expect(
    Buffer.byteLength(
      await page.evaluate((key) => localStorage.getItem(key)!, key),
    ),
  ).toBeLessThan(10000);
  await switchAccount(page, "staff");
  await expect(page).toHaveURL(/\/inventory$/);
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
});

test("first purchase, supplier payment, credit sale, collection and return reconcile from zero", async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await page.goto("/inventory/purchases/new");
  await page
    .getByRole("combobox", { name: "Search active suppliers" })
    .fill("Presentation Supply");
  await page
    .getByRole("combobox", { name: "Search model, storage, color or region" })
    .fill("First Phone");
  for (const [field, value] of [
    ["Brand", "First Brand"],
    ["Storage", "256 GB"],
    ["Color", "Silver"],
    ["Region", "Global"],
  ]) {
    const input = page.getByRole("combobox", {
      name: `${field} for item 1`,
      exact: true,
    });
    await input.fill(value);
    await input.press("Escape");
  }
  await page.getByLabel("Quantity for item 1").fill("2");
  await page.getByLabel("Purchase rate for item 1").fill("100000");
  await page.getByRole("button", { name: "Fill IMEI fields" }).click();
  await page.getByLabel("Paid at purchase", { exact: true }).fill("120000");
  await fits(page);
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
  const bought = await data(page);
  expect([
    bought.suppliers.length,
    bought.models.length,
    bought.variants.length,
    bought.purchases.length,
    bought.devices.length,
  ]).toEqual([1, 1, 1, 1, 2]);
  expect(purchaseDue(bought, bought.purchases[0].id)).toBe(8000000);
  await page.goto("/suppliers/payments");
  await selectOption(
    page.getByRole("combobox", { name: "Select supplier" }),
    bought.suppliers[0].id,
  );
  await page
    .getByText("Payment amount *", { exact: true })
    .locator("..")
    .getByRole("spinbutton")
    .fill("30000");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  expect(supplierBalance(await data(page), bought.suppliers[0].id)).toBe(
    5000000,
  );
  await page.goto("/sales/new");
  await page
    .getByLabel("Search available phones by model, variant or IMEI")
    .fill(bought.devices[0].imei1);
  await page
    .getByLabel("Search available phones by model, variant or IMEI")
    .press("Enter");
  await page.getByLabel("Selling price 1").fill("110000");
  await page
    .getByRole("combobox", { name: "Search customer name or mobile" })
    .fill("First Customer");
  await page.getByLabel("Customer mobile", { exact: true }).fill("01799221100");
  await page.getByRole("radio", { name: "Credit sale", exact: true }).check();
  await page.getByLabel("Repayment date", { exact: true }).fill("2099-01-01");
  await page.getByLabel("Received amount", { exact: true }).fill("60000");
  await fits(page);
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/BT-01001\/invoice/);
  const sold = await data(page);
  const sale = sold.sales[0];
  expect(sale.total - sale.lines.reduce((sum, l) => sum + l.cost, 0)).toBe(
    1000000,
  );
  expect(saleSettlement(sold, sale).due).toBe(5000000);
  expect(sold.devices.filter((d) => d.status === "In Stock")).toHaveLength(1);
  await page.goto("/sales");
  await page
    .getByRole("button", {
      name: `Collect payment for ${sale.id}`,
      exact: true,
    })
    .click();
  await page.getByLabel("Collection amount", { exact: true }).fill("30000");
  await page
    .getByRole("button", { name: "Save collection", exact: true })
    .click();
  await expect(page).toHaveURL(/\/customers\/payments\/COL-/);
  expect(customerBalance(await data(page), sale.customerId!)).toBe(2000000);
  await page.goto(`/sales/${sale.id}/invoice`);
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect(
    (await readFile((await (await pdf).path())!)).subarray(0, 4).toString(),
  ).toBe("%PDF");
  const saved = await data(page);
  await page.reload();
  await expect(page.locator(".invoice")).toBeVisible();
  expect(await data(page)).toEqual(saved);
  const reopened = await browser.newContext({
    storageState: await page.context().storageState(),
  });
  const reopenedPage = await reopened.newPage();
  await reopenedPage.goto("http://localhost:3000/dashboard");
  await expect(reopenedPage.locator(".page-head")).toBeVisible();
  expect(await data(reopenedPage)).toEqual(saved);
  await reopened.close();
  await page.goto(`/sales/${sale.id}`);
  await page
    .getByRole("button", { name: "Return / exchange", exact: true })
    .click();
  await page
    .getByPlaceholder("Scan the IMEI on the device")
    .fill(bought.devices[0].imei1);
  await page
    .getByLabel("Return reason *", { exact: true })
    .fill("Inspection required");
  await page.getByRole("button", { name: "Authorize return & refund" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const returned = await data(page);
  expect(returned.returns[0]).toMatchObject({
    amount: 11000000,
    dueReduction: 2000000,
    cashRefund: 9000000,
  });
  expect(returned.devices[0].status).toBe("Quarantined");
  expect(customerBalance(returned, sale.customerId!)).toBe(0);
  await page.goto("/reports/gross-profit");
  await expect(page.locator(".page-head")).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Workspace data", exact: true }).click();
  await page
    .getByRole("button", { name: "Reset workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reset all workspace data", exact: true })
    .click();
  await expect(
    page.getByText("Workspace cleared. Settings and accounts retained.", {
      exact: true,
    }),
  ).toBeVisible();
  const reset = await data(page);
  expect(reset.settings).toEqual(returned.settings);
  expect(reset.users).toEqual(returned.users);
  expect(reset.devices).toEqual([]);
  expect(reset.sales).toEqual([]);
  await page.reload();
  await expect(page.locator(".page-head")).toBeVisible();
  expect(await data(page)).toEqual(reset);
});

test("another tab's changes are retained when switching accounts", async ({
  page,
  context,
}) => {
  await enter(page);
  const other = await context.newPage();
  await other.goto("/settings");
  await expect(other.locator(".page-head")).toBeVisible();
  await other
    .getByLabel("Business name *", { exact: true })
    .fill("Brother Telecom Main Shop");
  await other
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    other.getByText("Saved successfully", { exact: true }),
  ).toBeVisible();
  await switchAccount(page, "staff");
  await expect(page).toHaveURL(/\/inventory$/);
  await page.reload();
  await expect(page.locator(".page-head")).toBeVisible();
  expect((await data(page)).settings.name).toBe("Brother Telecom Main Shop");
});

test("denied first-use storage does not report successful login or create records", async ({
  page,
}) => {
  await page.addInitScript((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      original.call(this, name, value);
    };
  }, key);
  await page.goto("/");
  await expect(
    page.getByText(/Workspace data could not be saved/),
  ).toBeVisible();
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await expect(page.getByText(/No changes were committed/)).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), key),
  ).toBeNull();
  await expect(
    page.getByText("Saved successfully", { exact: true }),
  ).toHaveCount(0);
});
