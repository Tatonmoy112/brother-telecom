import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import ExcelJS from "exceljs";
import { createSeed } from "../fixtures/seed";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { branding } from "../../src/lib/branding";

async function workspace(page: Page) {
  const state = createSeed("2026-11-27");
  state.settings.name = "Saved Branch Business";
  state.settings.logo = "data:image/png;base64,legacy-upload";
  await page.clock.setFixedTime(new Date("2026-11-27T06:00:00Z"));
  await page.addInitScript(
    ({ key, state }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(
          key,
          JSON.stringify({ data: state, userId: "owner" }),
        );
    },
    { key: WORKSPACE_STORAGE, state },
  );
  return state;
}

test("login and browser metadata use official artwork at mobile and desktop widths", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveTitle(`${branding.name} | Shop Management`);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    const logo = page.locator(".login-story .official-logo");
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute("src", branding.logo.src);
    const box = (await logo.boundingBox())!;
    expect(box.width).toBeCloseTo(180, 0);
    expect(box.width / box.height).toBeCloseTo(
      branding.logo.width / branding.logo.height,
      2,
    );
    const panel = page.locator(".login-story > .brand");
    await expect(panel).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    await expect(panel).toHaveCSS("padding", "0px");
    await expect(panel).toHaveCSS("border-radius", "0px");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    if ([390, 1440].includes(width))
      await page.screenshot({
        path: `artifacts/branding-login-${width}.png`,
        fullPage: true,
      });
  }
  await expect(page.locator('meta[name="application-name"]')).toHaveAttribute(
    "content",
    branding.name,
  );
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute(
    "href",
    "/favicon.ico",
  );
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/apple-touch-icon.png",
  );
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest.name).toBe(branding.name);
  expect(manifest.display).toBe("browser");
  for (const url of [
    branding.logo.src,
    branding.mark.src,
    "/favicon.ico",
    "/apple-touch-icon.png",
    ...manifest.icons.map((icon: { src: string }) => icon.src),
  ])
    expect((await page.request.get(url)).ok(), url).toBe(true);
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await page.goto("/settings");
  await expect(page.getByLabel("Business name *", { exact: true })).toHaveValue(
    branding.name,
  );
});

test("navigation and settings keep official logos proportional and preserve saved business details", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await workspace(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/settings");
  await expect(page.locator(".settings-logo")).toBeVisible();
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    WORKSPACE_STORAGE,
  );
  await expect(page.getByLabel("Business name *", { exact: true })).toHaveValue(
    "Saved Branch Business",
  );
  await expect(page.getByLabel("Upload shop logo")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove logo" })).toHaveCount(
    0,
  );
  expect(
    (await page.locator(".settings-logo").boundingBox())!.width,
  ).toBeLessThanOrEqual(200);
  for (const width of [320, 390, 820, 1024, 1366, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 1000 });
    const toggle = page.getByRole("button", {
      name: "Toggle navigation",
      exact: true,
    });
    if (width < 1024) {
      await expect(page.locator(".mobile-topbar-logo")).toBeVisible();
      expect(
        (await page.locator(".mobile-topbar-logo").boundingBox())!.width,
      ).toBe(24);
      await toggle.click();
      await expect(
        page.getByRole("dialog", { name: "Workspace navigation" }),
      ).toBeVisible();
      await expect(page.locator(".sidebar")).toHaveCSS(
        "transform",
        "matrix(1, 0, 0, 1, 0, 0)",
      );
    }
    const logo = page.locator(".sidebar > .brand .official-logo");
    await expect(logo).toHaveAttribute("src", branding.logo.src);
    const box = (await logo.boundingBox())!;
    expect(box.width).toBeCloseTo(110, 0);
    const header = page.locator(".sidebar > .brand-full");
    const headerBox = (await header.boundingBox())!;
    expect(headerBox.height).toBe(80);
    expect(box.x + box.width / 2).toBeCloseTo(
      headerBox.x + headerBox.width / 2,
      0,
    );
    expect(
      Math.abs(box.y + box.height / 2 - headerBox.y - headerBox.height / 2),
    ).toBeLessThanOrEqual(1);
    await expect(header).toHaveCSS("padding", "8px");
    await expect(header).toHaveCSS("border-bottom-width", "1px");
    expect(box.width / box.height).toBeCloseTo(
      branding.logo.width / branding.logo.height,
      2,
    );
    if (width < 1024) {
      const sidebar = (await page.locator(".sidebar").boundingBox())!;
      const close = (await page
        .getByRole("button", { name: "Close navigation", exact: true })
        .boundingBox())!;
      expect(close.y - sidebar.y).toBeCloseTo(16, 0);
      await expect(
        page.getByRole("button", { name: "Close navigation", exact: true }),
      ).toHaveCSS("right", "12px");
      expect(close.x).toBeGreaterThan(box.x + box.width);
    }
    if ([390, 1440, 2560].includes(width))
      await page.screenshot({
        path: `artifacts/branding-workspace-${width}.png`,
      });
    if (width < 1024) {
      await page.keyboard.press("Escape");
      if (width === 390)
        await page.screenshot({ path: "artifacts/branding-mobile-header.png" });
    } else {
      await toggle.click();
      await expect(logo).toHaveAttribute("src", branding.mark.src);
      const compact = (await logo.boundingBox())!;
      expect(compact.width).toBe(28);
      expect(compact.height).toBe(28);
      if (width === 1440)
        await page.screenshot({ path: "artifacts/branding-collapsed.png" });
      await toggle.click();
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  }
  // A desktop collapse flag must not shrink the full logo when switching to a drawer.
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 1000 });
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  await expect(
    page.locator(".sidebar > .brand-full .official-logo"),
  ).toHaveAttribute("src", branding.logo.src);
  expect(
    (await page.locator(".sidebar > .brand-full .official-logo").boundingBox())!
      .width,
  ).toBeCloseTo(110, 0);
  await expect(page.locator(".sidebar > .brand-full")).toHaveCSS(
    "height",
    "80px",
  );
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(
    page.locator(".sidebar > .brand-compact .official-logo"),
  ).toHaveAttribute("src", branding.mark.src);
  await page
    .getByRole("button", { name: "Toggle navigation", exact: true })
    .click();
  await expect(page.locator(".footer .official-mark")).toHaveAttribute(
    "src",
    branding.mark.src,
  );
  await page.reload();
  await expect(page.getByLabel("Business name *", { exact: true })).toHaveValue(
    "Saved Branch Business",
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), WORKSPACE_STORAGE),
  ).toBe(before);
});

