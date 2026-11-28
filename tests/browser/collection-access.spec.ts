import { test, expect } from "../fixtures/browser";
import { enter, state } from "../fixtures/transactions";
for (const route of [
  "/dashboard",
  "/customers",
  "/suppliers",
  "/sales",
  "/suppliers/payments",
])
  test(`no deferred-payment controls on ${route}`, async ({ page }) => {
    await enter(page);
    await page.goto(route);
    await expect(
      page.getByRole("button", {
        name: /Collect payment|Make payment|Record payment/,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByText(
        /Customer outstanding|Supplier outstanding|Customer overdue/,
        { exact: true },
      ),
    ).toHaveCount(0);
  });
test("removed credit report routes redirect to transaction reports", async ({
  page,
}) => {
  await enter(page);
  await page.goto("/reports/customer-dues");
  await expect(page).toHaveURL(/reports\/sales$/);
  await page.goto("/reports/supplier-dues");
  await expect(page).toHaveURL(/reports\/purchases$/);
  expect(
    (await state(page)).sales.every((sale) => sale.received === sale.total),
  ).toBe(true);
});
