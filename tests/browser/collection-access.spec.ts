import { selectOption, switchAccount } from "../fixtures/select";
import { expect, test, type Page } from "@playwright/test";
import { createSeed } from "../fixtures/seed";
import { today, transact } from "../../src/domain/engine";
import { customerBalance, saleSettlement } from "../../src/domain/customers";
import type { Command, DemoState } from "../../src/domain/types";

const storageKey = "brother-telecom-workspace-v1";
const customerId = "collection-list-customer";
const customerName = "List Collection Z";
const widths = [320, 360, 390, 480, 768, 820, 1024, 1280, 1440];

function fixture(count = 1, inactive = false) {
  let state = createSeed();
  const post = (command: Command) => {
    const result = transact(state, "owner", command, crypto.randomUUID());
    state = result.state;
    return result.reference;
  };
  const contact = {
    id: customerId,
    name: customerName,
    phone: "01799223344",
    email: "",
    address: "Banani, Dhaka",
    notes: "",
    active: true,
  };
  post({ type: "customer", record: contact });
  post({
    type: "customer",
    record: {
      ...contact,
      id: "collection-zero-customer",
      name: "List Collection A",
      phone: "01899223344",
    },
  });
  const devices = state.devices.filter(
    (d) =>
      d.variantId === "variant-1" &&
      d.supplierId === "supplier-2" &&
      d.status === "In Stock",
  );
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const date = new Date(Date.parse(today()) - (2 - i) * 86400000)
      .toISOString()
      .slice(0, 10);
    ids.push(
      post({
        type: "sale",
        input: {
          date,
          customerId,
          customer: "",
          phone: "",
          paymentMode: "Credit sale",
          dueDate: today(),
          lines: [{ deviceId: devices[i].id, price: 11000000, discount: 0 }],
          received: 6000000,
          tendered: 6000000,
          method: "Cash",
          reference: "INITIAL",
        },
      }),
    );
  }
  if (inactive)
    post({ type: "customer", record: { ...contact, active: false } });
  return { state, ids };
}

async function open(
  page: Page,
  state: DemoState,
  route: string,
  role = "owner",
) {
  await page.addInitScript(
    ({ data, key, role }) => {
      if (!localStorage.getItem(key))
        localStorage.setItem(key, JSON.stringify({ data, userId: role }));
      window.print = () => {};
    },
    { data: state, key: storageKey, role },
  );
  await page.goto(route);
  await expect(page.locator(".page-head")).toBeVisible();
}
async function saved(page: Page): Promise<DemoState> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).data,
    storageKey,
  );
}
async function searchCustomers(page: Page) {
  await page
    .getByRole("textbox", {
      name: "Search customers by name, mobile or address",
    })
    .fill("List Collection");
}
async function searchSales(page: Page) {
  await page
    .getByRole("textbox", {
      name: "Search invoice, customer mobile, model or IMEI...",
    })
    .fill(customerName);
}
async function fits(page: Page) {
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth > innerWidth + 1,
    containers: [
      ...document.querySelectorAll<HTMLElement>(
        ".topbar,.content,.content-inner,.card,.head-actions,.page-head,.modal,.modal-content,.form-grid",
      ),
    ]
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1)
      .map((el) => el.className),
  }));
  expect(overflow).toEqual({ document: false, containers: [] });
}

test("customer-row collection settles inactive dues and reconciles the 50,000 to 20,000 example", async ({
  page,
}) => {
  const { state, ids } = fixture(1, true);
  await open(page, state, "/customers");
  await searchCustomers(page);
  await page
    .getByRole("columnheader", { name: "Customer", exact: true })
    .getByRole("button")
    .click();
  await page
    .getByRole("columnheader", { name: "Customer", exact: true })
    .getByRole("button")
    .click();
  await expect(
    page.getByRole("button", {
      name: "Collect payment from List Collection A",
      exact: true,
    }),
  ).toHaveCount(0);
  const action = page.getByRole("button", {
    name: `Collect payment from ${customerName}`,
    exact: true,
  });
  await action.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(customerName);
  await expect(
    dialog.getByRole("combobox", { name: "Oldest unpaid invoices first" }),
  ).toHaveText("Oldest unpaid invoices first");
  await dialog.getByLabel("Collection amount", { exact: true }).fill("60000");
  await dialog
    .getByRole("button", { name: "Save collection", exact: true })
    .click();
  await expect(
    page.getByText("Collection exceeds the outstanding balance.", {
      exact: true,
    }),
  ).toBeVisible();
  expect(await saved(page)).toEqual(state);
  await dialog.getByLabel("Collection amount", { exact: true }).fill("30000");
  // Two submissions of the same form must still create one immutable collection.
  await dialog.locator("form").evaluate((form) => {
    (form as HTMLFormElement).requestSubmit();
    (form as HTMLFormElement).requestSubmit();
  });
  await expect(page).toHaveURL(/\/customers\/payments\/COL-/);
  const result = await saved(page);
  expect(result.payments.length).toBe(state.payments.length + 1);
  expect(result.payments.at(-1)?.customerAllocations).toEqual([
    { saleId: ids[0], amount: 3000000 },
  ]);
  expect(result.devices).toEqual(state.devices);
  expect(result.sales).toEqual(state.sales);
  expect(customerBalance(result, customerId)).toBe(2000000);
  await expect(page.locator(".invoice")).toContainText("20,000");
  await page.reload();
  expect(await saved(page)).toEqual(result);
  await page.goto(`/sales/${ids[0]}/invoice`);
  await expect(page.locator(".invoice .invoice-total")).toContainText("20,000");
  await page.goto(`/customers/${customerId}`);
  await expect(
    page.locator(".stat").filter({ hasText: "Current outstanding" }),
  ).toContainText("20,000");
  await page.goto("/dashboard");
  await expect(
    page.locator(".stat").filter({ hasText: "Customer outstanding" }),
  ).toContainText("20,000");
  await page.goto("/reports/customer-dues");
  await expect(
    page.locator(".screen-table-row").filter({ hasText: ids[0] }),
  ).toContainText("20,000");
});

