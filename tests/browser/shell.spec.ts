import { test, expect } from "../fixtures/browser";
import { switchAccount } from "../fixtures/select";
import type { Page } from "@playwright/test";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";

async function enter(page: Page, route = "/dashboard") {
  await page.goto("/");
  await page
    .getByRole("button", { name: /Continue as Owner/ })
    .first()
    .click();
  await page.goto(route);
  await expect(page.locator(".page-head")).toBeVisible();
}
async function contained(page: Page) {
  expect(
    await page.evaluate(() => ({
      document: document.documentElement.scrollWidth > innerWidth + 1,
      elements: [
        ...document.querySelectorAll<HTMLElement>(
          ".sidebar,.topbar,.topbar-left,.topbar-right,.content,.content-inner,.footer,.floating-panel",
        ),
      ]
        .filter(
          (element) =>
            element.clientWidth &&
            element.scrollWidth > element.clientWidth + 1,
        )
        .map((element) => element.className),
    })),
  ).toEqual({ document: false, elements: [] });
}

for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
  test(`shell stays reachable at ${width}px including short screens`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 480 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await enter(page);
    await contained(page);
    const toggle = page.getByRole("button", {
      name: "Toggle navigation",
      exact: true,
    });
    if (width < 1024) {
      await toggle.click();
      const drawer = page.getByRole("dialog", { name: "Workspace navigation" });
      await expect(
        drawer.getByRole("button", { name: "Close navigation" }),
      ).toBeFocused();
      const brand = await drawer.locator(".brand").boundingBox();
      await drawer.getByRole("link", { name: "Settings", exact: true }).focus();
      expect((await drawer.locator(".brand").boundingBox())!.y).toBe(brand!.y);
      await expect(
        drawer.getByRole("link", { name: "Settings", exact: true }),
      ).toBeInViewport();
      await page.keyboard.press("Tab");
      await expect(
        drawer.getByRole("button", { name: "Close navigation" }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(toggle).toBeFocused();
    } else {
      await expect(
        page.getByRole("button", {
          name: "Close navigation",
          includeHidden: true,
        }),
      ).toBeHidden();
      await expect(
        page.getByRole("button", {
          name: "Open IMEI search",
          includeHidden: true,
        }),
      ).toBeHidden();
      await expect(page.locator(".sidebar")).toHaveCSS("width", "224px");
      await toggle.click();
      await expect(page.locator(".sidebar")).toHaveCSS("width", "56px");
      await contained(page);
      await toggle.click();
    }
    const profile = page.getByRole("button", { name: /^Account menu:/ });
    await profile.click();
    const menu = page.getByRole("menu", { name: "Account menu", exact: true });
    await expect(
      menu.getByRole("menuitem", { name: "Sign out", exact: true }),
    ).toBeVisible();
    await contained(page);
    const rect = (await menu.boundingBox())!;
    expect(rect.x).toBeGreaterThanOrEqual(11);
    expect(rect.x + rect.width).toBeLessThanOrEqual(width - 11);
    expect(rect.y + rect.height).toBeLessThanOrEqual(469);
    await page.screenshot({
      path: `artifacts/shell-review/profile-${width}.png`,
    });
    await page.keyboard.press("Escape");
    await expect(profile).toBeFocused();
    await page.screenshot({
      path: `artifacts/shell-review/shell-${width}.png`,
    });
  });
}

test("profile menu handles keyboard navigation, account identity, permissions and sign-out", async ({
  page,
}) => {
  await page.addInitScript((key) => {
    const saved = JSON.parse(localStorage.getItem(key)!);
    saved.data.users[0].name =
      "Owner with a very long account name for Brother Telecom management";
    if (
      !saved.data.users.some(
        (user: { id: string }) => user.id === "owner-second",
      )
    )
      saved.data.users.push({
        ...saved.data.users[0],
        id: "owner-second",
        name: "Second Owner",
      });
    localStorage.setItem(key, JSON.stringify(saved));
  }, WORKSPACE_STORAGE);
  await enter(page);
  const profile = page.getByRole("button", { name: /^Account menu:/ });
  await profile.focus();
  await page.keyboard.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Account menu", exact: true });
  await expect(menu.getByRole("menuitemradio")).toHaveCount(3);
  await expect(menu.getByRole("menuitemradio").first()).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await page.keyboard.press("End");
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeFocused();
  await page.keyboard.press("Home");
  await expect(menu.getByRole("menuitemradio").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.locator('[data-account-id="staff"]')).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(profile).toBeFocused();
  await switchAccount(page, "owner-second");
  await expect(
    page.getByRole("button", { name: "Account menu: Second Owner, Owner" }),
  ).toBeVisible();
  await switchAccount(page, "staff");
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(
    page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Suppliers" }),
  ).toHaveCount(0);
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^Account menu:/ }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(
    page.getByRole("heading", { name: "Welcome to your shop" }),
  ).toBeVisible();
});

