import { expect, test, type Page } from "@playwright/test";

const storageKey = "brother-telecom-demo-v1";
async function workspace(page: Page) {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    storageKey,
  );
}
async function enter(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await page.goto("/inventory/purchases/new");
  await expect(
    page.getByRole("heading", { name: "New purchase", exact: true }),
  ).toBeVisible();
}
async function inlineProduct(page: Page, item = 1) {
  await page
    .getByRole("button", { name: "Enter new product details", exact: true })
    .nth(item - 1)
    .click();
  for (const [field, value] of [
    ["Brand", "Fairphone"],
    ["Model", "Fairphone 6"],
    ["Storage", "512 GB"],
    ["Color", "Forest Green"],
    ["Region", "EU"],
    ["RAM", "12 GB"],
  ]) {
    const input = page.getByRole("combobox", {
      name: `${field} for item ${item}`,
      exact: true,
    });
    await input.fill(value);
    await input.press("Escape");
  }
}
async function rateAndImeis(page: Page) {
  await page.getByLabel("Purchase rate for item 1", { exact: true }).fill("100000");
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
}
async function contained(page: Page) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth > innerWidth + 1,
    elements: [
      ...document.querySelectorAll<HTMLElement>(
        ".content,.content-inner,.card,.line-body,.inline-entry,.inline-entry-grid,.modal",
      ),
    ]
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className),
  }));
  expect(overflow).toEqual({ document: false, elements: [] });
}

test("typed supplier and product save together, recover from invalid IMEI and remain linked after refresh", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enter(page);
  const before = await workspace(page);
  const supplier = page.getByRole("combobox", {
    name: "Search active suppliers",
  });
  await supplier.fill("New Wholesale Partner");
  await supplier.press("Tab");
  await expect(supplier).toHaveValue("New Wholesale Partner");
  await expect(page.getByText("New supplier", { exact: true })).toBeVisible();
  await page.getByText("Additional details", { exact: true }).click();
  await page.getByLabel("Mobile number", { exact: true }).fill("01888999001");
  await page.getByLabel("Contact person", { exact: true }).fill("Fahim");
  await page
    .getByLabel("Address", { exact: true })
    .fill("Dhaka wholesale market");
  await inlineProduct(page);
  await page.getByLabel("Quantity for item 1", { exact: true }).fill("2");
  await rateAndImeis(page);
  await page
    .getByText("Paid at purchase", { exact: true })
    .locator("..")
    .getByRole("spinbutton")
    .fill("120000");
  await page.getByLabel("Item 1 device 1 IMEI 1", { exact: true }).fill("123");
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page.getByText(/must have 15 digits/)).toBeVisible();
  expect(await workspace(page)).toEqual(before);
  await expect(supplier).toHaveValue("New Wholesale Partner");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 6");
  await page
    .getByRole("button", { name: "Fill IMEI fields", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
  await expect(
    page.getByText("৳ 80,000", { exact: true }).first(),
  ).toBeVisible();
  const saved = await workspace(page);
  expect(saved.suppliers.length).toBe(before.suppliers.length + 1);
  expect(saved.brands.length).toBe(before.brands.length + 1);
  expect(saved.models.length).toBe(before.models.length + 1);
  expect(saved.variants.length).toBe(before.variants.length + 1);
  expect(saved.devices.length).toBe(before.devices.length + 2);
  expect(saved.purchases.length).toBe(before.purchases.length + 1);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /^PUR-/, level: 1 }),
  ).toBeVisible();
  expect(await workspace(page)).toEqual(saved);
  await page.goto("/suppliers");
  await page
    .getByPlaceholder("Search supplier, mobile or contact...")
    .fill("New Wholesale Partner");
  await expect(
    page.getByRole("link", { name: "New Wholesale Partner", exact: true }),
  ).toBeVisible();
  expect(saved.settings).toEqual(before.settings);
  await page.goto("/inventory");
  await page.getByLabel("All regions", { exact: true }).selectOption("EU");
  await page
    .getByLabel("All colors", { exact: true })
    .selectOption("Forest Green");
  await expect(
    page.getByRole("link", { name: "Fairphone 6", exact: true }),
  ).toBeVisible();
  const model = saved.models.find(
    (record: { name: string }) => record.name === "Fairphone 6",
  );
  await page.goto(`/products/${model.id}`);
  await page.getByRole("button", { name: /^Edit 512 GB/ }).click();
  await expect(
    page.getByRole("dialog").getByLabel("Select color", { exact: true }),
  ).toHaveValue("Forest Green");
  await expect(
    page
      .getByRole("dialog")
      .getByLabel("Select market / region", { exact: true }),
  ).toHaveValue("EU");
  await page.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.goto("/inventory/purchases/new");
  await page
    .getByRole("button", { name: "Enter new product details", exact: true })
    .click();
  await page.getByLabel("Color for item 1", { exact: true }).click();
  await page.getByRole("option", { name: "Forest Green", exact: true }).click();
  await expect(
    page.getByLabel("Color for item 1", { exact: true }),
  ).toHaveValue("Forest Green");
});

