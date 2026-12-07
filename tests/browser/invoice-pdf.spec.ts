import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createSeed } from "../fixtures/seed";
import { transact } from "../../src/domain/engine";
import type { DemoState, Command } from "../../src/domain/types";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import { branding } from "../../src/lib/branding";

function invoiceState(kind: "paid" | "returned" | "cancelled" | "multipage") {
  let state = createSeed("2026-11-27");
  const count = kind === "multipage" ? 18 : 1;
  const devices = state.devices
    .filter((d) => d.status === "In Stock")
    .slice(0, count);
  const run = (command: Command) => {
    state = transact(state, "owner", command, crypto.randomUUID()).state;
  };
  const date = "2026-11-27";
  const total = count * 11000000;
  run({
    type: "saleEntry",
    newCustomer: {
      name: "Invoice Proof Customer",
      phone: "01900123456",
      email: "invoice@example.com",
      address: "Road 12, Dhanmondi, Dhaka",
      notes: "Private customer note",
    },
    input: {
      date,
      customer: "",
      phone: "",
      lines: devices.map((device) => ({
        deviceId: device.id,
        price: 11000000,
        discount: 0,
      })),
      received: total,
      tendered: total,
      method: "Cash",
      reference: "ORIGINAL-PROOF",
      paymentMode: "Full payment",
    },
  });
  const sale = state.sales.at(-1)!;
  if (kind === "returned")
    run({
      type: "customerReturn",
      saleId: sale.id,
      deviceId: devices[0].id,
      imei: devices[0].imei1,
      amount: 11000000,
      reason: "Returned phone",
      date,
      method: "Cash",
    });
  if (kind === "cancelled")
    run({
      type: "cancelSale",
      saleId: sale.id,
      reason: "Customer cancelled",
      date,
    });
  // Long invoice text is a frozen customer-facing snapshot, unrelated to live settings.
  const posted = state.sales.find((s) => s.id === sale.id)!;
  posted.invoice.name = "Brother Telecom";
  posted.invoice.address = "Level 4, Shopping Centre, Dhaka";
  posted.invoice.phone = "01700-000000";
  // Historical uploads remain in storage but cannot override official artwork.
  posted.invoice.logo =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAABQCAIAAAARP+ljAAAA1ElEQVR4nO3RAQkAIBDAwI9nFhMazxQijIMLMNisfQib7wU8ZXCcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEGxxkcZ3CcwXEXQga4G2bkm00AAAAASUVORK5CYII=";
  if (kind === "multipage")
    posted.lines.forEach((line, i) => {
      line.description += ` ? Extended specifications ${i + 1}, factory unlocked, international edition with official packaging and accessories`;
      line.warranty = "12 months service warranty with purchase invoice";
    });
  return { state, id: sale.id };
}
async function open(page: Page, state: DemoState, id: string) {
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
  await page.goto(`/sales/${id}/invoice`);
  await expect(page.locator(".invoice")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await page.route("**/__pdf-tests/pdf.mjs", (route) =>
    route.fulfill({
      path: resolve("node_modules/pdfjs-dist/build/pdf.mjs"),
      contentType: "text/javascript",
    }),
  );
  await page.route("**/__pdf-tests/pdf.worker.mjs", (route) =>
    route.fulfill({
      path: resolve("node_modules/pdfjs-dist/build/pdf.worker.mjs"),
      contentType: "text/javascript",
    }),
  );
}
async function readPdf(page: Page, bytes: number[], render = false) {
  return page.evaluate(
    async ({ bytes, render }) => {
      const pdfjs = await import(
        new URL("/__pdf-tests/pdf.mjs", location.origin).href
      );
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "/__pdf-tests/pdf.worker.mjs",
        location.origin,
      ).href;
      const loading = pdfjs.getDocument({ data: new Uint8Array(bytes) });
      const pdf = await loading.promise;
      const pages: string[][] = [];
      const logoCounts: number[] = [];
      const images: { page: number; data: string }[] = [];
      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const text = await page.getTextContent();
        const operators = await page.getOperatorList();
        logoCounts.push(
          operators.fnArray.filter(
            (op: number) => op === pdfjs.OPS.paintImageXObject,
          ).length,
        );
        pages.push(text.items.map((item: { str?: string }) => item.str ?? ""));
        if (render && (i === 1 || i === pdf.numPages)) {
          const viewport = page.getViewport({ scale: 1.25 });
          const canvas = document.createElement("canvas");
          canvas.id = `pdf-proof-${i}`;
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({
            canvasContext: canvas.getContext("2d"),
            canvas,
            viewport,
          }).promise;
          images.push({
            page: i,
            data: canvas.toDataURL("image/png").split(",")[1],
          });
        }
      }
      await loading.destroy();
      return { pages, count: pages.length, images, logoCounts };
    },
    { bytes, render },
  );
}
for (const kind of ["paid", "returned", "cancelled", "multipage"] as const) {
  test(`downloaded ${kind} invoice keeps selectable text, complete settlements and A4 layout`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    const { state, id } = invoiceState(kind);
    await page.setViewportSize({ width: 1440, height: 1600 });
    await open(page, state, id);
    const before = await page.evaluate(
      (key) => localStorage.getItem(key),
      WORKSPACE_STORAGE,
    );
    if (["paid", "multipage"].includes(kind))
      await page
        .locator(".invoice")
        .screenshot({ path: `artifacts/invoice-preview-${kind}.png` });
    const event = page.waitForEvent("download");
    await page
      .getByRole("button", { name: "Download PDF", exact: true })
      .click();
    const download = await event;
    expect(download.suggestedFilename()).toBe(`${id}.pdf`);
    const bytes = await readFile((await download.path())!);
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const result = await readPdf(
      page,
      [...bytes],
      ["paid", "multipage"].includes(kind),
    );
    const text = result.pages.flat().join(" ");
    expect(result.logoCounts.every((count) => count >= 1)).toBe(true);
    for (const value of [
      id,
      "Brother Telecom",
      "Invoice Proof Customer",
      "PRODUCT / SPECIFICATIONS",
      "Subtotal",
      "Grand total",
      "Paid",
      "Settlement as of",
    ])
      expect(text).toContain(value);
    for (const line of state.sales.find((sale) => sale.id === id)!.lines)
      expect(text).toContain(line.imei1);
    expect(text).not.toMatch(
      /Acquisition cost|Gross profit|Private customer note|Private collection note/,
    );
    if (kind === "paid") expect(result.count).toBe(1);
    if (kind === "returned" || kind === "cancelled")
      expect(text).toContain("BDT 110,000");
    if (kind === "multipage") {
      expect(result.count).toBeGreaterThan(1);
      expect(
        result.pages.filter((texts) =>
          texts.join(" ").includes("PRODUCT / SPECIFICATIONS"),
        ).length,
      ).toBeGreaterThan(1);
      expect(text).toContain("Paid");
    }
    for (const image of result.images)
      await writeFile(
        `artifacts/invoice-pdf-${kind}-${image.page}.png`,
        Buffer.from(image.data, "base64"),
      );
    expect(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        WORKSPACE_STORAGE,
      ),
    ).toBe(before);
  });
}
test("invoice tables and complete totals remain reachable at all nine widths and print", async ({
  page,
}) => {
  test.setTimeout(120000);
  const { state, id } = invoiceState("paid");
  await open(page, state, id);
  for (const width of [320, 360, 390, 480, 768, 820, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: width === 320 ? 400 : 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    const table = page.locator(".invoice-table");
    await expect(table.locator("th")).toHaveCount(5);
    await table.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    await expect(page.locator(".invoice-total")).toContainText("BDT 110,000");
    if ([390, 1280].includes(width))
      await page
        .locator(".invoice")
        .screenshot({ path: `artifacts/invoice-responsive-${width}.png` });
  }
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".invoice-table th")).toHaveCount(5);
  expect(
    await page
      .locator(".invoice-table")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBe(true);
  const printed = await page.pdf({
    format: "A4",
    preferCSSPageSize: true,
    printBackground: true,
  });
  const proof = await readPdf(page, [...printed], true);
  const printedText = proof.pages.flat().join(" ");
  for (const value of [
    id,
    "Invoice Proof Customer",
    "PRODUCT / SPECIFICATIONS",
    "Paid",
    "110,000",
  ])
    expect(printedText).toContain(value);
  expect(printedText).not.toMatch(/Acquisition cost|Gross profit|Manage tabs/);
  expect(printedText).toContain("ORIGINAL-PROOF");
  for (const image of proof.images)
    await writeFile(
      `artifacts/invoice-print-${image.page}.png`,
      Buffer.from(image.data, "base64"),
    );
});

