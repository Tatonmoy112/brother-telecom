import { test, expect, type Page } from "@playwright/test";
import { saleStock } from "../fixtures/sale-stock";
import { selectOption, switchAccount } from "../fixtures/select";
import { chooseImei, confirmSale, fits, state } from "../fixtures/transactions";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { validImei } from "../../src/domain/engine";

async function openSale(page: Page, data = saleStock()) {
  await page.addInitScript(
    ({ key, data }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ data, userId: "owner" }));
    },
    { key: WORKSPACE_STORAGE, data },
  );
  await page.goto("/sales/new");
  await expect(
    page.getByRole("heading", { name: "New sale", exact: true }),
  ).toBeVisible();
  return data;
}
const control = (page: Page, field: string, row = 1) =>
  page.getByRole("combobox", {
    name: `${field} for phone ${row}`,
    exact: true,
  });
const preview = (page: Page) =>
  page.getByRole("button", { name: "Preview invoice", exact: true });
const price = (page: Page, row = 1) =>
  page.getByLabel(`Price for phone ${row}`, { exact: true });
async function expectDetails(
  page: Page,
  values = ["Test Brand", "Test Phone", "256 GB", "8 GB", "Black"],
  row = 1,
) {
  for (const [index, field] of [
    "Brand",
    "Model",
    "ROM",
    "RAM",
    "Color",
  ].entries()) {
    await expect(control(page, field, row)).toHaveText(values[index]);
  }
}

test("IMEI is first, searchable immediately, and autofills identity while price stays manual", async ({
  page,
}) => {
  const data = await openSale(page);
  await expect(
    page.locator(".phone-entry").getByRole("combobox").first(),
  ).toHaveAccessibleName("IMEI for phone 1");
  await expect(control(page, "IMEI")).toBeEnabled();
  await expect(preview(page)).toBeDisabled();
  const search = control(page, "IMEI");
  await search.fill(data.devices[0].imei1);
  await search.press("Enter");
  await expect(control(page, "IMEI")).toBeFocused();
  await expectDetails(page);
  await expect(price(page)).toHaveValue("");
  await price(page).fill("16000");
  await chooseImei(page, data.devices.at(-1)!.imei1);
  await expectDetails(page, [
    "Other Brand",
    "Other Phone",
    "128 GB",
    "Not specified",
    "White",
  ]);
  await expect(price(page)).toHaveValue("16000");
});

test("direct IMEI typing filters suggestions by substring without selecting a device", async ({
  page,
}) => {
  const data = await openSale(page);
  const input = control(page, "IMEI");
  await expect(input).toHaveAttribute("inputmode", "numeric");
  await input.focus();
  await expect(page.getByRole("option")).toHaveText(
    data.devices.map((device) => device.imei1),
  );
  const fragment = data.devices[2].imei1.slice(9, 14);
  await input.fill(fragment);
  await expect(page.getByRole("option")).toHaveText(
    data.devices
      .filter((device) => device.imei1.includes(fragment))
      .map((device) => device.imei1),
  );
  await expect(preview(page)).toBeDisabled();
  await input.fill(data.devices[2].imei1);
  await expect(page.getByRole("option")).toHaveCount(1);
  await expect(control(page, "Brand")).toHaveText("Brand for phone 1");
  await expect(preview(page)).toBeDisabled();
  await input.press("Enter");
  await expectDetails(page, [
    "Test Brand",
    "Test Phone",
    "256 GB",
    "8 GB",
    "Blue",
  ]);
  await expect(input).toHaveValue(data.devices[2].imei1);
  expect(await state(page)).toEqual(data);
});

test("editing a selected IMEI retains draft values and requires another committed suggestion", async ({
  page,
}) => {
  const data = await openSale(page);
  await chooseImei(page, data.devices[0].imei1);
  await price(page).fill("16000");
  const input = control(page, "IMEI");
  const fragment = data.devices.at(-1)!.imei1.slice(9, 14);
  await input.fill(fragment);
  await expect(preview(page)).toBeDisabled();
  await expectDetails(page);
  await expect(price(page)).toHaveValue("16000");
  await input.press("Escape");
  await expect(input).toHaveAttribute("aria-expanded", "false");
  await input.press("Tab");
  await expect(control(page, "Brand")).toBeFocused();
  await expect(input).toHaveValue(fragment);
  await input.focus();
  await expect(page.getByRole("option")).toHaveText([
    data.devices.at(-1)!.imei1,
  ]);
  await input.press("Enter");
  await expectDetails(page, [
    "Other Brand",
    "Other Phone",
    "128 GB",
    "Not specified",
    "White",
  ]);
  await expect(price(page)).toHaveValue("16000");
  await expect(preview(page)).toBeEnabled();
});