test("inline values survive all responsive widths, item removal and abandoning a draft", async ({
  page,
}) => {
  test.setTimeout(120000);
  await enter(page);
  const before = await workspace(page);
  await page
    .getByRole("combobox", { name: "Search active suppliers" })
    .fill("Responsive Supply Partner");
  await page
    .getByRole("button", { name: "Add product line", exact: true })
    .click();
  await inlineProduct(page, 2);
  await page.getByLabel("Purchase rate for item 2", { exact: true }).fill("100000");
  await page
    .getByRole("button", { name: "Remove purchase item 1", exact: true })
    .click();
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 6");
  await page.getByText("Additional product details", { exact: true }).click();
  await page
    .getByLabel("Model code for item 1", { exact: true })
    .fill("FP6-EU");
  await page
    .getByLabel("Additional attributes for item 1", { exact: true })
    .fill("Connectivity: 5G; warranty handled by distributor.");
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
    await expect(
      page.getByLabel("Model for item 1", { exact: true }),
    ).toHaveValue("Fairphone 6");
    await expect(
      page.getByLabel("Model code for item 1", { exact: true }),
    ).toHaveValue("FP6-EU");
    await contained(page);
    await page.getByLabel("Storage for item 1", { exact: true }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await page
      .getByLabel("Storage for item 1", { exact: true })
      .press("Escape");
    if ([390, 1280].includes(width)) {
      await page.locator(".line-body").scrollIntoViewIfNeeded();
      await page.screenshot({
        path: `artifacts/purchase-inline-${width}.png`,
        fullPage: true,
      });
    }
  }
  expect(await workspace(page)).toEqual(before);
  await page.goto("/inventory");
  await page.goto("/inventory/purchases/new");
  await expect(
    page.getByLabel("Search active suppliers", { exact: true }),
  ).toHaveValue("");
  expect(await workspace(page)).toEqual(before);
});

test("new product search action and keyboard selection reuse existing values and warn about supplier duplicates", async ({
  page,
}) => {
  await enter(page);
  const before = await workspace(page);
  const supplier = page.getByLabel("Search active suppliers", { exact: true });
  await supplier.fill("  dhaka mobile house  ");
  await supplier.press("Escape");
  await expect(supplier).toHaveValue("Dhaka Mobile House");
  await expect(page.getByText("New supplier", { exact: true })).toHaveCount(0);
  await supplier.fill("Different Supplier");
  await supplier.press("Escape");
  await page.getByText("Additional details", { exact: true }).click();
  await page
    .getByLabel("Mobile number", { exact: true })
    .fill(before.suppliers[0].phone);
  await expect(page.locator(".inline-entry-warning")).toContainText(
    "matches another supplier",
  );
  await expect(
    page.getByRole("button", { name: "Save purchase", exact: true }),
  ).toBeDisabled();
  const search = page.getByLabel("Search model, storage, color or region", {
    exact: true,
  });
  await search.fill("Fairphone 6");
  await search.press("Enter");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 6");
  await page.getByLabel("Brand for item 1", { exact: true }).fill("Fairphone");
  await page.getByLabel("Quantity for item 1", { exact: true }).click();
  await page.getByLabel("Brand for item 1", { exact: true }).click();
  await page.getByLabel("Brand for item 1", { exact: true }).press("Enter");
  await expect(
    page.getByLabel("Brand for item 1", { exact: true }),
  ).toHaveValue("Fairphone");
  await page.getByLabel("Brand for item 1", { exact: true }).fill("App");
  await page.getByRole("option", { name: "Apple", exact: true }).click();
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 6");
  await page.getByLabel("Model for item 1", { exact: true }).click();
  await page.getByLabel("Model for item 1", { exact: true }).fill("");
  await expect(
    page.getByRole("option", { name: "iPhone 17 Pro", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("option", { name: "Galaxy S25 Ultra", exact: true }),
  ).toHaveCount(0);
  await page
    .getByLabel("Model for item 1", { exact: true })
    .fill("iPhone 17 Pro");
  await page.getByLabel("Model for item 1", { exact: true }).press("Enter");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("iPhone 17 Pro");
});

test("storage failure preserves the original records and editable inline draft", async ({
  page,
}) => {
  await enter(page);
  await page
    .getByLabel("Search active suppliers", { exact: true })
    .fill("Unsaved Supply Partner");
  await inlineProduct(page);
  await rateAndImeis(page);
  const raw = await page.evaluate(
    (key) => localStorage.getItem(key),
    storageKey,
  );
  await page.evaluate((key) => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      setItem.call(this, name, value);
    };
  }, storageKey);
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page.getByText(/No changes were committed/)).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), storageKey),
  ).toBe(raw);
  await expect(
    page.getByLabel("Search active suppliers", { exact: true }),
  ).toHaveValue("Unsaved Supply Partner");
  await expect(
    page.getByLabel("Model for item 1", { exact: true }),
  ).toHaveValue("Fairphone 6");
  await expect(
    page.getByRole("button", { name: "Save purchase", exact: true }),
  ).toBeEnabled();
});