test("PDF generation failure recovers and repeated clicks create only one download", async ({
  page,
}) => {
  const { state, id } = invoiceState("paid");
  await open(page, state, id);
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    WORKSPACE_STORAGE,
  );
  let fail = true;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/fonts/Outfit-*.ttf", async (route) => {
    if (fail) await route.fulfill({ status: 503, body: "Unavailable" });
    else {
      await pending;
      await route.continue();
    }
  });
  const button = page.getByRole("button", {
    name: "Download PDF",
    exact: true,
  });
  await button.click();
  await expect(
    page.getByText("PDF could not be generated. Please try again.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(button).toBeEnabled();
  fail = false;
  let downloads = 0;
  page.on("download", () => downloads++);
  const download = page.waitForEvent("download");
  await button.evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  await expect(
    page.getByRole("button", { name: "Preparing PDF...", exact: true }),
  ).toBeDisabled();
  release();
  await download;
  await expect(button).toBeEnabled();
  expect(downloads).toBe(1);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), WORKSPACE_STORAGE),
  ).toBe(before);
});

test("official artwork overrides historical uploads without changing invoice snapshots", async ({
  page,
}) => {
  const { state, id } = invoiceState("paid");
  state.sales.find((sale) => sale.id === id)!.invoice.logo =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAIAAABMXPacAAAA+UlEQVR4nO3RQQ0AIAzAwMlDCwqRh4w9ekkFNLk592mxWT+IBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtAABoBwBAOwAA2gEA0A4AgHYAALQDAKAdAADtPkAthUcE5gy/AAAAAElFTkSuQmCC";
  await page.setViewportSize({ width: 1440, height: 1600 });
  await open(page, state, id);
  const before = await page.evaluate(
    (key) => localStorage.getItem(key),
    WORKSPACE_STORAGE,
  );
  const logo = page.locator(".invoice-logo");
  await expect(logo).toHaveAttribute("src", branding.logo.src);
  const box = (await logo.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(
    branding.logo.width / branding.logo.height,
    2,
  );
  expect(box.width).toBeLessThanOrEqual(152);
  expect(box.height).toBeLessThanOrEqual(84);
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download PDF", exact: true }).click();
  const downloaded = await downloading;
  const bytes = await readFile((await downloaded.path())!);
  const proof = await readPdf(page, [...bytes], true);
  expect(proof.count).toBe(1);
  await page
    .locator(".invoice")
    .screenshot({ path: "artifacts/invoice-official-logo-preview.png" });
  await writeFile(
    "artifacts/invoice-official-logo-pdf.png",
    Buffer.from(proof.images[0].data, "base64"),
  );
  expect(
    await page.evaluate((key) => localStorage.getItem(key), WORKSPACE_STORAGE),
  ).toBe(before);
});

test("missing required PDF artwork reports failure and allows a branded retry", async ({
  page,
}) => {
  const { state, id } = invoiceState("paid");
  await open(page, state, id);
  let fail = true;
  await page.route("**/branding/logo.png", (route) =>
    fail
      ? route.fulfill({ status: 503, body: "Unavailable" })
      : route.continue(),
  );
  const button = page.getByRole("button", {
    name: "Download PDF",
    exact: true,
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  await button.click();
  await expect(
    page.getByText("PDF could not be generated. Please try again.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(downloads).toBe(0);
  await expect(button).toBeEnabled();
  fail = false;
  const downloading = page.waitForEvent("download");
  await button.click();
  const downloaded = await downloading;
  const proof = await readPdf(page, [
    ...(await readFile((await downloaded.path())!)),
  ]);
  expect(proof.logoCounts[0]).toBeGreaterThan(0);
  expect(downloads).toBe(1);
});
