import { test, expect } from "@playwright/test";
import {
  enter,
  savePurchase,
  saleDraft,
  state,
  confirmSale,
  fits,
} from "../fixtures/transactions";
import { selectOption } from "../fixtures/select";
for (const method of ["Cash", "Bank transfer", "Mobile wallet"])
  test(`checkout receives the entire discounted total by ${method}`, async ({
    page,
  }) => {
    await enter(page);
    await savePurchase(page, 2);
    const before = await state(page);
    await saleDraft(
      page,
      before.devices.map((d) => d.id),
    );
    await page.getByLabel("Discount amount", { exact: true }).fill("1000.01");
    await selectOption(
      page.getByRole("combobox", { name: "Payment method", exact: true }),
      method,
    );
    await expect(
      page.getByLabel("Transaction ID", { exact: true }),
    ).toHaveCount(0);
    await confirmSale(page);
    const after = await state(page);
    const sale = after.sales[0];
    expect(sale.total).toBe(2899999);
    expect(sale.received).toBe(sale.total);
    expect(sale.method).toBe(method);
    expect(sale.lines.reduce((sum, line) => sum + line.discount, 0)).toBe(
      100001,
    );
    expect(after.devices.every((d) => d.status === "Sold")).toBe(true);
    await page.goto("/customers");
    await expect(
      page.getByRole("link", { name: "Client Customer", exact: true }),
    ).toBeVisible();
  });
for (const width of [320, 390, 768, 1280])
  test(`sale has three boxes and fits at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await enter(page);
    await savePurchase(page);
    await saleDraft(page);
    expect(
      await page
        .locator(".transaction-entry .section-heading h2")
        .allTextContents(),
    ).toEqual(["Customer details", "Mobile details", "Payment method"]);
    await fits(page);
    await page.screenshot({
      path: `artifacts/sale-redesign-${width}.png`,
      fullPage: true,
    });
  });
test("changing brand retains IMEI with a recoverable mismatch and price starts blank", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  const data = await state(page);
  await page.goto(`/sales/new/${data.devices[0].id}`);
  await expect(
    page.getByLabel("Price for phone 1", { exact: true }),
  ).toHaveValue("");
  await selectOption(
    page.getByRole("combobox", { name: "Brand for phone 1", exact: true }),
    { label: "Brand for phone 1" },
  );
  await expect(
    page.getByRole("combobox", { name: "Model for phone 1", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Preview invoice", exact: true }),
  ).toBeDisabled();
  const imei = page.getByRole("combobox", {
    name: "IMEI for phone 1",
    exact: true,
  });
  await expect(imei).toHaveValue(data.devices[0].imei1);
  await expect(imei).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Restore details from IMEI" }).click();
  await expect(imei).not.toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByRole("combobox", { name: "Model for phone 1", exact: true }),
  ).toBeEnabled();
});
