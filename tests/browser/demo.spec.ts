import { selectOption } from "../fixtures/select";
import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.print = () => {};
  });
});
async function enter(page: Page, role = "Owner") {
  await page.goto("/");
  await page
    .getByRole("button", { name: `Continue as ${role}` })
    .first()
    .click();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
}
test("owner navigation, IMEI drill-down, filters and persistence", async ({
  page,
}) => {
  await enter(page);
  await expect(
    page.getByRole("heading", { name: "A clear view of your business" }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/dashboard-desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Inventory" })
    .click();
  await page.getByRole("button", { name: "Manage tabs", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "Stock overview", exact: true })
    .check();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Stock overview", exact: true }).click();
  await page.getByRole("link", { name: "iPhone 17 Pro", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "iPhone 17 Pro stock" }),
  ).toBeVisible();
  await expect(
    page.getByText("10 devices", { exact: true }).first(),
  ).toBeVisible();
  const imei = await page.locator("tbody .mono.link").first().textContent();
  await page.getByLabel("Search any IMEI").fill(imei!);
  await page.getByLabel("Search any IMEI").press("Enter");
  await expect(
    page.getByRole("heading", { name: "Device details" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Device timeline" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Device details" }),
  ).toBeVisible();
});
test("full purchase, supplier payment, sale, PDF and invoice privacy", async ({
  page,
}) => {
  await enter(page);
  await page.goto("/inventory/purchases/new");
  await expect(page.getByText("Purchase rate", { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      "Purchase price per phone before discounts and additional costs.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Search active suppliers" })
    .fill("Dhaka");
  await page
    .getByRole("option", { name: "Dhaka Mobile House", exact: true })
    .click();
  await page
    .getByRole("combobox", { name: "Search model, storage, color or region" })
    .fill("iPhone 17 Pro");
  await page.getByRole("option").filter({ hasText: "256 GB" }).first().click();
  await page.getByLabel("Quantity for item 1").fill("2");
  await page.getByLabel("Purchase rate for item 1").fill("100000");
  await page.getByRole("button", { name: "Fill IMEI fields" }).click();
  await page.getByLabel("Paid at purchase", { exact: true }).fill("120000");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
  await expect(
    page.getByText("৳ 80,000", { exact: true }).first(),
  ).toBeVisible();
  const purchaseId = page.url().split("/").at(-1)!;
  const imei = await page.locator("tbody .mono.link").first().textContent();
  await page.goto("/suppliers/payments");
  await selectOption(
    page.getByRole("combobox", { name: "Select supplier" }),
    "supplier-1",
  );
  await page
    .getByText("Payment amount *", { exact: true })
    .locator("..")
    .getByRole("spinbutton")
    .fill("30000");
  await selectOption(
    page.getByRole("combobox", { name: "Oldest unpaid first (default)" }),
    purchaseId,
  );
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.goto(`/inventory/purchases/${purchaseId}`);
  await expect(
    page.getByText("৳ 50,000", { exact: true }).first(),
  ).toBeVisible();
  await page.goto("/sales/new");
  await page
    .getByLabel("Search available phones by model, variant or IMEI")
    .fill(imei!);
  await page
    .getByLabel("Search available phones by model, variant or IMEI")
    .press("Enter");
  await page.getByLabel("Selling price 1").fill("110000");
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/BT-\d+\/invoice/);
  const invoice = page.locator(".invoice");
  await expect(invoice).toContainText(imei!);
  await expect(invoice).not.toContainText("Dhaka Mobile House");
  await expect(invoice).not.toContainText("Acquisition cost");
  await expect(invoice).not.toContainText("Gross profit");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/BT-\d+\.pdf/);
  await page.reload();
  await expect(page.locator(".invoice")).toContainText(imei!);
});
test("staff restrictions cover direct routes and cost-free exports", async ({
  page,
}) => {
  await enter(page, "Sales Staff");
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Reports" }),
  ).toHaveCount(0);
  await expect(page.getByText("Stock cost value", { exact: true })).toHaveCount(
    0,
  );
  await page.goto("/reports/gross-profit");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await page.goto("/inventory/purchases");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await page.goto("/inventory");
  await page.getByRole("tab", { name: "All devices", exact: true }).click();
  await expect(
    page.getByRole("columnheader", { name: "Acquisition cost" }),
  ).toHaveCount(0);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("inventory.csv");
  const text = await readFile((await file.path())!, "utf8");
  expect(text).not.toContain("Cost BDT");
  expect(text).not.toContain("Supplier");
});

