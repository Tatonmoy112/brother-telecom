import { test, expect } from "@playwright/test";
import {
  enter,
  savePurchase,
  saleDraft,
  confirmSale,
  state,
} from "../fixtures/transactions";
import { selectOption } from "../fixtures/select";
test("non-cash sale uses method-only payment and cancellation refunds the full receipt", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  await saleDraft(page);
  await selectOption(
    page.getByRole("combobox", { name: "Payment method", exact: true }),
    "Mobile wallet",
  );
  await confirmSale(page);
  const posted = await state(page);
  const sale = posted.sales[0];
  expect(sale.paymentDetails).toBeUndefined();
  await page.goto(`/sales/${sale.id}`);
  await page.getByRole("button", { name: "Cancel sale", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Reason *", { exact: true })
    .fill("Customer cancelled");
  await selectOption(
    page.getByRole("combobox", { name: "Refund method", exact: true }),
    "Cash",
  );
  await page
    .getByRole("button", { name: "Authorize cancellation", exact: true })
    .click();
  const after = await state(page);
  expect(after.sales[0].status).toBe("Cancelled");
  expect(after.payments.find((p) => p.kind === "Customer refund")?.amount).toBe(
    sale.total,
  );
});

test("supplier returns refund the settled Cash purchase immediately", async ({
  page,
}) => {
  await enter(page);
  await savePurchase(page);
  const before = await state(page);
  await page.goto(`/inventory/devices/${before.devices[0].id}`);
  await page.getByRole("button", { name: "Stock action", exact: true }).click();
  await page
    .getByRole("button", {
      name: "Return to original supplier instead",
      exact: true,
    })
    .click();
  await page
    .getByLabel("Return reason *", { exact: true })
    .fill("Factory defect");
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const after = await state(page);
  expect(after.devices[0].status).toBe("Returned to Supplier");
  expect(after.payments.find((p) => p.kind === "Supplier refund")?.amount).toBe(
    before.devices[0].cost,
  );
  expect(after.returns[0].settlement).toBe("Refund");
});
