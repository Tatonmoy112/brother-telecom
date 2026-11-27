import { test, expect } from "../fixtures/browser";
import { switchAccount } from "../fixtures/select";
import type { Page } from "@playwright/test";
import { UI_PREFERENCES_STORAGE } from "../../src/lib/ui-preferences";
const workspaceKey = "brother-telecom-workspace-v1";
async function enter(page: Page, route = "/products") {
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await page.goto(route);
}
async function manage(page: Page) {
  await page.getByRole("button", { name: "Manage tabs", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Manage tabs", exact: true });
  await expect(picker).toBeVisible();
  return picker;
}
async function prefs(page: Page) {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    UI_PREFERENCES_STORAGE,
  );
}
async function business(page: Page) {
  return page.evaluate((key) => localStorage.getItem(key), workspaceKey);
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() => ({
      document: document.documentElement.scrollWidth > innerWidth + 1,
      elements: [
        ...document.querySelectorAll<HTMLElement>(
          ".content,.content-inner,.page-head,.page-controls,.page-utilities,.card,.modal,.floating-panel",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    })),
  ).toEqual({ document: false, elements: [] });
  const panel = page.locator(".floating-panel").last();
  if (await panel.count()) {
    const box = (await panel.boundingBox())!;
    const size = page.viewportSize()!;
    expect(box.x).toBeGreaterThanOrEqual(11);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width - 11);
    expect(box.y).toBeGreaterThanOrEqual(11);
    expect(box.y + box.height).toBeLessThanOrEqual(size.height - 11);
  }
}

test("section visibility covers every navigation group and preserves draft settings", async ({
  page,
}) => {
  // This covers six navigation groups, including a reload and keyboard cycle in each.
  test.setTimeout(120000);
  await enter(page);
  const before = await business(page);
  for (const [route, hidden, current] of [
    ["/products", "Brands", "Product models"],
    ["/inventory", "Adjustments", "All devices"],
    ["/suppliers/supplier-1", "Ledger", "Overview"],
    ["/customers/CUSTOMER-M1-1", "Payments", "Overview"],
    ["/reports/stock-summary", "Gross Profit", "Stock Summary"],
    ["/settings", "Audit history", "Business details"],
  ]) {
    await page.goto(route);
    const picker = await manage(page);
    await picker.getByRole("button", { name: "Show all tabs" }).click();
    await expect(
      picker.getByRole("checkbox", { name: new RegExp("^" + current) }),
    ).toBeDisabled();
    await picker.getByRole("checkbox", { name: hidden, exact: true }).uncheck();
    await picker.getByRole("button", { name: "Close tab options" }).click();
    if (route.startsWith("/reports"))
      await expect(
        page
          .getByRole("navigation", { name: "Reports", exact: true })
          .getByRole("link", { name: hidden, exact: true }),
      ).toHaveCount(0);
    else
      await expect(
        page.getByRole("tab", { name: hidden, exact: true }),
      ).toHaveCount(0);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Manage tabs", exact: true }),
    ).toBeVisible();
    const reopened = await manage(page);
    await expect(
      reopened.getByRole("checkbox", { name: hidden, exact: true }),
    ).not.toBeChecked();
    await reopened.getByRole("button", { name: "Show all tabs" }).click();
    await expect(
      reopened.getByRole("checkbox", { name: hidden, exact: true }),
    ).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("button", { name: "Manage tabs", exact: true }),
    ).toBeFocused();
  }
  await page
    .getByLabel("Business name *", { exact: true })
    .fill("Unsaved shop name");
  const picker = await manage(page);
  await picker
    .getByRole("checkbox", { name: "Audit history", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Business name *", { exact: true })).toHaveValue(
    "Unsaved shop name",
  );
  expect(await business(page)).toBe(before);
  await page.goto("/sales/new");
  await expect(
    page.getByRole("button", { name: "Manage tabs", exact: true }),
  ).toHaveCount(0);
});