test("owner return, inspection and linked replacement sale", async ({
  page,
}) => {
  await enter(page);
  await page.goto("/sales/BT-01001");
  const imei = (await page
    .locator(".invoice .mono")
    .first()
    .textContent())!.replace("IMEI: ", "");
  await page.getByRole("button", { name: "Return / exchange" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Scan the IMEI on the device").fill(imei);
  await dialog
    .getByText("Return reason *", { exact: true })
    .locator("..")
    .getByRole("textbox")
    .fill("Client demonstration return");
  await dialog.getByRole("checkbox").check();
  await dialog.getByLabel("Bank name", { exact: true }).fill("Eastern Bank");
  await dialog
    .getByLabel("Transaction ID", { exact: true })
    .fill("BANK-EXCHANGE-REFUND");
  await dialog
    .getByRole("button", { name: "Authorize return & refund" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Complete an exchange" }),
  ).toBeVisible();
  await expect(
    page.getByText("Original return:", { exact: false }),
  ).toBeVisible();
  await page
    .getByRole("textbox", {
      name: "Search available phones by model, variant or IMEI",
    })
    .fill("Pixel");
  await page
    .getByRole("list", { name: "Available phones", exact: true })
    .getByRole("button")
    .first()
    .click();
  await page.getByRole("button", { name: "Preview invoice" }).click();
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page).toHaveURL(/\/sales\/BT-\d+\/invoice/);
  await page.goto("/sales/BT-01001");
  await expect(
    page.getByText("Returned", { exact: true }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Linked returns & exchanges" }),
  ).toBeVisible();
  await page.getByLabel("Search any IMEI").fill(imei);
  await page.getByLabel("Search any IMEI").press("Enter");
  await expect(page.getByText("Quarantined", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Stock action", exact: true }).click();
  await selectOption(
    page.getByRole("combobox", { name: "Select adjustment type" }),
    "Release after inspection",
  );
  await page
    .getByText("Inspection result / reason *", { exact: true })
    .locator("..")
    .getByRole("textbox")
    .fill("Inspection passed");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByText("In Stock", { exact: true })).toBeVisible();
});

test("prefilled editing persists and reset retains settings while clearing records", async ({
  page,
}) => {
  await enter(page);
  await page.goto("/suppliers/supplier-1");
  await page.getByRole("button", { name: "Edit supplier" }).click();
  const input = page
    .getByText("Supplier / business name *", { exact: true })
    .locator("..")
    .getByRole("textbox");
  await expect(input).toHaveValue("Dhaka Mobile House");
  await input.fill("Presentation Supplier");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Presentation Supplier" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Presentation Supplier" }),
  ).toBeVisible();
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Inventory & attributes" }).click();
  await page
    .getByText("Aging band boundaries (days)", { exact: true })
    .locator("..")
    .getByRole("textbox")
    .fill("15, 45, 75");
  await page
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    page.getByText("Saved successfully", { exact: true }),
  ).toBeVisible();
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
  await page.goto("/suppliers");
  await expect(
    page.getByRole("link", { name: "Presentation Supplier", exact: true }),
  ).toHaveCount(0);
  const cleared = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem("brother-telecom-workspace-v1")!).data,
  );
  expect(cleared.suppliers).toEqual([]);
  expect(cleared.devices).toEqual([]);
  expect(cleared.settings.aging).toEqual([15, 45, 75]);
  await page.reload();
  await expect(page.locator(".screen-table-row")).toHaveCount(0);
});

test("Excel exports and print view include all filtered report records", async ({
  page,
}) => {
  await enter(page);
  await page.goto("/reports/stock-summary");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("stock-summary.xlsx");
  const allRows = await page.locator(".print-table-row").count();
  expect(allRows).toBeGreaterThan(10);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-table-row").first()).toBeVisible();
  await expect(page.locator(".screen-table-row").first()).toBeHidden();
});
test("mobile navigation and all eight reports render", async ({ page }) => {
  await enter(page);
  for (const id of [
    "stock-summary",
    "stock-aging",
    "purchases",
    "supplier-dues",
    "sales",
    "gross-profit",
    "payments",
    "customer-dues",
  ]) {
    await page.goto(`/reports/${id}`);
    if (id === "customer-dues")
      await expect(
        page.getByRole("heading", {
          name: "Customer Dues / Aging",
          exact: true,
        }),
      ).toBeVisible();
    else await expect(page.locator("tbody tr").first()).toBeVisible();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/inventory");
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect(
    page.getByRole("navigation", { name: "Main navigation" }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Sales", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Sales history" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({ path: "artifacts/sales-mobile.png", fullPage: true });
});
