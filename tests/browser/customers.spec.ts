import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

async function enter(page: Page, role = "Owner") {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: `Continue as ${role}` })
    .first()
    .click();
  await expect(page.locator(".page-head")).toBeVisible();
}
async function stock(page: Page) {
  return page.evaluate(() => {
    const { data } = JSON.parse(
      localStorage.getItem("brother-telecom-workspace-v1")!,
    );
    return data.devices.filter(
      (d: { variantId: string; status: string }) =>
        d.variantId === "variant-1" && d.status === "In Stock",
    ) as { id: string; imei1: string }[];
  });
}
async function prepareCredit(
  page: Page,
  name = "Nayeem Credit Client",
  received = "60000",
  count = 1,
) {
  const phones = await stock(page);
  await page.goto("/sales/new");
  for (const phone of phones.slice(0, count)) {
    await page
      .getByLabel("Search available phones by model, variant or IMEI")
      .fill(phone.imei1);
    await page
      .getByLabel("Search available phones by model, variant or IMEI")
      .press("Enter");
  }
  const search = page.getByRole("combobox", {
    name: "Search customer name or mobile",
  });
  await search.pressSequentially(name);
  await expect(search).toBeFocused();
  await expect(search).toHaveValue(name);
  await expect(
    page.getByRole("status").filter({ hasText: "New customer" }),
  ).toBeVisible();
  await expect(page.getByLabel("Customer name *", { exact: true })).toHaveValue(
    name,
  );
  await page
    .getByLabel("Customer mobile", { exact: true })
    .fill("+880 1711-223344");
  await page.getByRole("radio", { name: "Credit sale", exact: true }).check();
  await page.getByLabel("Repayment date", { exact: true }).fill("2027-01-15");
  await page.getByLabel("Received amount", { exact: true }).fill(received);
  return phones;
}
async function snapshot(page: Page) {
  return page.evaluate(() =>
    JSON.parse(localStorage.getItem("brother-telecom-workspace-v1")!),
  );
}