test("account choices, shared profiles and directly opened hidden routes stay permission-safe", async ({
  page,
}) => {
  await enter(page, "/suppliers/supplier-1");
  let picker = await manage(page);
  await picker
    .getByRole("checkbox", { name: "Payments", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  await page.goto("/suppliers/supplier-2");
  await expect(
    page.getByRole("tab", { name: "Payments", exact: true }),
  ).toHaveCount(0);
  await page.goto("/reports/stock-summary");
  picker = await manage(page);
  await picker
    .getByRole("checkbox", { name: "Sales Report", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  const before = await prefs(page);
  await page.goto("/reports/sales");
  await expect(
    page
      .getByRole("navigation", { name: "Reports", exact: true })
      .getByRole("link", { name: "Sales Report", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  picker = await manage(page);
  await expect(
    picker.getByRole("checkbox", { name: /^Sales Report/ }),
  ).toBeDisabled();
  expect(await prefs(page)).toEqual(before);
  await page.keyboard.press("Escape");
  await page.goto("/inventory");
  picker = await manage(page);
  await picker.getByRole("button", { name: "Show all tabs" }).click();
  await picker
    .getByRole("checkbox", { name: "Stock overview", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  await switchAccount(page, "staff");
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(
    page.getByRole("tab", { name: "All devices", exact: true }),
  ).toBeVisible();
  picker = await manage(page);
  await expect(picker.getByRole("checkbox")).toHaveCount(2);
  await expect(picker.getByText("Adjustments", { exact: true })).toHaveCount(0);
  await picker.getByRole("button", { name: "Show all tabs" }).click();
  await picker
    .getByRole("checkbox", { name: "Stock overview", exact: true })
    .uncheck();
  await page.keyboard.press("Escape");
  await page.goto("/customers/CUSTOMER-M1-1");
  picker = await manage(page);
  await expect(picker.getByRole("checkbox")).toHaveCount(2);
  await expect(picker.getByText("Ledger", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await switchAccount(page, "owner");
  await page.goto("/inventory");
  await expect(
    page.getByRole("tab", { name: "Stock overview", exact: true }),
  ).toHaveCount(0);
  const settings = await prefs(page);
  expect(settings.accounts.owner.inventory).toContain("stock-overview");
  expect(settings.accounts.staff.inventory).toContain("stock-overview");
});

test("cross-tab updates merge unrelated groups and Reset workspace preserves personal choices", async ({
  page,
}) => {
  await enter(page);
  const other = await page.context().newPage();
  await other.goto("/products");
  let picker = await manage(page);
  await picker.getByRole("checkbox", { name: "Brands", exact: true }).uncheck();
  await page.keyboard.press("Escape");
  await expect(
    other.getByRole("tab", { name: "Brands", exact: true }),
  ).toHaveCount(0);
  picker = await manage(other);
  await picker
    .getByRole("checkbox", { name: "Variants", exact: true })
    .uncheck();
  await other.keyboard.press("Escape");
  await expect(
    page.getByRole("tab", { name: "Variants", exact: true }),
  ).toHaveCount(0);
  await other.goto("/settings");
  picker = await manage(other);
  await picker
    .getByRole("checkbox", { name: "Audit history", exact: true })
    .uncheck();
  await other.keyboard.press("Escape");
  const saved = await prefs(page);
  expect(saved.accounts.owner.products).toEqual(["brands", "variants"]);
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Workspace data", exact: true }).click();
  await page
    .getByRole("button", { name: "Reset workspace", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reset all workspace data", exact: true })
    .click();
  expect(await prefs(page)).toEqual(saved);
  await other.close();
});

test("malformed preferences and failed preference writes leave business data intact", async ({
  page,
}) => {
  await page.addInitScript(
    (key) => localStorage.setItem(key, "invalid"),
    UI_PREFERENCES_STORAGE,
  );
  await enter(page);
  const before = await business(page);
  await expect(page.getByRole("tab")).toHaveCount(3);
  await page.evaluate((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      original.call(this, name, value);
    };
  }, UI_PREFERENCES_STORAGE);
  const picker = await manage(page);
  await picker.getByRole("checkbox", { name: "Brands", exact: true }).uncheck();
  await expect(
    page.getByText(/Tab choices apply for this visit/),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("tab", { name: "Brands", exact: true }),
  ).toHaveCount(0);
  expect(await business(page)).toBe(before);
});

test("custom select menus support keyboard, long-list search and required fields inside dialogs", async ({
  page,
}) => {
  await enter(page, "/dashboard");
  const period = page.getByRole("combobox", {
    name: "Sales period",
    exact: true,
  });
  await period.focus();
  await period.press("ArrowDown");
  await period.press("End");
  await period.press("Enter");
  await expect(period).toHaveText("Last 30 days");
  await expect(period).toBeFocused();
  await period.press("Home");
  await period.press("ArrowDown");
  await period.press("Enter");
  await expect(period).toHaveText("Today");
  await page.goto("/products");
  await page.getByRole("tab", { name: "Variants", exact: true }).click();
  await page.getByRole("button", { name: "New variant", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const model = dialog.getByRole("combobox", {
    name: "Select product model",
    exact: true,
  });
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(model).toBeFocused();
  await model.click();
  const search = dialog.getByRole("searchbox", {
    name: "Search Select product model",
    exact: true,
  });
  await expect(search).toBeFocused();
  await search.fill("No matching model");
  await expect(
    dialog.getByText("No matching options", { exact: true }),
  ).toBeVisible();
  await search.fill("");
  await search.press("Enter");
  await expect(model).toHaveText("iPhone 17 Pro");
  await model.click();
  await search.fill("iPhone 17 Pro");
  await dialog
    .getByRole("option", { name: "iPhone 17 Pro", exact: true })
    .click();
  await expect(model).toHaveText("iPhone 17 Pro");
  await expect(model).toBeFocused();
  await model.click();
  await search.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(model).toBeFocused();
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await model.click();
  await search.press("Tab");
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  const region = dialog.getByRole("combobox", {
    name: "Select market / region",
    exact: true,
  });
  await region.click();
  await region.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(region).toBeFocused();
  await expect(dialog.getByRole("listbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("tab popovers and standard/searchable menus remain contained at every width and short height", async ({
  page,
}) => {
  test.setTimeout(180000);
  await enter(page, "/inventory");
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 400 : 760 });
    const picker = await manage(page);
    await fits(page);
    await picker
      .getByRole("checkbox", { name: "Adjustments", exact: true })
      .uncheck();
    await picker.getByRole("button", { name: "Show all tabs" }).click();
    if ([390, 1280].includes(width))
      await page.screenshot({ path: `artifacts/manage-tabs-${width}.png` });
    await page.keyboard.press("Escape");
    const filter = page.getByRole("combobox", {
      name: "All brands",
      exact: true,
    });
    await filter.scrollIntoViewIfNeeded();
    await filter.click();
    await fits(page);
    if ([390, 1280].includes(width))
      await page.screenshot({ path: `artifacts/select-menu-${width}.png` });
    await filter.press("Escape");
    await expect(filter).toBeFocused();
  }
  await page.goto("/inventory/purchases/new");
  for (const width of [320, 390, 820, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 400 : 760 });
    const supplier = page.getByRole("combobox", {
      name: "Search active suppliers",
      exact: true,
    });
    await supplier.click();
    await supplier.fill("Dhaka");
    await expect(page.getByRole("listbox")).toBeVisible();
    await fits(page);
    if ([390, 1280].includes(width))
      await page.screenshot({ path: `artifacts/searchable-menu-${width}.png` });
    await supplier.press("Escape");
    await expect(supplier).toHaveValue("Dhaka");
  }
});
