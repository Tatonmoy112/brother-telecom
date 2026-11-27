import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";

const storageKey = "brother-telecom-workspace-v1";
const productLabel = "Search model, storage, color or region";
async function enter(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await page.goto("/inventory/purchases/new");
  await expect(
    page.getByRole("heading", { name: "New purchase", exact: true }),
  ).toBeVisible();
}
async function workspace(page: Page) {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    storageKey,
  );
}
async function fillDetails(page: Page, item = 1) {
  for (const [field, value] of [
    ["Brand", "Fairphone"],
    ["Storage", "512 GB"],
    ["Color", "Forest Green"],
    ["Region", "EU"],
  ]) {
    const input = page.getByLabel(`${field} for item ${item}`, { exact: true });
    await input.fill(value);
    await input.press("Escape");
  }
}

test("unmatched typing immediately opens details, preserves focus and saves only after validation", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  const before = await workspace(page);
  await page
    .getByLabel("Search active suppliers", { exact: true })
    .fill("Dhaka Mobile House");
  const search = page.getByLabel(productLabel, { exact: true });
  await search.click();
  await search.pressSequentially("Fairphone 7", { delay: 15 });
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("Fairphone 7");
  await expect(page.getByText("New product", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 7");
  await search.pressSequentially(" Plus", { delay: 15 });
  await expect(search).toBeFocused();
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 7 Plus");
  await search.press("Escape");
  await page
    .getByLabel("Purchase rate for item 1", { exact: true })
    .fill("100000");
  await expect(search).toHaveValue("Fairphone 7 Plus");
  await search.click();
  await search.press("Escape");
  await expect(search).toHaveValue("Fairphone 7 Plus");
  await fillDetails(page);
  await page
    .getByLabel("Model for item 1", { exact: true })
    .fill("Fairphone 7 Pro");
  await page.getByLabel("Model for item 1", { exact: true }).press("Escape");
  await search.fill("Fairphone 7 Ultra");
  await search.press("Escape");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 7 Pro");
  expect(await workspace(page)).toEqual(before);
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  await page.getByLabel("Item 1 device 1 IMEI 1", { exact: true }).fill("123");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page.getByText(/must have 15 digits/)).toBeVisible();
  expect(await workspace(page)).toEqual(before);
  await expect(search).toHaveValue("Fairphone 7 Ultra");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 7 Pro");
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
  const saved = await workspace(page);
  expect(saved.models.length).toBe(before.models.length + 1);
  expect(saved.models.at(-1).name).toBe("Fairphone 7 Pro");
  expect(saved.devices.length).toBe(before.devices.length + 1);
  expect(saved.purchases.length).toBe(before.purchases.length + 1);
});

test("matching, clearing and explicit selection preserve cached details without posting them", async ({
  page,
}) => {
  await enter(page);
  const before = await workspace(page);
  await page
    .getByLabel("Search active suppliers", { exact: true })
    .fill("Dhaka Mobile House");
  const search = page.getByLabel(productLabel, { exact: true });
  await search.fill("Fairphone 7");
  await search.press("Escape");
  await fillDetails(page);
  await page
    .getByLabel("Purchase rate for item 1", { exact: true })
    .fill("100000");
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  const imei = await page
    .getByLabel("Item 1 device 1 IMEI 1", { exact: true })
    .inputValue();
  await search.fill("  iPHONE   17 ");
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("New product", { exact: true })).toHaveCount(0);
  const existing = page
    .getByRole("option")
    .filter({ hasText: "256 GB / Silver / Global" })
    .first();
  await expect(existing).toBeVisible();
  const fullLabel = (await existing.textContent())!.trim();
  await search.fill("Fairphone 7 Plus");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 7 Plus");
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toHaveValue("Fairphone");
  await expect(
    page.getByLabel("Color for item 1", { exact: true }),
  ).toHaveValue("Forest Green");
  await search.fill("");
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("New product", { exact: true })).toHaveCount(0);
  await search.press("Escape");
  await page
    .getByRole("button", { name: "Enter new product details", exact: true })
    .click();
  await expect(
    page.getByLabel("Color for item 1", { exact: true }),
  ).toHaveValue("Forest Green");
  await search.fill("iPhone 17");
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toBeVisible();
  await existing.click();
  await expect(page.getByText("New product", { exact: true })).toHaveCount(0);
  await search.fill("Fairphone 7 Again");
  await page.getByLabel("Color for item 1", { exact: true }).fill("");
  // An exact complete label reuses the record without an extra selection click.
  await search.fill(`  ${fullLabel.toUpperCase().replaceAll(" ", "   ")}  `);
  await search.press("Escape");
  await expect(search).toHaveValue(fullLabel);
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toHaveAttribute("readonly", "");
  await expect(
    page.getByLabel("Purchase rate for item 1", { exact: true }),
  ).toHaveValue("100000");
  await expect(
    page.getByLabel("Item 1 device 1 IMEI 1", { exact: true }),
  ).toHaveValue(imei);
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
  const saved = await workspace(page);
  for (const collection of ["suppliers", "brands", "models", "variants"])
    expect(saved[collection]).toEqual(before[collection]);
  expect(saved.devices.length).toBe(before.devices.length + 1);
  expect(saved.purchases.at(-1).lines[0].variantId).toBe("variant-1");
});

test("automatic drafts stay attached to their item and remain usable at all supported widths", async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page);
  const before = await workspace(page);
  await page
    .getByRole("button", { name: "Add product line", exact: true })
    .click();
  let search = page.getByLabel(productLabel, { exact: true }).nth(1);
  await search.pressSequentially("Fairphone 7", { delay: 10 });
  await fillDetails(page, 2);
  await page.getByLabel("Quantity for item 2", { exact: true }).fill("2");
  await page
    .getByLabel("Purchase rate for item 2", { exact: true })
    .fill("100000");
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Remove purchase item 1", exact: true })
    .click();
  search = page.getByLabel(productLabel, { exact: true });
  const imei = await page
    .getByLabel("Item 1 device 2 IMEI 1", { exact: true })
    .inputValue();
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
    await search.click();
    await search.press("Escape");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("Fairphone 7");
    await expect(
      page.getByLabel("Brand for item 1", { exact: true }),
    ).toHaveValue("Fairphone");
    await expect(
      page.getByLabel("Quantity for item 1", { exact: true }),
    ).toHaveValue("2");
    await expect(
      page.getByLabel("Item 1 device 2 IMEI 1", { exact: true }),
    ).toHaveValue(imei);
    expect(
      await page.evaluate(() => ({
        document: document.documentElement.scrollWidth > innerWidth + 1,
        elements: [
          ...document.querySelectorAll<HTMLElement>(
            ".content,.content-inner,.card,.line-body,.inline-entry,.inline-entry-grid",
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
    if ([390, 1440].includes(width))
      await page.screenshot({
        path: `artifacts/purchase-auto-product-${width}.png`,
      });
    await page
      .getByRole("button", { name: "Save purchase", exact: true })
      .scrollIntoViewIfNeeded();
    await expect(
      page.getByRole("button", { name: "Save purchase", exact: true }),
    ).toBeVisible();
  }
  expect(await workspace(page)).toEqual(before);
});
