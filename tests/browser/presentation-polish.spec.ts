import { test, expect, type Page } from "@playwright/test";
import { createSeed } from "../fixtures/seed";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { UI_PREFERENCES_STORAGE } from "../../src/lib/ui-preferences";

async function enter(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() =>
      [
        ...document.querySelectorAll<HTMLElement>(
          ".content,.content-inner,.page-head,.card,.section-navigation,.section-navigation-items",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    ),
  ).toEqual([]);
}
test("empty Products uses a full-width card with appropriate creation actions", async ({
  page,
}) => {
  await enter(page);
  await page.goto("/products");
  await expect(page.locator(".catalog-empty h3")).toHaveText("No products yet");
  await expect(
    page
      .locator(".catalog-empty")
      .getByRole("button", { name: "New brand", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .locator(".catalog-empty")
      .getByRole("link", { name: "New purchase", exact: true }),
  ).toHaveAttribute("href", "/inventory/purchases/new");
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 400 : 800 });
    await fits(page);
    await expect
      .poll(() =>
        page
          .locator(".product-grid")
          .evaluate((grid) =>
            Math.abs(
              grid.getBoundingClientRect().width -
                grid.querySelector(".catalog-empty")!.getBoundingClientRect()
                  .width,
            ),
          ),
      )
      .toBeLessThan(2);
    const button = page.getByRole("button", {
      name: "Manage tabs",
      exact: true,
    });
    await expect(
      page.locator(".page-head").getByRole("button", { name: "Manage tabs" }),
    ).toHaveCount(0);
    await expect(
      page
        .locator(".section-navigation-actions")
        .getByRole("button", { name: "Manage tabs" }),
    ).toBeVisible();
    expect(
      await button.evaluate((el) => !!el.closest('[role="tablist"]')),
    ).toBe(false);
    await button.click();
    await expect(
      page.getByRole("dialog", { name: "Manage tabs", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(button).toBeFocused();
    if ([390, 1280].includes(width))
      await page.screenshot({ path: `artifacts/empty-products-${width}.png` });
  }
  await page
    .locator(".catalog-empty")
    .getByRole("button", { name: "New brand", exact: true })
    .click();
  await expect(
    page.getByRole("dialog", { name: "New brand", exact: true }),
  ).toBeVisible();
});
test("filtered Products can clear filters without treating a populated catalog as empty", async ({
  page,
}) => {
  const data = createSeed();
  await page.addInitScript(
    ({ key, data }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ data, userId: "owner" }));
    },
    { key: WORKSPACE_STORAGE, data },
  );
  await page.goto("/products");
  await page.getByPlaceholder("Search catalog...").fill("no-such-product-zzzz");
  await expect(page.locator(".catalog-empty h3")).toHaveText(
    "No matching products",
  );
  await page
    .getByRole("button", { name: "Clear filters", exact: true })
    .click();
  await expect(page.locator(".product-card").first()).toBeVisible();
  await expect(page.getByPlaceholder("Search catalog...")).toHaveValue("");
});
test("Inventory applies All devices only once per account while retaining other choices", async ({
  page,
}) => {
  const original = {
    version: 1,
    accounts: { owner: { inventory: [], products: ["brands"] } },
  };
  await page.addInitScript(
    ({ key, original }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify(original));
    },
    { key: UI_PREFERENCES_STORAGE, original },
  );
  await enter(page);
  await page.goto("/inventory");
  await expect(page.getByRole("tab")).toHaveCount(1);
  await expect(
    page.getByRole("tab", { name: "All devices", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  const read = () =>
    page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key)!),
      UI_PREFERENCES_STORAGE,
    );
  await expect
    .poll(async () => (await read()).defaultsApplied?.owner?.inventory)
    .toBe(1);
  expect((await read()).accounts.owner.products).toEqual(["brands"]);
  await page.goto("/inventory/verification");
  await expect(
    page.getByRole("tab", { name: "Stock verification", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  expect((await read()).accounts.owner.inventory).toContain(
    "stock-verification",
  );
  await page.goto("/inventory");
  await page.getByRole("button", { name: "Manage tabs", exact: true }).click();
  await page
    .getByRole("button", { name: "Show all tabs", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("tab")).toHaveCount(4);
  expect((await read()).accounts.owner.inventory).toEqual([]);
});
test("failed Inventory defaults persistence retains workspace data and useful controls", async ({
  page,
}) => {
  await enter(page);
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    WORKSPACE_STORAGE,
  );
  await page.goto("/products");
  await page.evaluate((key) => {
    localStorage.removeItem(key);
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      original.call(this, name, value);
    };
  }, UI_PREFERENCES_STORAGE);
  await page
    .locator(".sidebar")
    .getByRole("link", { name: "Inventory", exact: true })
    .click();
  await expect(
    page.getByText(/Tab choices apply for this visit/),
  ).toBeVisible();
  await expect(page.getByRole("tab")).toHaveCount(1);
  await page.getByRole("button", { name: "Manage tabs", exact: true }).click();
  await page
    .getByRole("button", { name: "Show all tabs", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tab")).toHaveCount(4);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), WORKSPACE_STORAGE),
  ).toBe(before);
});
