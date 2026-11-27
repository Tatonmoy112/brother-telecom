import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";

const widths = [320, 360, 390, 480, 768, 820, 1024, 1280, 1440];
const routes = [
  "dashboard",
  "suppliers",
  "customers",
  "customers/CUSTOMER-M1-1",
  "reports/customer-dues",
  "suppliers/supplier-1",
  "suppliers/payments",
  "products",
  "products/model-1",
  "inventory",
  "inventory/models/model-1",
  "inventory/verification",
  "inventory/purchases/new",
  "sales",
  "sales/new",
  "sales/BT-01001/invoice",
  "reports/stock-summary",
  "settings",
];

async function enter(page: Page) {
  await page.goto("/");
  await page
    .getByRole("button", { name: /Continue as Owner/ })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "A clear view of your business" }),
  ).toBeVisible();
}

async function contained(page: Page) {
  // The outer app hides overflow; inspect its inner containers as well as the document.
  const overflow = await page.evaluate(() => {
    const selectors = [
      ".topbar",
      ".content",
      ".content-inner",
      ".transaction-layout",
      ".card",
      ".card-body",
      ".form-grid",
      ".grid-2",
      ".grid-3",
      ".stats-grid",
      ".line-fields",
      ".device-input",
      ".section-heading",
      ".head-actions",
      ".page-head",
      ".page-controls",
      ".page-search-controls",
      ".breadcrumbs",
      ".toolbar",
      ".settings-layout",
      ".invoice",
      ".summary-line",
      ".modal",
      ".modal-content",
    ];
    return [
      ...(document.documentElement.scrollWidth > innerWidth + 1
        ? ["document"]
        : []),
      ...[...document.querySelectorAll<HTMLElement>(selectors.join(","))]
        .filter(
          (el) =>
            el.getBoundingClientRect().width > 0 &&
            el.scrollWidth > el.clientWidth + 1,
        )
        .map((el) => `${el.className}: ${el.scrollWidth} > ${el.clientWidth}`),
    ];
  });
  expect(overflow, `Unexpected horizontal overflow at ${page.url()}`).toEqual(
    [],
  );
}

async function usableOptions(page: Page) {
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  const box = (await list.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(11);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width - 11);
  expect(box.y).toBeGreaterThanOrEqual(11);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 11);
  const option = list.getByRole("option").first();
  await expect
    .poll(() =>
      option.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return el.contains(
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
        );
      }),
    )
    .toBe(true);
  return option;
}

for (const width of widths) {
  test(`all modules and detail views fit ${width}px`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    await enter(page);
    for (const route of routes) {
      await test.step(route, async () => {
        await page.goto(`/${route}`);
        await expect(page.locator(".content-inner h1").first()).toBeVisible();
        await contained(page);
        if (
          [390, 1280].includes(width) &&
          [
            "dashboard",
            "suppliers",
            "customers",
            "customers/CUSTOMER-M1-1",
            "reports/customer-dues",
            "products",
            "inventory",
            "sales/new",
            "reports/stock-summary",
            "settings",
          ].includes(route)
        ) {
          await page.screenshot({
            path: `artifacts/responsive-${route.replaceAll("/", "-")}-${width}.png`,
          });
        }
      });
    }
    await page.screenshot({
      path: `artifacts/responsive-settings-${width}.png`,
    });
  });
}

test("visible phone list and customer search preserve checkout values through resizing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  await page.goto("/sales/new");
  const input = page.getByRole("textbox", {
    name: "Search available phones by model, variant or IMEI",
  });
  const stock = page.getByRole("list", {
    name: "Available phones",
    exact: true,
  });
  await input.fill("iPhone");
  await stock.getByRole("button").first().click();
  await page.getByLabel("Selling price 1").fill("1234567.89");
  const customer = page.getByRole("combobox", {
    name: "Search customer name or mobile",
  });
  await customer.fill("A client with a longer name for responsive validation");
  await input.fill("Pixel");
  await stock.getByRole("button").first().click();
  await page.getByLabel("Received amount", { exact: true }).fill("1");
  await expect(
    page.getByText(
      "Full payment is required. The Owner can select Credit sale to leave an outstanding balance.",
    ),
  ).toBeVisible();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await contained(page);
    await expect(page.getByLabel("Selling price 1")).toHaveValue("1234567.89");
    await expect(
      page.getByLabel("Customer name *", { exact: true }),
    ).toHaveValue("A client with a longer name for responsive validation");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await input.fill("iPhone");
  await stock.getByRole("button").first().click();
  await expect(page.getByText("3 individual devices selected")).toBeVisible();
  await customer.fill("Arman");
  await usableOptions(page);
  await page.screenshot({
    path: "artifacts/responsive-sale-customer-search.png",
  });
  await page.setViewportSize({ width: 320, height: 480 });
  await customer.scrollIntoViewIfNeeded();
  await usableOptions(page);
  await customer.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Preview invoice" })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("button", { name: "Preview invoice" }),
  ).toBeInViewport();
  await contained(page);
});