test("atomic contact, credit sale, later collection, reports and frozen invoice documents", async ({
  page,
}) => {
  await enter(page);
  const original = await snapshot(page);
  await prepareCredit(page);
  await page.getByRole("button", { name: "Preview invoice", exact: true }).click();
  await page.getByRole("button", {name:"Confirm sale", exact:true}).click();
  await expect(page).toHaveURL(/\/sales\/BT-\d+\/invoice/);
  const invoiceId = page.url().split("/").at(-2)!;
  const posted = await snapshot(page);
  const sale = posted.data.sales.find(
    (sale: { id: string }) => sale.id === invoiceId,
  );
  expect(posted.data.customers.length).toBe(original.data.customers.length + 1);
  expect(sale.phone).toBe("01711223344");
  await expect(page.locator(".invoice")).toContainText("50,000");
  await page.goto(`/customers/${sale.customerId}`);
  await expect(
    page.locator(".stat").getByText("Current outstanding", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Collect payment", exact: true })
    .click();
  await page.getByLabel("Collection amount", { exact: true }).fill("30000");
  await page
    .getByRole("button", { name: "Save collection", exact: true })
    .click();
  await expect(page).toHaveURL(/\/customers\/payments\/COL-/);
  const receipt = page.url();
  await page.screenshot({
    path: "artifacts/customer-collection-receipt.png",
    fullPage: true,
  });
  await expect(page.locator(".invoice")).toContainText("20,000");
  const settled = await snapshot(page);
  await page
    .getByRole("button", { name: "Print receipt", exact: true })
    .click();
  await page.reload();
  expect((await snapshot(page)).data).toEqual(settled.data);
  await page.goto(`/sales/${invoiceId}/invoice`);
  await expect(page.locator(".invoice")).toContainText("Later collections");
  await expect(page.locator(".invoice")).toContainText("20,000");
  await expect(page.locator(".invoice")).not.toContainText(
    /supplier|acquisition|profit|Internal contact note/i,
  );
  const pdf = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF" }).click();
  const document = await pdf;
  expect(document.suggestedFilename()).toBe(`${invoiceId}.pdf`);
  const pdfText = await readFile((await document.path())!);
  expect(pdfText.subarray(0, 4).toString()).toBe("%PDF");
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".invoice-table table")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.goto("/reports/customer-dues");
  await expect(
    page.locator(".screen-table-row").filter({ hasText: invoiceId }),
  ).toContainText("20,000");
  const csv = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const exportText = await readFile((await (await csv).path())!, "utf8");
  expect(exportText).toContain(invoiceId);
  expect(exportText).toContain("20000");
  const excel = page.waitForEvent("download");
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  expect((await excel).suggestedFilename()).toBe("customer-dues.xlsx");
  await page.goto(`/customers/${sale.customerId}`);
  await page
    .getByRole("button", { name: "Edit customer", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Customer name *", { exact: true })
    .fill("Updated contact name");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Print statement", exact: true })
    .click();
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".customer-statement")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.goto(receipt);
  await expect(page.locator(".invoice")).toContainText("Nayeem Credit Client");
  await page.goto(`/sales/${invoiceId}/invoice`);
  await expect(page.locator(".invoice")).toContainText("Nayeem Credit Client");
});

test("two-device credit return credits invoice due before cash refund", async ({
  page,
}) => {
  await enter(page);
  const phones = await prepareCredit(
    page,
    "Rashed Return Customer",
    "120000",
    2,
  );
  await page.getByRole("button", { name: "Preview invoice", exact: true }).click();
  await page.getByRole("button", {name:"Confirm sale", exact:true}).click();
  await expect(page).toHaveURL(/\/invoice$/);
  const id = page.url().split("/").at(-2)!;
  await page.goto(`/sales/${id}`);
  await page
    .getByRole("button", { name: "Return / exchange", exact: true })
    .click();
  await page
    .getByPlaceholder("Scan the IMEI on the device")
    .fill(phones[0].imei1);
  await page
    .getByLabel("Return reason *", { exact: true })
    .fill("Charging issue confirmed at counter");
  await expect(page.getByRole("dialog")).toContainText("100,000");
  await expect(page.getByRole("dialog")).toContainText("10,000");
  await page
    .getByRole("button", { name: "Authorize return & refund", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const { data } = await snapshot(page);
  expect(data.returns.at(-1)).toMatchObject({
    dueReduction: 10000000,
    cashRefund: 1000000,
  });
  await expect(page.locator(".invoice")).toContainText("Current outstanding");
});

test("failed sale and blocked storage preserve draft without creating inline customers", async ({
  page,
}) => {
  await enter(page);
  const before = await snapshot(page);
  await prepareCredit(page);
  await page.getByLabel("Repayment date", { exact: true }).fill("2025-01-01");
  // Bypass native date validation to exercise the transaction boundary as well.
  await page
    .locator("form")
    .evaluate((form) => ((form as HTMLFormElement).noValidate = true));
  await page.getByRole("button", { name: "Preview invoice", exact: true }).click();
  await expect(
    page.getByText(
      "Repayment date must be valid and cannot precede the sale date.",
      { exact: true },
    ),
  ).toBeVisible();
  expect((await snapshot(page)).data).toEqual(before.data);
  await page.getByLabel("Repayment date", { exact: true }).fill("2027-01-15");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw Error("Quota");
    };
  });
  await page.getByRole("button", { name: "Preview invoice", exact: true }).click();
  await page.getByRole("button", {name:"Confirm sale", exact:true}).click();
  await expect(page.getByText(/No changes were committed/)).toBeVisible();
  expect((await snapshot(page)).data).toEqual(before.data);
  await expect(page.getByLabel("Customer name *", { exact: true })).toHaveValue(
    "Nayeem Credit Client",
  );
  await expect(page.getByLabel("Received amount", { exact: true })).toHaveValue(
    "60000",
  );
});

test("staff customer access excludes financial history, other sellers and credit controls", async ({
  page,
}) => {
  await enter(page, "Sales Staff");
  const { data } = await snapshot(page);
  const ownerSale = data.sales.find(
    (sale: { actor: string; customerId?: string }) =>
      sale.actor === "owner" && sale.customerId,
  );
  await page.goto("/customers");
  await expect(
    page.getByRole("columnheader", { name: "Outstanding", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Export", exact: true }),
  ).toHaveCount(0);
  await page.goto(`/customers/${ownerSale.customerId}`);
  await expect(
    page.getByRole("tab", { name: "Ledger", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("tab", { name: "Payments", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "Sales", exact: true }).click();
  await expect(
    page.getByRole("link", { name: ownerSale.id, exact: true }),
  ).toHaveCount(0);
  await page.goto(`/sales/${ownerSale.id}/invoice`);
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await page.goto("/customers/payments/COL-private");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await page.goto("/reports/customer-dues");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await page.goto("/sales/new");
  await expect(
    page.getByRole("radio", { name: "Credit sale", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("combobox", { name: "Search customer name or mobile" })
    .fill("+8801711123456");
  await expect(page.getByLabel("Customer mobile", { exact: true })).toHaveValue(
    "+8801711123456",
  );
});

test("existing mobile lookup, duplicate warnings and standalone checkout dialogs preserve identity", async ({
  page,
}) => {
  await enter(page);
  const before = await snapshot(page);
  const customer = before.data.customers.find(
    (c: { phone: string; active: boolean }) => c.active && c.phone,
  );
  const phones = await stock(page);
  await page.goto("/sales/new");
  const lookup = page.getByRole("combobox", {
    name: "Search customer name or mobile",
  });
  await lookup.fill(`+880${customer.phone.slice(1)}`);
  await page
    .getByRole("option", {
      name: `${customer.name} · ${customer.phone}`,
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("button", { name: "Edit customer", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Customer name", { exact: true })).toHaveValue(
    customer.name,
  );
  await expect(
    page.getByLabel("Customer name", { exact: true }),
  ).toHaveAttribute("readonly", "");
  await page
    .getByLabel("Search available phones by model, variant or IMEI")
    .fill(phones[0].imei1);
  await page
    .getByLabel("Search available phones by model, variant or IMEI")
    .press("Enter");
  await page.getByRole("button", { name: "New customer", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Customer name *", { exact: true })
    .fill("Different name, same mobile");
  await dialog
    .getByLabel("Customer mobile", { exact: true })
    .fill(customer.phone);
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(
    page.getByText(
      "A customer with this mobile already exists. Select their profile instead.",
      { exact: true },
    ),
  ).toBeVisible();
  expect((await snapshot(page)).data).toEqual(before.data);
  await dialog
    .getByLabel("Customer mobile", { exact: true })
    .fill("01999111222");
  await dialog
    .getByLabel("Customer name *", { exact: true })
    .fill("Standalone checkout contact");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const saved = await snapshot(page);
  expect(saved.data.customers.length).toBe(before.data.customers.length + 1);
  expect(saved.data.sales.length).toBe(before.data.sales.length);
  await expect(lookup).toHaveValue(/Standalone checkout contact/);
  await page
    .getByRole("button", { name: "Edit customer", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Address", { exact: true }).fill("Banani, Dhaka");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  expect((await snapshot(page)).data.sales.length).toBe(
    before.data.sales.length,
  );
  await page.getByRole("button", { name: "Preview invoice", exact: true }).click();
  await page.getByRole("button", {name:"Confirm sale", exact:true}).click();
  await expect(page).toHaveURL(/\/invoice$/);
  const posted = await snapshot(page);
  expect(posted.data.customers.length).toBe(saved.data.customers.length);
  expect(posted.data.sales.at(-1).customerAddress).toBe("Banani, Dhaka");
});

test("customer checkout, dialogs, profiles and dues fit all established widths", async ({
  page,
}) => {
  test.setTimeout(180000);
  await enter(page);
  const { data } = await snapshot(page);
  const id = data.customers[0].id;
  await prepareCredit(page);
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
    await expect(
      page.getByLabel("Customer name *", { exact: true }),
    ).toHaveValue("Nayeem Credit Client");
    const overflow = await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          ".content,.content-inner,.card,.card-body,.form-grid,.page-head,.head-actions,.transaction-layout,.summary-line",
        ),
      ]
        .filter(
          (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => el.className),
    );
    expect(overflow).toEqual([]);
  }
  await page.screenshot({
    path: "artifacts/customer-credit-desktop.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "artifacts/customer-credit-mobile.png",
    fullPage: true,
  });
  for (const route of [
    "customers",
    `customers/${id}`,
    "reports/customer-dues",
  ]) {
    await page.goto(`/${route}`);
    for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 600 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
      expect(
        await page
          .locator(".content-inner")
          .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
      ).toBe(true);
    }
  }
  await page.goto("/customers");
  await page.setViewportSize({ width: 320, height: 480 });
  await page.getByRole("button", { name: "New customer", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Customer name *", { exact: true })
    .fill("Dialog contact");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("textbox", {
      name: "Search customers by name, mobile or address",
    })
    .fill("Dialog contact");
  await expect(
    page.getByRole("link", { name: "Dialog contact", exact: true }),
  ).toBeVisible();
});