test("complete IMEI entry retains leading zeroes and arrow keys select a suggestion", async ({
  page,
}) => {
  const data = saleStock();
  const base = `0${data.devices[0].imei1.slice(1, 14)}`;
  data.devices[0].imei1 = Array.from(
    { length: 10 },
    (_, digit) => base + digit,
  ).find(validImei)!;
  await openSale(page, data);
  const input = control(page, "IMEI");
  await input.fill(data.devices[0].imei1);
  await expect(input).toHaveValue(data.devices[0].imei1);
  await expect(page.getByRole("option")).toHaveText([data.devices[0].imei1]);
  await input.press("Enter");
  await expectDetails(page);
  await input.fill("");
  await expect(page.getByRole("option")).toHaveCount(4);
  await input.press("ArrowDown");
  await input.press("Enter");
  await expect(input).toHaveValue(data.devices[1].imei1);
  await expectDetails(page);
});

test("unmatched IMEI text cannot create inventory or submit a sale", async ({
  page,
}) => {
  const data = await openSale(page);
  const input = control(page, "IMEI");
  await input.fill("999999999999999");
  await expect(page.getByRole("option")).toHaveCount(0);
  await input.press("Enter");
  await expect(preview(page)).toBeDisabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator("form.transaction-entry")
    .evaluate((form) =>
      form.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      ),
    );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await state(page)).toEqual(data);
});

