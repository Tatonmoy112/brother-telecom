import { switchAccount } from "../fixtures/select";
import { expect, test, type Page } from "@playwright/test";
import { createSeed } from "../fixtures/seed";
import { WORKSPACE_STORAGE } from "../../src/store/workspace";
import type { DemoState } from "../../src/domain/types";

const key = WORKSPACE_STORAGE;
const oldKey = "brother-telecom-demo-v1";
const widths = [320, 360, 390, 480, 768, 820, 1024, 1280, 1440];
async function enter(page: Page) {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.goto("/");
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await expect(page.locator(".page-head")).toBeVisible();
}
async function data(page: Page): Promise<DemoState> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    key,
  );
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() => ({
      document: document.documentElement.scrollWidth > innerWidth + 1,
      containers: [
        ...document.querySelectorAll<HTMLElement>(
          ".topbar,.content,.content-inner,.card,.page-head,.modal,.form-grid",
        ),
      ]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    })),
  ).toEqual({ document: false, containers: [] });
}

test("fresh workspace ignores old data and empty modules fit all established widths", async ({
  page,
}) => {
  // Ninety route loads plus screenshots can exceed three minutes in a concurrent Windows run.
  test.setTimeout(300000);
  const old = JSON.stringify({ data: createSeed(), userId: "owner" });
  await page.addInitScript(
    ({ oldKey, old }) => {
      if (!localStorage.getItem(oldKey)) localStorage.setItem(oldKey, old);
    },
    { oldKey, old },
  );
  await enter(page);
  const initial = await data(page);
  for (const field of [
    "suppliers",
    "customers",
    "brands",
    "models",
    "variants",
    "devices",
    "sales",
    "purchases",
    "payments",
    "audit",
  ] as const)
    expect(initial[field]).toEqual([]);
  expect(initial.users.map((u) => u.name)).toEqual(["Owner", "Sales Staff"]);
  expect(initial.settings.phone).toBe("");
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 640 : 800 });
    for (const route of [
      "dashboard",
      "suppliers",
      "products",
      "inventory",
      "customers",
      "sales",
      "reports/stock-summary",
      "settings",
      "sales/new",
      "inventory/purchases/new",
    ]) {
      await page.goto(`/${route}`);
      await expect(page.locator(".page-head")).toBeVisible();
      await fits(page);
      await expect(
        page.getByRole("heading", { name: "Something went wrong" }),
      ).toHaveCount(0);
      if (
        [390, 1280].includes(width) &&
        ["dashboard", "sales/new", "inventory/purchases/new"].includes(route)
      )
        await page.screenshot({
          path: `artifacts/clean-${route.replaceAll("/", "-")}-${width}.png`,
          fullPage: true,
        });
    }
  }
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(page.locator(".page-head")).toBeVisible();
    expect(await data(page)).toEqual(initial);
  }
  expect(await page.evaluate((key) => localStorage.getItem(key), oldKey)).toBe(
    old,
  );
  expect(
    Buffer.byteLength(
      await page.evaluate((key) => localStorage.getItem(key)!, key),
    ),
  ).toBeLessThan(10000);
  await switchAccount(page, "staff");
  await expect(page).toHaveURL(/\/inventory$/);
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "Owner access required" }),
  ).toBeVisible();
});

test("another tab's changes are retained when switching accounts", async ({
  page,
  context,
}) => {
  await enter(page);
  const other = await context.newPage();
  await other.goto("/settings");
  await expect(other.locator(".page-head")).toBeVisible();
  await other
    .getByLabel("Business name *", { exact: true })
    .fill("Brother Telecom Main Shop");
  await other
    .getByRole("button", { name: "Save settings", exact: true })
    .click();
  await expect(
    other.getByText("Saved successfully", { exact: true }),
  ).toBeVisible();
  await switchAccount(page, "staff");
  await expect(page).toHaveURL(/\/inventory$/);
  await page.reload();
  await expect(page.locator(".page-head")).toBeVisible();
  expect((await data(page)).settings.name).toBe("Brother Telecom Main Shop");
});

test("denied first-use storage does not report successful login or create records", async ({
  page,
}) => {
  await page.addInitScript((key) => {
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key) throw new DOMException("Full", "QuotaExceededError");
      original.call(this, name, value);
    };
  }, key);
  await page.goto("/");
  await expect(
    page.getByText(/Workspace data could not be saved/),
  ).toBeVisible();
  await page.getByRole("button", { name: /Continue as Owner/ }).click();
  await expect(page.getByText(/No changes were committed/)).toBeVisible();
  expect(
    await page.evaluate((key) => localStorage.getItem(key), key),
  ).toBeNull();
  await expect(
    page.getByText("Saved successfully", { exact: true }),
  ).toHaveCount(0);
});