test("sales-row collection targets the clicked invoice after filtering and sorting", async ({
  page,
}) => {
  const { state, ids } = fixture(2);
  await open(page, state, "/sales");
  await searchSales(page);
  await page
    .getByRole("columnheader", { name: "Date", exact: true })
    .getByRole("button")
    .click();
  await page
    .getByRole("button", { name: `Collect payment for ${ids[1]}`, exact: true })
    .click();
  const allocation = page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Oldest unpaid invoices first" });
  await expect(allocation).toContainText(ids[1]);
  await allocation.click();
  await expect(page.getByRole("listbox").getByRole("option")).toHaveCount(3);
  await allocation.press("Escape");
  await selectOption(allocation, "");
  await selectOption(allocation, ids[1]);
  await page.getByLabel("Collection amount", { exact: true }).fill("30000");
  await page
    .getByRole("button", { name: "Save collection", exact: true })
    .click();
  await expect(page).toHaveURL(/\/customers\/payments\/COL-/);
  const result = await saved(page);
  expect(result.payments.at(-1)?.customerAllocations).toEqual([
    { saleId: ids[1], amount: 3000000 },
  ]);
  expect(
    saleSettlement(
      result,
      result.sales.find((s) => s.id === ids[0])!,
    ).due,
  ).toBe(5000000);
  expect(
    saleSettlement(
      result,
      result.sales.find((s) => s.id === ids[1])!,
    ).due,
  ).toBe(2000000);
  await page.goto("/sales");
  await searchSales(page);
  await page
    .getByRole("button", { name: `Collect payment for ${ids[1]}`, exact: true })
    .click();
  await page.getByLabel("Collection amount", { exact: true }).fill("20000");
  await page
    .getByRole("button", { name: "Save collection", exact: true })
    .click();
  await expect(page).toHaveURL(/\/customers\/payments\/COL-/);
  await page.goto("/sales");
  await searchSales(page);
  await expect(
    page.getByRole("button", {
      name: `Collect payment for ${ids[1]}`,
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: `Collect payment for ${ids[0]}`,
      exact: true,
    }),
  ).toBeVisible();
});

test("collection actions stay hidden for Staff, settled and cancelled records", async ({
  page,
}) => {
  const { state, ids } = fixture();
  const cancelled = transact(
    state,
    "owner",
    {
      type: "cancelSale",
      saleId: ids[0],
      date: today(),
      reason: "Customer changed order",
    },
    "collection-cancelled",
  ).state;
  await open(page, cancelled, "/sales");
  await searchSales(page);
  await expect(
    page.getByRole("button", { name: /Collect payment/ }),
  ).toHaveCount(0);
  await page.goto("/customers");
  await searchCustomers(page);
  await expect(
    page.getByRole("button", { name: /Collect payment/ }),
  ).toHaveCount(0);
  await switchAccount(page, "staff");
  // Keep genuine unpaid owner invoices in storage when checking Staff visibility.
  await page.evaluate(
    ({ data, key }) =>
      localStorage.setItem(key, JSON.stringify({ data, userId: "staff" })),
    { data: state, key: storageKey },
  );
  await page.goto("/customers");
  await searchCustomers(page);
  await expect(
    page.getByRole("button", { name: /Collect payment/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("columnheader", { name: "Outstanding", exact: true }),
  ).toHaveCount(0);
  await page.goto("/sales");
  await expect(
    page.getByRole("button", { name: /Collect payment/ }),
  ).toHaveCount(0);
});

test("populated list actions and collection dialogs fit all nine widths and restore keyboard focus", async ({
  page,
}) => {
  test.setTimeout(180000);
  const { state, ids } = fixture();
  await open(page, state, "/customers");
  for (const route of ["/customers", "/sales"]) {
    await page.goto(route);
    if (route === "/customers") await searchCustomers(page);
    else await searchSales(page);
    const action = page.getByRole("button", {
      name:
        route === "/customers"
          ? `Collect payment from ${customerName}`
          : `Collect payment for ${ids[0]}`,
      exact: true,
    });
    for (const width of widths) {
      await page.setViewportSize({ width, height: width === 320 ? 480 : 900 });
      await action.scrollIntoViewIfNeeded();
      await expect(action).toBeInViewport();
      await fits(page);
      if ([390, 1440].includes(width))
        await page.screenshot({
          path: `artifacts/collection-${route.slice(1)}-${width}.png`,
        });
      await action.click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("combobox", { name: "Oldest unpaid invoices first" }),
      ).toContainText(
        route === "/customers" ? "Oldest unpaid invoices first" : ids[0],
      );
      await dialog
        .getByLabel("Collection amount", { exact: true })
        .fill("30000");
      await page.setViewportSize({ width, height: width === 320 ? 520 : 760 });
      await expect(
        dialog.getByLabel("Collection amount", { exact: true }),
      ).toHaveValue("30000");
      await fits(page);
      await dialog
        .getByRole("button", { name: "Save collection", exact: true })
        .scrollIntoViewIfNeeded();
      await expect(
        dialog.getByRole("button", { name: "Save collection", exact: true }),
      ).toBeInViewport();
      if ([390, 1440].includes(width))
        await page.screenshot({
          path: `artifacts/collection-dialog-${route.slice(1)}-${width}.png`,
        });
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(action).toBeFocused();
    }
  }
  expect(await saved(page)).toEqual(state);
});