test("purchase lines, expanded device fields and summary fit narrow screens", async ({
  page,
}) => {
  test.setTimeout(90000);
  await enter(page);
  await page.goto("/inventory/purchases/new");
  await page.getByLabel("Quantity for item 1").fill("2");
  await page.getByLabel("Purchase rate for item 1").fill("100000");
  await page.getByRole("button", { name: "Add product line" }).click();
  await expect(
    page.getByLabel("Item 1 device 1 serial number", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Fill IMEI fields" }).click();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 844 });
    await contained(page);
    const supplier = page.getByRole("combobox", {
      name: "Search active suppliers",
    });
    await supplier.fill("Dhaka");
    await (await usableOptions(page)).click();
    await page.getByLabel("Quantity for item 1").scrollIntoViewIfNeeded();
    await expect(page.getByLabel("Quantity for item 1")).toHaveValue("2");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "artifacts/responsive-purchase.png" });
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("button", { name: "Save purchase", exact: true }),
  ).toBeInViewport();
});

test("drawer, collapsed sidebar, global search and short dialogs remain accessible", async ({
  page,
}) => {
  await enter(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect(page.locator(".app-layout")).toHaveClass(/collapsed/);
  await contained(page);
  await page.setViewportSize({ width: 820, height: 900 });
  await expect(page.locator(".sidebar")).not.toBeInViewport();
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect(page.locator(".sidebar")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(page.locator(".sidebar")).not.toBeInViewport();
  await page.setViewportSize({ width: 320, height: 480 });
  await page.getByRole("button", { name: "Open IMEI search" }).click();
  await page.getByLabel("Search any IMEI").fill("351234");
  await expect(page.locator(".global-results")).toBeVisible();
  const rect = (await page.locator(".global-results").boundingBox())!;
  expect(rect.x).toBeGreaterThanOrEqual(11);
  expect(rect.x + rect.width).toBeLessThanOrEqual(309);
  await page.getByLabel("Search any IMEI").press("Escape");
  await page.goto("/suppliers");
  await page.getByRole("button", { name: "New supplier", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await contained(page);
  const save = page
    .getByRole("dialog")
    .getByRole("button", { name: "Save changes", exact: true });
  await save.scrollIntoViewIfNeeded();
  await expect(save).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Close dialog", exact: true }),
  ).toBeInViewport();
  await page.screenshot({ path: "artifacts/responsive-short-dialog.png" });
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("purchase summary sticks only when it fits, sale checkout follows payment, and invoice columns scroll locally", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await enter(page);
  await page.goto("/sales/new");
  await expect(page.locator(".summary-card")).toHaveCSS("position", "static");
  await expect(page.locator(".summary-card h2")).toHaveText("4. Checkout");
  await page.goto("/inventory/purchases/new");
  await expect(page.locator(".transaction-layout")).toHaveAttribute(
    "data-summary-sticky",
    "true",
  );
  await page.setViewportSize({ width: 1600, height: 500 });
  await expect(page.locator(".transaction-layout")).toHaveAttribute(
    "data-summary-sticky",
    "false",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/sales/BT-01001/invoice");
  const frame = page.getByRole("region", {
    name: "Invoice items, scroll horizontally to see all columns",
  });
  expect(await frame.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  await frame.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
  });
  expect(await frame.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await contained(page);
  await page.screenshot({ path: "artifacts/responsive-invoice.png" });
  await page.emulateMedia({ media: "print" });
  await expect(frame).toHaveCSS("overflow-x", "visible");
  await expect(page.locator(".invoice")).toBeVisible();
  await page.emulateMedia({ media: "screen" });
});

test("long names, descriptions and references wrap within detail cards and headers", async ({
  page,
}) => {
  // Twenty detail-page/viewport combinations retain every containment assertion.
  test.setTimeout(120000);
  await enter(page);
  const deviceId = await page.evaluate(() => {
    const key = "brother-telecom-workspace-v1";
    const saved = JSON.parse(localStorage.getItem(key)!);
    const long = "LongUnbrokenName".repeat(12);
    saved.data.users[0].name = long;
    saved.data.suppliers[0].name = long;
    saved.data.suppliers[0].address = long;
    saved.data.models[0].name = long;
    saved.data.devices[0].notes = long;
    localStorage.setItem(key, JSON.stringify(saved));
    return saved.data.devices[0].id as string;
  });
  for (const width of [320, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "dashboard",
      "suppliers/supplier-1",
      "products/model-1",
      "inventory/models/model-1",
      `inventory/devices/${deviceId}`,
    ]) {
      await page.goto(`/${route}`);
      await expect(page.locator(".content-inner h1").first()).toBeVisible();
      await contained(page);
    }
  }
});

test("date and select filters align in consistent columns at every viewport", async ({
  page,
}) => {
  // Nine widths across every filterable route also runs beside the clean-start audit.
  test.setTimeout(300000);
  await enter(page);
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    for (const route of [
      "inventory",
      "inventory/purchases",
      "sales",
      "reports/stock-summary",
    ]) {
      await page.goto(`/${route}`);
      await expect(page.locator(".filter-bar")).toBeVisible();
      await contained(page);
      const sizes = await page
        .locator(".filter-bar > .select-wrap, .filter-bar > .date-picker")
        .evaluateAll((elements) =>
          elements.map((el) => el.getBoundingClientRect().width),
        );
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      if ([390, 1280].includes(width))
        await page.screenshot({
          path: `artifacts/responsive-filters-${route.replaceAll("/", "-")}-${width}.png`,
        });
    }
  }
});
