import { expect, test } from "@playwright/test";
import { createLegacySeed } from "../../src/domain/seed";

const storageKey = "brother-telecom-demo-v1";
const prohibited =
  /\bdemo(?:nstration)?\b|\bfictional\b|\bprototype\b|\bmock\b|backend phase|client walkthrough|work order/i;

test("client-facing pages and account controls use neutral business wording", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /Continue as Owner/ }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(prohibited);
  expect(
    await page.locator('meta[name="description"]').getAttribute("content"),
  ).not.toMatch(prohibited);
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  for (const route of [
    "dashboard",
    "suppliers/supplier-1",
    "products",
    "customers",
    "reports/customer-dues",
    "inventory",
    "inventory/purchases/new",
    "sales",
    "sales/BT-01001/invoice",
    "reports/gross-profit",
    "settings",
  ]) {
    await page.goto(`/${route}`);
    await expect(page.locator(".page-head")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(prohibited);
    expect(
      await page
        .locator("[aria-label], [title], [alt]")
        .evaluateAll((elements) =>
          elements
            .map((element) =>
              [
                element.getAttribute("aria-label"),
                element.getAttribute("title"),
                element.getAttribute("alt"),
              ].join(" "),
            )
            .join(" "),
        ),
    ).not.toMatch(prohibited);
  }
  await page
    .getByRole("button", { name: "Users & permissions", exact: true })
    .click();
  await page.getByRole("button", { name: "New user", exact: true }).click();
  await expect(page.getByRole("dialog")).not.toContainText(prohibited);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page
    .getByRole("button", { name: "Workspace data", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Reset workspace", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "This action cannot be undone.",
  );
  await expect(page.getByRole("dialog")).not.toContainText(prohibited);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page
    .getByLabel("Switch account", { exact: true })
    .selectOption("staff");
  await page.goto("/suppliers");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
  await expect(page.locator("body")).not.toContainText(prohibited);
});

test("existing records and settings survive one-time enrichment and repeated refreshes", async ({
  page,
}) => {
  const legacy = createLegacySeed();
  legacy.suppliers[0].name = "Saved supplier name";
  legacy.suppliers[0].notes = "Keep shipments on the second shelf.";
  legacy.settings.name = "Brother Telecom Flagship";
  legacy.settings.aging = [15, 45, 75];
  legacy.devices[0].notes = "Reserved shelf position B-04.";
  await page.addInitScript(
    ({ key, data }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ data, userId: "owner" }));
    },
    { key: storageKey, data: legacy },
  );
  await page.goto("/dashboard");
  await expect(page.locator(".page-head")).toBeVisible();
  const first = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    storageKey,
  );
  expect(first.data.seedRevision).toBe(2);
  expect(first.data.devices.length).toBe(250);
  expect(first.data.sales.length).toBe(100);
  expect(first.data.settings.name).toBe(legacy.settings.name);
  expect(first.data.settings.aging).toEqual(legacy.settings.aging);
  expect(first.data.suppliers[0]).toEqual(legacy.suppliers[0]);
  expect(first.data.devices[0]).toEqual(legacy.devices[0]);
  expect(
    first.data.sales
      .slice(0, legacy.sales.length)
      .map(({ customerId, ...sale }: { customerId?: string }) => {
        void customerId;
        return sale;
      }),
  ).toEqual(legacy.sales);
  expect(first.data.customerRevision).toBe(1);
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.locator(".page-head")).toBeVisible();
    expect(
      await page.evaluate(
        (key) => JSON.parse(localStorage.getItem(key)!),
        storageKey,
      ),
    ).toEqual(first);
  }
});

test("a failed migration leaves the original persisted workspace usable", async ({
  page,
}) => {
  const legacy = createLegacySeed();
  const raw = JSON.stringify({ data: legacy, userId: "owner" });
  await page.addInitScript(
    ({ key, original }) => {
      localStorage.setItem(key, original);
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name === key)
          throw new DOMException("Storage is full", "QuotaExceededError");
        set.call(this, name, value);
      };
    },
    { key: storageKey, original: raw },
  );
  await page.goto("/dashboard");
  await expect(
    page.getByRole("heading", { name: "A clear view of your business" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Your existing records are unchanged/),
  ).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), storageKey),
  ).toBe(raw);
  await expect(page.locator("body")).not.toContainText(prohibited);
});

test("workspace size and first-use loading remain practical with the larger dataset", async ({
  page,
}) => {
  const started = Date.now();
  await page.goto("/");
  await expect(
    page.getByRole("button", { name: /Continue as Owner/ }),
  ).toBeVisible();
  const elapsed = Date.now() - started;
  const metrics = await page.evaluate((key) => {
    const raw = localStorage.getItem(key)!;
    const { data } = JSON.parse(raw);
    return {
      bytes: new Blob([raw]).size,
      devices: data.devices.length,
      sales: data.sales.length,
      suppliers: data.suppliers.length,
    };
  }, storageKey);
  expect(metrics).toMatchObject({ devices: 250, sales: 100, suppliers: 12 });
  expect(metrics.bytes).toBeLessThan(1_500_000);
  expect(elapsed).toBeLessThan(15000); // Includes a cold local Next.js route compilation.
  console.log(`Workspace initialization: ${elapsed}ms, ${metrics.bytes} bytes`);
});
