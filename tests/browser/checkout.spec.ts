import { switchAccount } from "../fixtures/select";
import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { customerBalance, saleSettlement } from "../../src/domain/customers";
import type { DemoState } from "../../src/domain/types";

const searchLabel = "Search available phones by model, variant or IMEI";
async function enter(page: Page, role = "Owner") {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.goto("/");
  await page
    .getByRole("button", { name: `Continue as ${role}` })
    .first()
    .click();
  await page.goto("/sales/new");
  await expect(
    page.getByRole("heading", { name: "2. Phones & invoice" }),
  ).toBeVisible();
}
async function saved(page: Page): Promise<DemoState> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    WORKSPACE_STORAGE,
  );
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() => ({
      document: document.documentElement.scrollWidth > innerWidth + 1,
      elements: [
        ...document.querySelectorAll<HTMLElement>(
          ".content,.content-inner,.card,.checkout-main,.sale-stock-row,.sale-invoice-row,.form-grid,.modal",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    })),
  ).toEqual({ document: false, elements: [] });
}

test("visible stock pagination, combined search and exact scanner entry select only recorded phones", async ({
  page,
}) => {
  await enter(page);
  const before = await saved(page);
  const search = page.getByRole("textbox", { name: searchLabel });
  const stock = page.getByRole("list", {
    name: "Available phones",
    exact: true,
  });
  expect(await stock.getByRole("listitem").count()).toBe(5);
  const firstIds = await stock
    .locator("li")
    .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-device-id")));
  await page.getByRole("button", { name: "Next available phones" }).click();
  expect(
    await stock
      .locator("li")
      .evaluateAll((rows) => rows.map((r) => r.getAttribute("data-device-id"))),
  ).not.toEqual(firstIds);
  await search.fill("  APPLE   Silver  256  ");
  await expect(stock.getByRole("listitem")).toHaveCount(5);
  await search.press("Enter");
  await expect(page.getByText("0 individual devices selected")).toBeVisible();
  const dual = before.devices.find((d) => d.status === "In Stock" && d.imei2)!;
  await search.fill(dual.imei2);
  await search.press("Enter");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await expect(page.getByText("1 individual device selected")).toBeVisible();
  await search.fill(dual.imei1);
  await search.press("Enter");
  await expect(
    page.getByText("This device is already on the invoice.", { exact: true }),
  ).toBeVisible();
  const unavailable = before.devices.find((d) => d.status !== "In Stock")!;
  await search.fill(unavailable.imei1);
  await search.press("Enter");
  await expect(
    page.getByText("This device is not available for sale.", { exact: true }),
  ).toBeVisible();
  await search.fill("No such phone");
  await expect(
    page.getByRole("heading", { name: "No phones match your search" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  await search.fill(dual.imei1);
  await expect(stock.getByRole("listitem")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Remove invoice item 1", exact: true })
    .click();
  await expect(stock.getByRole("listitem")).toHaveCount(1);
  expect(await saved(page)).toEqual(before);
});

test("all contact fields stay visible and typed details are drafts until the sale succeeds", async ({
  page,
}) => {
  await enter(page);
  const before = await saved(page);
  for (const label of [
    "Customer name",
    "Customer mobile",
    "Customer email",
    "Customer address",
    "Customer notes",
  ])
    await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  await page
    .getByLabel("Customer email", { exact: true })
    .fill("counter@example.com");
  await page
    .getByLabel("Customer address", { exact: true })
    .fill("Counter 7, Dhaka");
  await expect(
    page.getByLabel("Customer name *", { exact: true }),
  ).toHaveAttribute("required", "");
  await page
    .getByLabel("Customer name *", { exact: true })
    .fill("Counter Customer");
  await page.getByLabel("Customer mobile", { exact: true }).fill("01799332211");
  await page
    .getByLabel("Customer notes", { exact: true })
    .fill("Call after 4pm");
  await page
    .getByRole("textbox", { name: searchLabel })
    .fill(before.devices.find((d) => d.status === "In Stock")!.imei1);
  await page.getByRole("textbox", { name: searchLabel }).press("Enter");
  await page.getByLabel("Selling price 1").fill("110000");
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("Full");
    };
  });
  await page.getByRole("button", { name: "Preview invoice" }).click();
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page.getByText(/No changes were committed/)).toBeVisible();
  expect(await saved(page)).toEqual(before);
  await expect(page.getByLabel("Customer notes", { exact: true })).toHaveValue(
    "Call after 4pm",
  );
  await expect(page.getByLabel("Customer email", { exact: true })).toHaveValue(
    "counter@example.com",
  );
});

