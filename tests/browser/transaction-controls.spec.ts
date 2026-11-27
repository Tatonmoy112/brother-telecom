import { test, expect } from "../fixtures/browser";
import { switchAccount } from "../fixtures/select";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import type { Page } from "@playwright/test";

async function enter(page: Page, route = "/sales/new") {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Continue as Owner", exact: false })
    .first()
    .click();
  await page.goto(route);
}
const raw = (page: Page) =>
  page.evaluate((key) => localStorage.getItem(key), WORKSPACE_STORAGE);
async function phone(page: Page) {
  const stock = page.getByRole("list", {
    name: "Available phones",
    exact: true,
  });
  await stock.getByRole("button").first().click();
  await page.getByLabel("Selling price 1").fill("110000");
}
test("checkout ordering and preview leave workspace untouched until one confirmed sale", async ({
  page,
}) => {
  await enter(page);
  await phone(page);
  await page
    .getByLabel("Customer name", { exact: true })
    .fill("Preview Client");
  const before = await raw(page);
  expect(
    await page.locator(".sale-checkout .section-heading h2").allTextContents(),
  ).toEqual([
    "1. Customer details",
    "2. Phones & invoice",
    "3. Payment details",
    "4. Checkout",
  ]);
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Invoice preview - not yet saved",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  expect(await raw(page)).toBe(before);
  await expect(dialog.locator(".invoice")).toContainText("Preview Client");
  await dialog.getByRole("button", { name: "Back to edit" }).click();
  await expect(page.getByLabel("Customer name *", { exact: true })).toHaveValue(
    "Preview Client",
  );
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm sale", exact: true })
    .evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
  await expect(page).toHaveURL(/\/invoice$/);
  const after = JSON.parse((await raw(page))!).data;
  const previous = JSON.parse(before!).data;
  expect(after.sales.length).toBe(previous.sales.length + 1);
  expect(after.settings.invoiceSequence).toBe(
    previous.settings.invoiceSequence + 1,
  );
  expect(after.customers.length).toBe(previous.customers.length + 1);
});
test("a changed workspace invalidates the preview without discarding entered values", async ({
  page,
}) => {
  await enter(page);
  await phone(page);
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  const before = await raw(page);
  await page.evaluate((key) => {
    const snapshot = JSON.parse(localStorage.getItem(key)!);
    snapshot.data.settings.phone = "01700111222";
    localStorage.setItem(key, JSON.stringify(snapshot));
  }, WORKSPACE_STORAGE);
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(
    page.getByText(
      "Workspace changed. Review a refreshed invoice preview before confirming.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Selling price 1")).toHaveValue("110000");
  expect(JSON.parse((await raw(page))!).data.sales).toEqual(
    JSON.parse(before!).data.sales,
  );
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await expect(page.locator(".invoice")).toContainText("01700111222");
});
test("bank details persist, cash switching preserves drafts, and customer invoices mask accounts", async ({
  page,
}) => {
  await enter(page);
  await phone(page);
  await page.getByRole("radio", { name: "Bank transfer", exact: true }).check();
  await page.getByLabel("Bank name", { exact: true }).fill("Eastern Bank");
  await page.getByLabel("Transaction ID", { exact: true }).fill("BANK-UI-001");
  await page
    .getByLabel("Receiving account number", { exact: true })
    .fill("001234567890");
  await page
    .getByLabel("Account holder", { exact: true })
    .fill("Brother Telecom");
  await page.getByRole("radio", { name: "Cash", exact: true }).check();
  await expect(page.getByLabel("Bank name", { exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: "Bank transfer", exact: true }).check();
  await expect(
    page.getByLabel("Receiving account number", { exact: true }),
  ).toHaveValue("001234567890");
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .click();
  await expect(page.locator(".invoice")).toContainText("Eastern Bank");
  await expect(page.locator(".invoice")).not.toContainText("001234567890");
  await page.getByRole("button", { name: "Confirm sale", exact: true }).click();
  await expect(page).toHaveURL(/\/invoice$/);
  const sale = JSON.parse((await raw(page))!).data.sales.at(-1);
  expect(sale.paymentDetails.accountNumber).toBe("001234567890");
  expect(sale.reference).toBe("BANK-UI-001");
  await page.reload();
  await expect(page.locator(".invoice")).toContainText("Eastern Bank");
});
test("purchase labels omit stars and payment tracking and calendars fit nine viewport widths", async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page, "/inventory/purchases/new");
  await expect(
    page.locator(".field-label").filter({ hasText: "*" }),
  ).toHaveCount(0);
  await page.getByRole("radio", { name: "Mobile wallet", exact: true }).check();
  await page
    .getByRole("combobox", { name: "MFS / provider name", exact: true })
    .fill("Custom MFS");
  await page.getByLabel("Transaction ID", { exact: true }).fill("MFS-001");
  const date = page.getByRole("combobox", {
    name: "Purchase date",
    exact: true,
  });
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width < 500 ? 480 : 900 });
    await date.scrollIntoViewIfNeeded();
    await date.press("ArrowDown");
    const calendar = page.getByRole("dialog", {
      name: "Choose date",
      exact: true,
    });
    await expect(calendar).toBeVisible();
    if ([390, 1280].includes(width))
      await page.screenshot({ path: `artifacts/calendar-open-${width}.png` });
    const box = (await calendar.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(11);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 11);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    await page.keyboard.press("Escape");
    await expect(calendar).toHaveCount(0);
    await expect(date).toBeFocused();
    if ([390, 1280].includes(width))
      await page.screenshot({
        path: `artifacts/calendar-purchase-${width}.png`,
      });
  }
  await expect(
    page.getByRole("combobox", { name: "MFS / provider name", exact: true }),
  ).toHaveValue("Custom MFS");
  await date.fill("30/02/2026");
  await date.blur();
  await expect(date).toHaveAttribute("aria-invalid", "true");
  await date.fill("27/11/2026");
  await date.blur();
  await expect(date).toHaveValue("27/11/2026");
  await date.press("ArrowDown");
  const selectedDay = page.locator('.calendar-day[data-date="2026-11-27"]');
  await expect(selectedDay).toBeFocused();
  await selectedDay.press("ArrowLeft");
  const previousDay = page.locator('.calendar-day[data-date="2026-11-26"]');
  await expect(previousDay).toBeFocused();
  await previousDay.press("Enter");
  await expect(date).toHaveValue("26/11/2026");
});
test("calendar Escape stays inside parent dialogs and tooltips support focus and dismissal", async ({
  page,
}) => {
  await enter(page, "/suppliers");
  await page.getByRole("button", { name: "New supplier", exact: true }).click();
  const dialog = page.getByRole("dialog").first();
  const date = dialog.getByLabel("Opening balance date *", { exact: true });
  await date.press("ArrowDown");
  await expect(
    page.getByRole("dialog", { name: "Choose date", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(date).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const exportButton = page.getByRole("button", {
    name: "Export",
    exact: true,
  });
  await exportButton.focus();
  await expect(page.getByRole("tooltip")).toHaveText("Export records");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page
    .getByRole("button", { name: /Collapse navigation|Toggle navigation/ })
    .click();
  await page.getByRole("link", { name: "Products", exact: true }).focus();
  await expect(page.getByRole("tooltip")).toHaveText("Products");
  await page.keyboard.press("Escape");
  await switchAccount(page, "staff");
  await page.goto("/sales/new");
  await expect(
    page.getByRole("radio", { name: "Credit sale", exact: true }),
  ).toHaveCount(0);
});

test("calendar month and year accept typing, page navigation clamps days, and optional filters clear", async ({
  page,
}) => {
  await enter(page, "/inventory/purchases/new");
  const before = await raw(page);
  const date = page.getByRole("combobox", {
    name: "Purchase date",
    exact: true,
  });
  await date.fill("31/01/2026");
  await date.press("ArrowDown");
  const januaryDay = page.locator('.calendar-day[data-date="2026-01-31"]');
  await expect(januaryDay).toBeFocused();
  await januaryDay.press("PageDown");
  const februaryDay = page.locator('.calendar-day[data-date="2026-02-28"]');
  await expect(februaryDay).toBeFocused();
  await februaryDay.press("Enter");
  await expect(date).toHaveValue("28/02/2026");
  await date.press("ArrowDown");
  const calendar = page.getByRole("dialog", {
    name: "Choose date",
    exact: true,
  });
  const year = calendar.getByRole("spinbutton", {
    name: "Calendar year",
    exact: true,
  });
  await year.press("ControlOrMeta+A");
  await year.pressSequentially("2025");
  await expect(calendar.locator(".calendar-heading > span")).toHaveText(
    "February 2025",
  );
  const month = calendar.getByRole("spinbutton", {
    name: "Calendar month",
    exact: true,
  });
  await month.press("ControlOrMeta+A");
  await month.pressSequentially("12");
  await expect(calendar.locator(".calendar-heading > span")).toHaveText(
    "December 2025",
  );
  await month.press("Enter");
  await expect(page).toHaveURL(/\/inventory\/purchases\/new$/);
  await expect(
    calendar.getByRole("button", { name: "Clear", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.goto("/sales");
  const from = page.getByRole("combobox", {
    name: "Sales from date",
    exact: true,
  });
  await from.fill("27/11/2026");
  await from.press("ArrowDown");
  await page
    .getByRole("dialog", { name: "Choose date", exact: true })
    .getByRole("button", { name: "Clear", exact: true })
    .click();
  await expect(from).toHaveValue("");
  expect(await raw(page)).toBe(before);
});