test("shell controls preserve sale and purchase drafts and never change business records", async ({
  page,
}) => {
  await enter(page, "/sales/new");
  const before = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    WORKSPACE_STORAGE,
  );
  await page
    .getByLabel("Customer address", { exact: true })
    .fill("Keep this unfinished sale");
  await page.getByRole("button", { name: /^Account menu:/ }).click();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("menu", { name: "Account menu", exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.getByRole("button", { name: "Toggle navigation" }).click();
  await page.keyboard.press("Escape");
  await expect(
    page.getByLabel("Customer address", { exact: true }),
  ).toHaveValue("Keep this unfinished sale");
  await page.goto("/inventory/purchases/new");
  const notes = page.getByLabel("Bill number", { exact: true });
  await notes.fill("Keep this unfinished purchase");
  await page.getByRole("button", { name: /^Account menu:/ }).click();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(notes).toHaveValue("Keep this unfinished purchase");
  expect(
    await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!).data,
      WORKSPACE_STORAGE,
    ),
  ).toEqual(before);
});

test("IMEI search supports keyboard selection, either slot and exclusive overlays", async ({
  page,
}) => {
  await enter(page);
  const device = await page.evaluate(
    (key) =>
      JSON.parse(localStorage.getItem(key)!).data.devices.find(
        (device: { imei2: string }) => device.imei2,
      ),
    WORKSPACE_STORAGE,
  );
  const search = page.getByRole("combobox", {
    name: "Search any IMEI",
    exact: true,
  });
  await search.fill("351");
  const results = page.getByRole("listbox", { name: "IMEI search results" });
  await expect(results.getByRole("option").first()).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await search.press("ArrowDown");
  await expect(results.getByRole("option").nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("button", { name: /^Account menu:/ }).click();
  await expect(results).toHaveCount(0);
  await page.keyboard.press("Escape");
  await search.fill(device.imei2);
  await expect(results.getByRole("option")).toHaveCount(1);
  await expect(results.getByRole("option")).toContainText(device.imei2);
  await search.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/inventory/devices/${device.id}$`));
  await search.fill("999999999999999");
  await expect(results).toContainText("No matching devices");
  await page.locator(".page-head h1").click();
  await expect(results).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 480 });
  await page.getByRole("button", { name: "Open IMEI search" }).click();
  await search.fill(device.imei1);
  await contained(page);
  await search.press("Escape");
  await expect(
    page.getByRole("button", { name: "Open IMEI search" }),
  ).toBeFocused();
});

test("footer fills short pages, scrolls after long pages and is excluded from printing", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  await enter(page, "/products");
  await page
    .locator(".page-head .search-input input")
    .fill("No product matches this phrase");
  const footer = page.locator(".footer");
  await expect(footer).toBeInViewport();
  const contentBox = (await page.locator(".content").boundingBox())!;
  const bottomPadding = await page
    .locator(".content")
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
  const footerBox = (await footer.boundingBox())!;
  expect(
    Math.abs(
      contentBox.y +
        contentBox.height -
        bottomPadding -
        footerBox.y -
        footerBox.height,
    ),
  ).toBeLessThan(3);
  await page.goto("/sales/new");
  await page.setViewportSize({ width: 390, height: 600 });
  await expect(footer).not.toBeInViewport();
  await footer.scrollIntoViewIfNeeded();
  await expect(footer).toBeInViewport();
  await contained(page);
  await page.emulateMedia({ media: "print" });
  await expect(footer).toBeHidden();
  await expect(page.locator(".topbar")).toBeHidden();
  await expect(page.locator(".sidebar")).toBeHidden();
});
