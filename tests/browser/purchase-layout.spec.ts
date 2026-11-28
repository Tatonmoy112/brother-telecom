import { test, expect } from "@playwright/test";
import { enter, purchaseDraft, fits } from "../fixtures/transactions";
for (const width of [320, 390, 768, 1280])
  test(`purchase has exactly two boxes and fits at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await enter(page);
    await purchaseDraft(page, 2);
    expect(
      await page
        .locator(".transaction-entry .section-heading h2")
        .allTextContents(),
    ).toEqual(["Supplier details", "Mobile details"]);
    await expect(
      page.getByText("Paid in Cash", { exact: false }),
    ).toBeVisible();
    await fits(page);
    await expect(
      page.getByLabel("Contact person", { exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByLabel("Paid at purchase", { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: `artifacts/purchase-redesign-${width}.png`,
      fullPage: true,
    });
  });
