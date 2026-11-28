import { test, expect } from "../fixtures/browser";
import type { Page } from "@playwright/test";
import {
  enter,
  purchaseDraft,
  saleDraft,
  fits,
} from "../fixtures/transactions";

async function columns(page: Page) {
  await page
    .locator(".content")
    .evaluate((el) => el.scrollTo({ top: 0, behavior: "instant" }));
  const main = (await page.locator(".entry-details").boundingBox())!;
  const summary = (await page.locator(".summary-card").boundingBox())!;
  const width = await page
    .locator(".content-inner")
    .evaluate((el) => el.clientWidth);
  const compact = await page.evaluate(
    () =>
      matchMedia(
        "(min-width: 1024px) and (max-width: 1920px), (min-width: 1921px) and (max-height: 900px)",
      ).matches,
  );
  if (width >= (compact ? 900 : 960)) {
    expect(summary.x).toBeGreaterThan(main.x + main.width);
    expect(summary.width).toBeCloseTo(compact ? 280 : 310, 0);
    expect(summary.y).toBeCloseTo(main.y, 0);
    await expect(page.locator(".summary-card")).toHaveCSS("position", "sticky");
  } else {
    expect(summary.y).toBeGreaterThanOrEqual(main.y + main.height);
    await expect(page.locator(".summary-card")).toHaveCSS("position", "static");
  }
  await fits(page);
}

for (const viewport of [
  { width: 320, height: 740 },
  { width: 390, height: 844 },
  { width: 768, height: 900 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 800 },
  { width: 2560, height: 1440 },
]) {
  test(`entry columns adapt at ${viewport.width} x ${viewport.height}`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await enter(page);
    await purchaseDraft(page, 2);
    await page.locator(".content").evaluate((el) => (el.scrollTop = 0));
    await columns(page);
    await expect(page.locator(".entry-checkout")).toContainText("2 phones");
    await expect(page.getByLabel("Purchase rate for phone 2")).toHaveValue(
      "10000",
    );
    if (viewport.width === 1366)
      await page.screenshot({ path: "artifacts/laptop-purchase-1366.png" });
    await page.goto("/sales/new");
    await columns(page);
    if ([1024, 1366].includes(viewport.width)) {
      await expect(page.locator(".topbar")).toHaveCSS("min-height", "48px");
      await page
        .getByRole("button", { name: "Toggle navigation", exact: true })
        .click();
      await columns(page);
    }
  });
}

test("laptop sale summary remains usable while scrolling and on short screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enter(page);
  await saleDraft(page);
  await page.locator(".content").evaluate((el) => (el.scrollTop = 0));
  await columns(page);
  await page.screenshot({ path: "artifacts/laptop-sale-1366.png" });
  await page.getByLabel("Discount amount", { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Preview invoice", exact: true }),
  ).toBeFocused();
  await page.getByRole("button", { name: "Add phone", exact: true }).click();
  await page.locator(".content").evaluate((el) => (el.scrollTop = 250));
  await expect(
    page.getByRole("button", { name: "Preview invoice", exact: true }),
  ).toBeInViewport();
  await page.setViewportSize({ width: 1366, height: 360 });
  await expect(page.locator(".summary-card")).toHaveCSS("position", "static");
  await page
    .getByRole("button", { name: "Preview invoice", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(
    page.getByRole("button", { name: "Preview invoice", exact: true }),
  ).toBeInViewport();
  await fits(page);
});

test("laptop components use compact dimensions and dashboard metrics share a row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await enter(page);
  await expect(page.locator("body")).toHaveCSS("font-size", "12px");
  await expect(page.locator(".sidebar")).toHaveCSS("width", "224px");
  await expect(page.locator(".topbar")).toHaveCSS("height", "48px");
  await expect(page.locator(".page-head h1")).toHaveCSS("font-size", "16px");
  const stats = await page
    .locator(".stats-grid .stat")
    .evaluateAll((cards) => cards.map((el) => el.getBoundingClientRect().top));
  expect(stats).toHaveLength(5);
  expect(new Set(stats).size).toBe(1);
  await page.screenshot({ path: "artifacts/dense-dashboard-1366.png" });
  await purchaseDraft(page);
  await expect(page.getByLabel("Mobile number", { exact: true })).toHaveCSS(
    "height",
    "30px",
  );
  await expect(
    page.getByRole("button", { name: "Save purchase", exact: true }),
  ).toHaveCSS("min-height", "28px");
  await page
    .locator(".content")
    .evaluate((el) => el.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "artifacts/dense-purchase-1366.png" });
  await fits(page);
});
