import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";

async function enter(page: Page, role = "Owner") {
  await page.clock.setFixedTime(new Date("2026-11-27T06:00:00Z"));
  await page.goto("/");
  await page
    .getByRole("button", { name: `Continue as ${role}`, exact: false })
    .first()
    .click();
  await expect(page.locator(".page-head")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

async function fits(page: Page) {
  expect(
    await page.evaluate(() => {
      const selectors =
        ".content,.content-inner,.page-head,.page-controls,.breadcrumbs,.card,.settings-layout,.modal,.modal-content";
      return [...document.querySelectorAll<HTMLElement>(selectors)]
        .filter(
          (element) =>
            element.getBoundingClientRect().width > 0 &&
            element.scrollWidth > element.clientWidth + 1,
        )
        .map((element) => element.className);
    }),
  ).toEqual([]);
}

test("linked breadcrumbs resolve records and page searches share the reference toolbar", async ({
  page,
}) => {
  await enter(page);
  const records = await page.evaluate(() => {
    const { data } = JSON.parse(
      localStorage.getItem("brother-telecom-workspace-v1")!,
    );
    return {
      purchase: data.purchases[0].id,
      device: data.devices[0].id,
      imei: data.devices[0].imei1,
      model: data.models.find(
        (m: { id: string }) =>
          m.id ===
          data.variants.find(
            (v: { id: string }) => v.id === data.devices[0].variantId,
          ).modelId,
      ).name,
    };
  });
  const cases = [
    ["/sales/new", ["Dashboard", "Sales", "New sale"]],
    ["/suppliers/supplier-1", ["Dashboard", "Suppliers", "Dhaka Mobile House"]],
    [
      `/inventory/purchases/${records.purchase}`,
      ["Dashboard", "Inventory", "Purchases", records.purchase],
    ],
    [
      `/inventory/devices/${records.device}`,
      ["Dashboard", "Inventory", records.model, records.imei],
    ],
    ["/sales/BT-01001/invoice", ["Dashboard", "Sales", "BT-01001", "Invoice"]],
    ["/reports/gross-profit", ["Dashboard", "Reports", "Gross Profit"]],
  ] as const;
  for (const [route, labels] of cases) {
    await page.goto(route);
    const crumbs = page.getByRole("navigation", {
      name: "Breadcrumb",
      exact: true,
    });
    await expect(crumbs.locator("li")).toHaveText([...labels]);
    await expect(crumbs.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(crumbs.locator("a")).toHaveCount(labels.length - 1);
  }
  await page.goto("/suppliers/supplier-1");
  await page
    .getByRole("navigation", { name: "Breadcrumb", exact: true })
    .getByRole("link", { name: "Suppliers", exact: true })
    .click();
  await expect(page).toHaveURL(/\/suppliers$/);
  const search = page.locator(".page-head .search-input input");
  await expect(search).toHaveCount(1);
  await search.fill("Dhaka");
  await expect(page.locator(".screen-table-row")).toHaveCount(1);
  await page.setViewportSize({ width: 320, height: 600 });
  await expect(search).toHaveValue("Dhaka");
  await fits(page);
});

test("staff breadcrumbs exclude restricted ancestors and use the same responsive design", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page, "Sales Staff");
  await page.goto("/sales/new");
  const crumbs = page.getByRole("navigation", {
    name: "Breadcrumb",
    exact: true,
  });
  await expect(crumbs.locator("li")).toHaveText(["Sales", "New sale"]);
  await expect(crumbs.getByRole("link", { name: "Dashboard" })).toHaveCount(0);
  await page.goto("/suppliers");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await expect(page.locator(".page-search-controls")).toHaveCount(0);
});

test("drawer and dialog focus stays contained and returns to the invoking control", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await enter(page);
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await toggle.click();
  const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
  await expect(
    drawer.getByRole("button", { name: "Close navigation" }),
  ).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(
    drawer.getByRole("link", { name: "Settings", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(
    drawer.getByRole("button", { name: "Close navigation" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await page.goto("/suppliers");
  const add = page.getByRole("button", { name: "New supplier", exact: true });
  await add.click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("textbox").first();
  await input.fill("A responsive supplier");
  await expect(input).toBeFocused();
  await page.setViewportSize({ width: 820, height: 480 });
  await expect(input).toHaveValue("A responsive supplier");
  await expect(input).toBeFocused();
  await fits(page);
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .focus();
  await page.keyboard.press("Tab");
  await expect(
    dialog.getByRole("button", { name: "Close dialog" }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
});

test("every report and settings section remains reachable at phone, tablet and desktop widths", async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page);
  for (const width of [320, 820, 1280]) {
    await page.setViewportSize({ width, height: 700 });
    for (const report of [
      "stock-summary",
      "stock-aging",
      "purchases",
      "supplier-dues",
      "sales",
      "gross-profit",
      "payments",
      "customer-dues",
    ]) {
      await page.goto(`/reports/${report}`);
      await expect(
        page.locator('.breadcrumbs [aria-current="page"]'),
      ).toBeVisible();
      await fits(page);
    }
    await page.goto("/settings");
    for (const section of [
      "Business details",
      "Invoice & payments",
      "Inventory & attributes",
      "Users & permissions",
      "Audit history",
      "Workspace data",
    ]) {
      const button = page
        .getByRole("tablist", { name: "Settings sections", exact: true })
        .getByRole("tab", { name: section, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-selected", "true");
      await fits(page);
    }
  }
});

test("reference typography, theme and sidebar dimensions match the selected s1 defaults", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enter(page);
  await expect(page.locator("body")).toHaveCSS("font-size", "13px");
  await expect(page.locator(".page-head h1")).toHaveCSS("font-size", "20px");
  await expect(page.locator(".page-head")).toHaveCSS(
    "background-color",
    "rgb(255, 255, 255)",
  );
  await expect(page.locator(".sidebar")).toHaveCSS("width", "288px");
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await expect(page.locator(".sidebar")).toHaveCSS("width", "64px");
  await page.goto("/inventory");
  await expect(page.locator("thead th").first()).toHaveCSS(
    "background-color",
    "rgb(224, 247, 250)",
  );
});

for (const width of [390, 1280]) {
  test(`reviewed reference appearance across eight modules at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await enter(page);
    for (const route of [
      "dashboard",
      "suppliers",
      "customers",
      "products",
      "inventory",
      "sales/new",
      "reports/stock-summary",
      "settings",
    ]) {
      await page.goto(`/${route}`);
      await expect(page.locator(".page-head")).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (route === "dashboard") {
        await expect(page.locator(".recharts-area-curve")).toHaveCount(2);
        await expect(page.locator(".recharts-area clipPath")).toHaveCount(0);
      }
      await expect
        .soft(page)
        .toHaveScreenshot(`s1-${route.replaceAll("/", "-")}-${width}.png`, {
          animations: "disabled",
          maxDiffPixels: 100,
        });
    }
  });
}