test("retained supplier and product dialogs select their saved records on the invoking item", async ({
  page,
}) => {
  await enter(page);
  await page
    .getByRole("button", { name: "+ Create supplier", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Supplier / business name *", { exact: true })
    .fill("Dialog Supply Partner");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByLabel("Search active suppliers", { exact: true }),
  ).toHaveValue("Dialog Supply Partner");
  await page
    .getByRole("button", { name: "Add product line", exact: true })
    .click();
  const first = page.locator(".purchase-line").first();
  await first.getByRole("button", { name: "+ Model", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("Select brand", { exact: true })
    .selectOption({ label: "Apple" });
  await dialog
    .getByLabel("Model name *", { exact: true })
    .fill("iPhone Special Edition");
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("heading", { name: "New product variant", exact: true }),
  ).toBeVisible();
  const records = await workspace(page);
  const model = records.models.find(
    (record: { name: string }) => record.name === "iPhone Special Edition",
  );
  await expect(
    dialog.getByLabel("Select product model", { exact: true }),
  ).toHaveValue(model.id);
  for (const [field, value] of [
    ["Storage", "256 GB"],
    ["Color", "Silver"],
    ["Market / region", "Global"],
  ]) {
    await dialog
      .getByLabel(`Select ${field.toLowerCase()}`, { exact: true })
      .selectOption({ label: value });
  }
  await dialog
    .getByRole("button", { name: "Save changes", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    first.getByLabel("Search model, storage, color or region", { exact: true }),
  ).toHaveValue(/iPhone Special Edition/);
  await expect(
    page
      .locator(".purchase-line")
      .nth(1)
      .getByLabel("Search model, storage, color or region", { exact: true }),
  ).toHaveValue("");
});

test("purchase-enabled staff can select existing stock definitions without inline creation controls", async ({
  page,
}) => {
  await enter(page);
  await page.evaluate((key) => {
    const snapshot = JSON.parse(localStorage.getItem(key)!);
    snapshot.data.users
      .find((user: { id: string }) => user.id === "staff")
      .permissions.push("purchase");
    snapshot.userId = "staff";
    localStorage.setItem(key, JSON.stringify(snapshot));
  }, storageKey);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "New purchase", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Enter new product details",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Create supplier/ }),
  ).toHaveCount(0);
  await page
    .getByLabel("Search active suppliers", { exact: true })
    .fill("Dhaka");
  await page
    .getByRole("option", { name: "Dhaka Mobile House", exact: true })
    .click();
  await page
    .getByLabel("Search model, storage, color or region", { exact: true })
    .fill("iPhone 17 Pro");
  await page.getByRole("option").filter({ hasText: "256 GB" }).first().click();
  await rateAndImeis(page);
  await page
    .getByRole("button", { name: "Save purchase", exact: true })
    .click();
  await expect(page).toHaveURL(/\/inventory\/purchases\/PUR-/);
});