test("existing contacts fill read-only fields and explicit profile editing preserves invoice history", async ({
  page,
}) => {
  await enter(page);
  const before = await saved(page);
  const customer = before.customers!.find((c) => c.active && c.phone)!;
  await page
    .getByLabel("Customer mobile", { exact: true })
    .fill(`+880${customer.phone.slice(1)}`);
  await expect(
    page.getByText(
      `This mobile belongs to ${customer.name}. Select the existing customer above.`,
      { exact: true },
    ),
  ).toBeVisible();
  const lookup = page.getByRole("combobox", {
    name: "Search customer name or mobile",
  });
  await lookup.fill(customer.phone);
  await lookup.press("ArrowDown");
  await lookup.press("Enter");
  await expect(page.getByLabel("Customer name", { exact: true })).toHaveValue(
    customer.name,
  );
  for (const label of [
    "Customer name",
    "Customer mobile",
    "Customer email",
    "Customer address",
    "Customer notes",
  ])
    await expect(page.getByLabel(label, { exact: true })).toHaveAttribute(
      "readonly",
      "",
    );
  await page
    .getByRole("button", { name: "Edit customer", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Address", { exact: true })
    .fill("Updated customer address");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(
    page.getByLabel("Customer address", { exact: true }),
  ).toHaveValue("Updated customer address");
  expect((await saved(page)).sales).toEqual(before.sales);
  await page
    .getByRole("button", { name: "Use walk-in customer", exact: true })
    .click();
  await expect(
    page.getByLabel("Customer name", { exact: true }),
  ).toBeEditable();
  await expect(page.getByLabel("Customer mobile", { exact: true })).toHaveValue(
    "",
  );
});

for (const mode of [
  { method: "Bank transfer", received: "0", tendered: "70000" },
  { method: "Cash", received: "60000", tendered: "70000" },
]) {
  test(`visible payment fields post ${mode.method} credit correctly and ignore inactive cash values`, async ({
    page,
  }) => {
    await enter(page);
    const before = await saved(page);
    await expect(
      page.getByLabel("Repayment date", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByLabel("Repayment date", { exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByLabel("Cash tendered", { exact: true }),
    ).toBeEnabled();
    const phone = before.devices.find(
      (d) => d.variantId === "variant-1" && d.status === "In Stock",
    )!;
    await page.getByRole("textbox", { name: searchLabel }).fill(phone.imei1);
    await page.getByRole("textbox", { name: searchLabel }).press("Enter");
    await page.getByLabel("Selling price 1").fill("110000");
    await page
      .getByLabel("Customer name", { exact: true })
      .fill("Visible Payment Customer");
    await page
      .getByLabel("Customer mobile", { exact: true })
      .fill("01799443322");
    await page.getByRole("radio", { name: "Credit sale", exact: true }).check();
    await page.getByLabel("Repayment date", { exact: true }).fill("2099-01-01");
    await page
      .getByLabel("Received amount", { exact: true })
      .fill(mode.received);
    await page.getByLabel("Cash tendered", { exact: true }).fill(mode.tendered);
    await page.getByRole("radio", { name: mode.method, exact: true }).check();
    if (mode.method !== "Cash")
      await expect(
        page.getByLabel("Cash tendered", { exact: true }),
      ).toBeDisabled();
    if (mode.method === "Cash")
      await expect(
        page.locator(".summary-card").getByText("৳ 10,000", { exact: true }),
      ).toBeVisible();
    await page.getByRole("button", { name: "Preview invoice" }).click();
    await page
      .getByRole("button", { name: "Confirm sale", exact: true })
      .click();
    await expect(page).toHaveURL(/\/invoice$/);
    const after = await saved(page);
    const sale = after.sales.at(-1)!;
    expect(sale.method).toBe(mode.method);
    expect(sale.received).toBe(Number(mode.received) * 100);
    expect(sale.tendered).toBe(mode.method === "Cash" ? 7000000 : 0);
    expect(customerBalance(after, sale.customerId!)).toBe(
      11000000 - sale.received,
    );
    expect(saleSettlement(after, sale).due).toBe(11000000 - sale.received);
    expect(after.payments.length - before.payments.length).toBe(
      mode.received === "0" ? 0 : 1,
    );
    expect(sale.total - sale.lines[0].cost).toBe(1000000);
  });
}

test("populated checkout keeps all controls reachable at every viewport and hides credit from Staff", async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page);
  await page
    .getByRole("list", { name: "Available phones", exact: true })
    .getByRole("button")
    .first()
    .click();
  await page.getByLabel("Selling price 1").fill("1234567.89");
  await page
    .getByLabel("Customer name", { exact: true })
    .fill("A customer with a longer name");
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width < 500 ? 480 : 900 });
    await fits(page);
    await expect(page.getByLabel("Selling price 1")).toHaveValue("1234567.89");
    await expect(
      page.getByLabel("Customer name *", { exact: true }),
    ).toHaveValue("A customer with a longer name");
    for (const label of [
      "Customer notes",
      "Received amount",
      "Cash tendered",
      "Repayment date",
      "Payment reference",
    ]) {
      const field = page.getByLabel(label, { exact: true });
      await field.scrollIntoViewIfNeeded();
      await expect(field).toBeVisible();
    }
    await page
      .getByRole("button", { name: "Preview invoice" })
      .scrollIntoViewIfNeeded();
    await expect(
      page.getByRole("button", { name: "Preview invoice" }),
    ).toBeInViewport();
    if ([390, 1280].includes(width)) {
      await page.screenshot({
        path: `artifacts/checkout-populated-${width}.png`,
      });
      await page.setViewportSize({ width, height: 1000 });
      for (const section of [
        "2. Phones & invoice",
        "1. Customer details",
        "3. Payment details",
      ]) {
        await page
          .getByRole("heading", { name: section, exact: true })
          .evaluate((el) =>
            el.closest(".card")?.scrollIntoView({ block: "start" }),
          );
        await page.screenshot({
          path: `artifacts/checkout-section-${section[0]}-${width}.png`,
        });
      }
    }
  }
  await switchAccount(page, "staff");
  await page.goto("/sales/new");
  await expect(
    page.getByRole("radio", { name: "Credit sale", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Repayment date", { exact: true }),
  ).toBeDisabled();
  await expect(page.locator(".sale-stock-list")).not.toContainText(
    /supplier|acquisition|cost/i,
  );
});
