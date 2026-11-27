import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";
import { makeImei } from "../../src/domain/engine";
const storageKey = "brother-telecom-workspace-v1";
async function enter(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await page.goto("/inventory/purchases/new");
  await expect(
    page.getByRole("heading", { name: "1. Supplier & purchase" }),
  ).toBeVisible();
}
async function saved(page: Page) {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    storageKey,
  );
}
async function existing(page: Page) {
  await page
    .getByLabel("Search active suppliers", { exact: true })
    .fill("Dhaka Mobile House");
  const product = page.getByLabel("Search model, storage, color or region", {
    exact: true,
  });
  await product.fill("iPhone 17 Pro");
  await page.getByRole("option").filter({ hasText: "256 GB" }).first().click();
}

test("supplier and product fields are visible, read-only selections can be edited explicitly, and drafts survive switching", async ({
  page,
}) => {
  await enter(page);
  const before = await saved(page);
  expect(await page.locator(".purchase-checkout details").count()).toBe(0);
  await page
    .getByLabel("Contact person", { exact: true })
    .fill("Wholesale contact");
  await page
    .getByLabel("Supplier / business name", { exact: true })
    .fill("Draft supplier");
  for (const field of [
    "Brand",
    "Model",
    "Storage",
    "Color",
    "Region",
    "RAM",
    "Model code",
    "Suggested selling price",
    "Additional attributes",
  ])
    await expect(
      page.getByLabel(`${field} for item 1`, { exact: true }),
    ).toBeVisible();
  await page.getByLabel("Brand for item 1", { exact: true }).fill("Fairphone");
  await page
    .getByLabel("Model for item 1", { exact: true })
    .fill("Fairphone Pro");
  await existing(page);
  for (const field of [
    "Supplier / business name",
    "Contact person",
    "Mobile number",
    "Address",
    "Supplier notes",
  ])
    await expect(page.getByLabel(field, { exact: true })).toHaveAttribute(
      "readonly",
      "",
    );
  for (const field of [
    "Brand",
    "Model",
    "Storage",
    "Color",
    "Region",
    "RAM",
    "Model code",
    "Suggested selling price",
    "Additional attributes",
  ])
    await expect(
      page.getByLabel(`${field} for item 1`, { exact: true }),
    ).toHaveAttribute("readonly", "");
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toHaveValue("Apple");
  await page
    .getByRole("button", { name: "Edit supplier", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Contact person", { exact: true })
    .fill("Updated contact");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByLabel("Contact person", { exact: true })).toHaveValue(
    "Updated contact",
  );
  await page
    .getByRole("button", { name: "Enter another supplier", exact: true })
    .click();
  await expect(
    page.getByLabel("Supplier / business name", { exact: true }),
  ).toHaveValue("Draft supplier");
  await expect(page.getByLabel("Contact person", { exact: true })).toHaveValue(
    "Wholesale contact",
  );
  await page
    .getByRole("button", { name: "Enter new product details", exact: true })
    .click();
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone Pro");
  const after = await saved(page);
  expect(after.purchases).toEqual(before.purchases);
  expect(after.variants).toEqual(before.variants);
  expect(after.suppliers.length).toBe(before.suppliers.length);
});

test("visible direct entry and explicit bulk IMEIs post two phones with the correct payment and acquisition details", async ({
  page,
}) => {
  await enter(page);
  const before = await saved(page);
  await page
    .getByLabel("Supplier / business name", { exact: true })
    .fill("Direct purchase supplier");
  await page.getByLabel("Mobile number", { exact: true }).fill("01888999001");
  for (const [field, value] of [
    ["Brand", "Fairphone"],
    ["Model", "Fairphone Direct"],
    ["Storage", "512 GB"],
    ["Color", "Forest Green"],
    ["Region", "EU"],
  ]) {
    const input = page.getByLabel(`${field} for item 1`, { exact: true });
    await input.fill(value);
    await input.press("Escape");
  }
  await page
    .getByLabel("Suggested selling price for item 1", { exact: true })
    .fill("110000");
  await page
    .getByLabel("Item 1 device 1 serial number", { exact: true })
    .fill("DIRECT-SERIAL-1");
  await page
    .getByLabel("Item 1 device 1 warranty", { exact: true })
    .fill("12 months supplier warranty");
  await page
    .getByRole("radio", {
      name: "Item 1 device 1 condition Open Box",
      exact: true,
    })
    .check();
  await page
    .getByLabel("Purchase rate for item 1", { exact: true })
    .fill("100000");
  const bulk = page.getByLabel("Bulk IMEIs for item 1", { exact: true });
  await bulk.fill(`${makeImei(81001)}, ${makeImei(81002)}`);
  await bulk.press("Tab");
  await expect(
    page.getByLabel("Quantity for item 1", { exact: true }),
  ).toHaveValue("1");
  await page
    .getByRole("button", { name: "Apply IMEIs for item 1", exact: true })
    .click();
  await expect(
    page.getByLabel("Quantity for item 1", { exact: true }),
  ).toHaveValue("2");
  await expect(
    page.getByLabel("Item 1 device 1 serial number", { exact: true }),
  ).toHaveValue("DIRECT-SERIAL-1");
  await page.getByLabel("Paid at purchase", { exact: true }).fill("120000");
  await page.getByRole("radio", { name: "Bank transfer", exact: true }).check();
  await page
    .getByLabel("Transaction ID", { exact: true })
    .fill("BANK-PUR-001");
  await page.getByLabel("Bank name", {exact:true}).fill("Eastern Bank");
  expect(await page.locator(".summary-card input").count()).toBe(0);
  await expect(page.locator(".summary-card")).toContainText("80,000");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
  const after = await saved(page);
  const purchase = after.purchases.at(-1);
  expect(after.suppliers.length).toBe(before.suppliers.length + 1);
  expect(after.devices.length).toBe(before.devices.length + 2);
  expect(purchase.total).toBe(20000000);
  const devices = after.devices.filter(
    (d: { purchaseId: string }) => d.purchaseId === purchase.id,
  );
  expect(devices[0]).toMatchObject({
    serial: "DIRECT-SERIAL-1",
    condition: "Open Box",
    warranty: "12 months supplier warranty",
  });
  await page.reload();
  expect(await saved(page)).toEqual(after);
});

test("bulk input limits and matching searches cannot accidentally post a cached new product", async ({
  page,
}) => {
  await enter(page);
  const before = await saved(page);
  await existing(page);
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  const imei = await page
    .getByLabel("Item 1 device 1 IMEI 1", { exact: true })
    .inputValue();
  await page
    .getByLabel("Bulk IMEIs for item 1", { exact: true })
    .fill(Array.from({ length: 51 }, (_, n) => makeImei(82000 + n)).join("\n"));
  await page
    .getByRole("button", { name: "Apply IMEIs for item 1", exact: true })
    .click();
  await expect(
    page.getByText("Add at most 50 devices per line.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Item 1 device 1 IMEI 1", { exact: true }),
  ).toHaveValue(imei);
  const search = page.getByLabel("Search model, storage, color or region", {
    exact: true,
  });
  await search.fill("Fairphone draft");
  await search.press("Escape");
  await page.getByLabel("Brand for item 1", { exact: true }).fill("Fairphone");
  await search.fill("iPhone");
  await search.press("Escape");
  await page
    .getByLabel("Purchase rate for item 1", { exact: true })
    .fill("100000");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(
    page.getByText("Select an active product and variant.", { exact: true }),
  ).toBeVisible();
  expect(await saved(page)).toEqual(before);
});

test("populated purchase fields, radio choices and summary stay reachable at every supported width", async ({
  page,
}) => {
  test.setTimeout(180000);
  await enter(page);
  await page
    .getByLabel("Supplier / business name", { exact: true })
    .fill("A supplier with a long business name for responsive checking");
  await page
    .getByLabel("Address", { exact: true })
    .fill("Dhaka wholesale market, level 5, distributor office");
  await page
    .getByLabel("Model for item 1", { exact: true })
    .fill("A new product with a long model name");
  await page.getByLabel("Quantity for item 1", { exact: true }).fill("2");
  await page
    .getByLabel("Purchase rate for item 1", { exact: true })
    .fill("100000");
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
    await expect(
      page.getByLabel("Model for item 1", { exact: true }),
    ).toHaveValue("A new product with a long model name");
    expect(
      await page.evaluate(() => ({
        document: document.documentElement.scrollWidth > innerWidth + 1,
        elements: [
          ...document.querySelectorAll<HTMLElement>(
            ".content,.content-inner,.card,.card-body,.purchase-main,.purchase-supplier-entry,.row-actions,.purchase-line,.purchase-device-card,.form-grid,.inline-entry-grid",
          ),
        ]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.className),
      })),
    ).toEqual({ document: false, elements: [] });
    expect(
      await page
        .locator(".purchase-main .form-grid,.purchase-main .inline-entry-grid")
        .evaluateAll((grids) =>
          grids
            .filter((grid) => grid.clientWidth < 600)
            .every(
              (grid) =>
                getComputedStyle(grid).gridTemplateColumns.split(" ").length ===
                1,
            ),
        ),
    ).toBe(true);
    for (const target of [
      page.getByLabel("Item 1 device 2 warranty", { exact: true }),
      page.getByRole("radio", { name: "Mobile wallet", exact: true }),
      page.getByRole("button", { name: "Save purchase", exact: true }),
    ]) {
      await target.scrollIntoViewIfNeeded();
      await expect(target).toBeInViewport();
    }
    // Selecting a supplier introduces all three actions; verify this state too.
    const supplierSearch = page.getByLabel("Search active suppliers", {
      exact: true,
    });
    await supplierSearch.fill("Dhaka Mobile House");
    await supplierSearch.press("Escape");
    await expect(
      page.getByLabel("Supplier / business name", { exact: true }),
    ).toHaveAttribute("readonly", "");
    expect(
      await page
        .locator(
          ".purchase-supplier-entry,.purchase-main > .card,.purchase-main .card-body,.purchase-main .row-actions",
        )
        .evaluateAll((elements) =>
          elements
            .filter(
              (el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1,
            )
            .map((el) => el.className),
        ),
    ).toEqual([]);
    await page
      .getByRole("button", { name: "Enter another supplier", exact: true })
      .click();
    await expect(
      page.getByLabel("Supplier / business name", { exact: true }),
    ).toHaveValue(
      "A supplier with a long business name for responsive checking",
    );
    if ([390, 1280].includes(width)) {
      await page
        .getByLabel("Model code for item 1", { exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `artifacts/purchase-product-details-${width}.png`,
      });
      await page
        .getByLabel("Item 1 device 1 IMEI 1", { exact: true })
        .scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `artifacts/purchase-device-details-${width}.png`,
      });
      for (const [n, section] of (
        await page.locator(".purchase-main > .card").all()
      ).entries()) {
        await section.getByRole("heading").first().scrollIntoViewIfNeeded();
        await page.screenshot({
          path: `artifacts/purchase-section-${n + 1}-${width}.png`,
        });
      }
    }
  }
});