for (const field of ["Brand", "Model", "ROM", "RAM", "Color"]) {
  test(`changing ${field} retains IMEI, blocks submission, and can restore`, async ({
    page,
  }) => {
    const data = await openSale(page);
    await chooseImei(page, data.devices[0].imei1);
    await price(page).fill("16000");
    await selectOption(control(page, field), { label: `${field} for phone 1` });
    await expect(control(page, "IMEI")).toHaveValue(data.devices[0].imei1);
    await expect(control(page, "IMEI")).toHaveAttribute("aria-invalid", "true");
    await expect(control(page, "IMEI")).toHaveAccessibleDescription(
      /does not match/,
    );
    await expect(preview(page)).toBeDisabled();
    await page
      .locator("form.transaction-entry")
      .evaluate((form) =>
        form.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        ),
      );
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(
      page.getByRole("alert").filter({ hasText: "This IMEI does not match" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Restore details from IMEI", exact: true })
      .click();
    await expect(control(page, "IMEI")).not.toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expectDetails(page);
    await expect(price(page)).toHaveValue("16000");
    await expect(preview(page)).toBeEnabled();
    expect(await state(page)).toEqual(data);
  });
}

test("another IMEI fixes an actual color mismatch; clearing IMEI keeps product selections", async ({
  page,
}) => {
  const data = await openSale(page);
  await chooseImei(page, data.devices[0].imei1);
  await selectOption(control(page, "Color"), "Blue");
  await expect(control(page, "IMEI")).toHaveAttribute("aria-invalid", "true");
  await chooseImei(page, data.devices[2].imei1);
  await expectDetails(page, [
    "Test Brand",
    "Test Phone",
    "256 GB",
    "8 GB",
    "Blue",
  ]);
  await expect(control(page, "IMEI")).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await control(page, "IMEI").fill("");
  await expectDetails(page, [
    "Test Brand",
    "Test Phone",
    "256 GB",
    "8 GB",
    "Blue",
  ]);
  await expect(preview(page)).toBeDisabled();
});

test("multiple rows exclude used IMEIs, autofill independently, and release removed selections", async ({
  page,
}) => {
  const data = await openSale(page);
  await chooseImei(page, data.devices[0].imei1);
  await page.getByRole("button", { name: "Add phone", exact: true }).click();
  await control(page, "IMEI", 2).click();
  await expect(
    page.getByRole("option", { name: data.devices[0].imei1, exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await chooseImei(page, data.devices.at(-1)!.imei1, 2);
  await expect(control(page, "IMEI")).toHaveValue(data.devices[0].imei1);
  await expect(control(page, "IMEI", 2)).toHaveValue(
    data.devices.at(-1)!.imei1,
  );
  await expectDetails(page);
  await expectDetails(
    page,
    ["Other Brand", "Other Phone", "128 GB", "Not specified", "White"],
    2,
  );
  await page
    .getByRole("button", { name: "Remove phone 2", exact: true })
    .click();
  await chooseImei(page, data.devices.at(-1)!.imei1);
  await expectDetails(page, [
    "Other Brand",
    "Other Phone",
    "128 GB",
    "Not specified",
    "White",
  ]);
});

for (const role of ["owner", "staff"] as const) {
  test(`unsuccessful IMEI search gives ${role} appropriate purchase guidance`, async ({
    page,
  }) => {
    await openSale(page);
    if (role === "staff") await switchAccount(page, "staff");
    await control(page, "IMEI").fill("999999999999999");
    await expect(
      page.getByRole("status").filter({ hasText: "No available phone found" }),
    ).toBeVisible();
    if (role === "owner") {
      await expect(
        page.getByRole("link", { name: "Record a purchase", exact: true }),
      ).toHaveAttribute("href", "/inventory/purchases/new");
      await control(page, "IMEI").press("Tab");
      await expect(
        page.getByRole("link", { name: "Record a purchase", exact: true }),
      ).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(control(page, "IMEI")).toBeFocused();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/inventory\/purchases\/new$/);
    } else {
      await expect(
        page.getByText(
          "Ask the Owner to record the purchase or check stock availability.",
          { exact: false },
        ),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Record a purchase", exact: true }),
      ).toHaveCount(0);
    }
  });
}

test("stock changes from another tab retain selected IMEI and show availability error", async ({
  page,
}) => {
  const data = await openSale(page);
  await chooseImei(page, data.devices[0].imei1);
  const other = await page.context().newPage();
  await other.goto("/sales/new");
  await other.evaluate((key) => {
    const snapshot = JSON.parse(localStorage.getItem(key)!);
    snapshot.data.devices[0].status = "Quarantined";
    localStorage.setItem(key, JSON.stringify(snapshot));
  }, WORKSPACE_STORAGE);
  await expect(control(page, "IMEI")).toHaveValue(data.devices[0].imei1);
  await expect(control(page, "IMEI")).toHaveAccessibleDescription(
    /no longer available/,
  );
  await expect(preview(page)).toBeDisabled();
  await chooseImei(page, data.devices[1].imei1);
  await expect(control(page, "IMEI")).not.toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await other.close();
});

test("IMEI-first checkout uses the saved device on preview and invoice", async ({
  page,
}) => {
  const data = await openSale(page);
  await chooseImei(page, data.devices[0].imei1);
  await page
    .getByRole("combobox", { name: "Customer name", exact: true })
    .fill("IMEI Customer");
  await page.getByLabel("Customer number", { exact: true }).fill("01811223344");
  await page.getByLabel("Customer address", { exact: true }).fill("Dhaka");
  await price(page).fill("16000");
  await preview(page).click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByText(`IMEI: ${data.devices[0].imei1}`, { exact: true }),
  ).toBeVisible();
  await dialog
    .getByRole("button", { name: "Back to edit", exact: true })
    .click();
  await confirmSale(page);
  await expect(
    page.getByText(`IMEI: ${data.devices[0].imei1}`, { exact: true }),
  ).toBeVisible();
  const after = await state(page);
  expect(after.sales[0].lines[0].deviceId).toBe(data.devices[0].id);
  expect(after.devices[0].status).toBe("Sold");
});

for (const width of [320, 390, 768, 1280]) {
  test(`IMEI mismatch and recovery fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = await openSale(page);
    await chooseImei(page, data.devices[0].imei1);
    await selectOption(control(page, "Brand"), { label: "Brand for phone 1" });
    await fits(page);
    if (width === 390 || width === 1280) {
      await page.screenshot({
        path: `artifacts/sale-imei-mismatch-${width}.png`,
        fullPage: true,
      });
    }
    await expect(
      page.getByRole("button", {
        name: "Restore details from IMEI",
        exact: true,
      }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Restore details from IMEI", exact: true })
      .click();
    await fits(page);
  });
}
