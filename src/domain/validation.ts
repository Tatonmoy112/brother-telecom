import { validateCustomers } from "./customers";
import {
  purchaseDue,
  supplierAdvance,
  supplierBalance,
  validImei,
} from "./engine";
import type { DemoState } from "./types";
import { validatePaymentDetails } from "./payment-details";

/** Validate linked records and reconciled amounts before committing a workspace. */
export function validateWorkspace(state: DemoState) {
  if (state.customerRevision) validateCustomers(state);
  const require = (condition: boolean, message: string) => {
    if (!condition) throw new Error(message);
  };
  for (const records of [
    state.suppliers,
    state.brands,
    state.models,
    state.variants,
    state.devices,
    state.purchases,
    state.sales,
    state.payments,
    state.events,
    state.returns,
    state.adjustments,
    state.audit,
  ]) {
    require(new Set(records.map((record) => record.id)).size ===
      records.length, "Duplicate workspace record identifier.");
  }
  const imeis = state.devices
    .flatMap((device) => [device.imei1, device.imei2])
    .filter(Boolean);
  require(imeis.every(validImei) &&
    new Set(imeis).size === imeis.length, "Invalid or repeated device IMEI.");
  const supplierIds = new Set(state.suppliers.map((record) => record.id));
  const brandIds = new Set(state.brands.map((record) => record.id));
  const modelIds = new Set(state.models.map((record) => record.id));
  const variantIds = new Set(state.variants.map((record) => record.id));
  const devices = new Map(state.devices.map((record) => [record.id, record]));
  const purchases = new Map(
    state.purchases.map((record) => [record.id, record]),
  );
  const sales = new Map(state.sales.map((record) => [record.id, record]));
  require(state.models.every((model) => brandIds.has(model.brandId)) &&
    state.variants.every((variant) =>
      modelIds.has(variant.modelId),
    ), "Unlinked product catalog record.");
  for (const device of state.devices) {
    require(device.targetPrice === undefined ||
      (Number.isSafeInteger(device.targetPrice) &&
        device.targetPrice > 0), "Invalid device target price.");
    require(variantIds.has(device.variantId) &&
      supplierIds.has(device.supplierId) &&
      !!purchases
        .get(device.purchaseId)
        ?.lines.some((line) =>
          line.deviceIds.includes(device.id),
        ), "Unlinked device record.");
    require(Number.isSafeInteger(device.cost) &&
      device.cost >= 0, "Invalid device acquisition cost.");
  }
  for (const purchase of state.purchases) {
    const ids = purchase.lines.flatMap((line) => line.deviceIds);
    require(supplierIds.has(purchase.supplierId) &&
      purchase.lines.every(
        (line) => line.quantity === line.deviceIds.length,
      ), "Invalid purchase device count.");
    require(ids.every((id) => devices.get(id)?.purchaseId === purchase.id) &&
      ids.reduce((sum, id) => sum + devices.get(id)!.cost, 0) ===
        purchase.total, "Purchase acquisition costs do not reconcile.");
  }
  for (const sale of state.sales) {
    require(sale.lines.every(
      (line) =>
        devices.has(line.deviceId) &&
        sale.date >= devices.get(line.deviceId)!.acquired,
    ), "Unlinked or incorrectly dated sale.");
    require(sale.received >= 0 &&
      sale.received <= sale.total &&
      sale.total ===
        sale.lines.reduce(
          (sum, line) => sum + line.price - line.discount,
          0,
        ), "Sales amounts do not reconcile.");
  }
  for (const payment of state.payments) {
    if (payment.paymentDetails) {
      const detail = payment.paymentDetails;
      const fields =
        detail.kind === "bank"
          ? [
              detail.bankName,
              detail.accountNumber,
              detail.accountName,
              detail.branch,
            ]
          : [detail.providerName, detail.walletNumber, detail.accountName];
      require(fields.every(
        (value) => value === undefined || typeof value === "string",
      ), "Invalid payment tracking fields.");
      validatePaymentDetails(
        payment.method,
        payment.amount,
        payment.reference,
        detail,
      );
    }
    require(Number.isSafeInteger(payment.amount) &&
      payment.amount >= 0, "Invalid payment amount.");
    if (payment.kind === "Supplier payment") {
      require(supplierIds.has(payment.supplierId!) &&
        payment.allocations.every(
          (allocation) =>
            purchases.get(allocation.purchaseId)?.supplierId ===
            payment.supplierId,
        ) &&
        payment.amount ===
          payment.openingAllocation +
            payment.advance +
            payment.allocations.reduce(
              (sum, allocation) => sum + allocation.amount,
              0,
            ), "Supplier allocations do not reconcile.");
    }
    if (payment.saleId)
      require(sales.has(payment.saleId), "Unlinked customer payment.");
  }
  for (const supplier of state.suppliers) {
    const openingPaid = state.payments
      .filter(
        (payment) =>
          payment.supplierId === supplier.id &&
          payment.kind === "Supplier payment",
      )
      .reduce((sum, payment) => sum + payment.openingAllocation, 0);
    const expected =
      supplier.opening -
      openingPaid +
      state.purchases
        .filter((purchase) => purchase.supplierId === supplier.id)
        .reduce((sum, purchase) => sum + purchaseDue(state, purchase.id), 0) -
      supplierAdvance(state, supplier.id);
    require(supplierBalance(state, supplier.id) ===
      expected, "Supplier ledger does not reconcile.");
  }
  require(state.events.every((event) =>
    devices.has(event.deviceId),
  ), "Unlinked device history.");
  require(state.returns.every(
    (record) =>
      devices.has(record.deviceId) &&
      (record.kind === "Customer"
        ? sales.has(record.transactionId)
        : purchases.has(record.transactionId)),
  ), "Unlinked return record.");
}