test("Excel branding leaves every CSV column and value intact and print headers avoid invoice duplication", async ({
  page,
}) => {
  const state = await workspace(page);
  await page.goto("/reports/stock-summary");
  await expect(
    page.getByRole("button", { name: "Excel", exact: true }),
  ).toBeVisible();
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    WORKSPACE_STORAGE,
  );
  const csvEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV", exact: true }).click();
  const csvBytes = await readFile((await (await csvEvent).path())!);
  const csvBook = new ExcelJS.Workbook();
  const csvSheet = await csvBook.csv.read(Readable.from([csvBytes]), {
    map: (value: string) => value,
  });
  const excelEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Excel", exact: true }).click();
  const excelBytes = await readFile((await (await excelEvent).path())!);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(excelBytes).buffer);
  const sheet = book.getWorksheet("Report")!;
  expect(sheet.getCell("B1").value).toContain(branding.name);
  expect(sheet.getImages()).toHaveLength(1);
  expect(book.getImage(Number(sheet.getImages()[0].imageId)).extension).toBe(
    "png",
  );
  expect(sheet.views[0]).toMatchObject({ state: "frozen", ySplit: 2 });
  expect(sheet.rowCount).toBe(csvSheet.rowCount + 1);
  expect(csvSheet.getCell("A1").value).toBe("Model / variant");
  for (let i = 1; i <= csvSheet.rowCount; i++) {
    const values = (row: ExcelJS.Row) =>
      (row.values as ExcelJS.CellValue[]).slice(1).map(String);
    expect(values(sheet.getRow(i + 1))).toEqual(values(csvSheet.getRow(i)));
  }
  expect(csvSheet.rowCount - 1).toBe(
    state.devices.filter((device) =>
      ["In Stock", "Quarantined"].includes(device.status),
    ).length,
  );
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".print-brand-header")).toBeVisible();
  await expect(page.locator(".print-brand-header")).toContainText(
    "Saved Branch Business",
  );
  await page.screenshot({
    path: "artifacts/branding-report-print.png",
    fullPage: true,
  });
  await page.goto(`/inventory/purchases/${state.purchases[0].id}`);
  await expect(page.locator(".print-brand-header")).toBeVisible();
  await page.goto(`/sales/${state.sales[0].id}/invoice`);
  await expect(page.locator(".invoice .official-logo")).toBeVisible();
  await expect(page.locator(".print-brand-header")).toBeHidden();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), WORKSPACE_STORAGE),
  ).toBe(before);
});
