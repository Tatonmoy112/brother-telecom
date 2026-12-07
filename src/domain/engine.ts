import type {
  Command,
  DemoState,
  Device,
  DeviceStatus,
  Method,
  PaymentDetails,
  Sale,
  User,
} from "./types";
import {
  buildCustomerLedger,
  latestSettlement,
  normalizeMobile,
  saleSettlement,
  validMobile,
  customerBalance,
  settlementDate,
} from "./customers";
import { resolvePurchaseEntry } from "./purchase-entry";
import { cleanPaymentDetails, validatePaymentDetails } from "./payment-details";
import { branding } from "../lib/branding";

export function today() {
  return settlementDate();
}
export function money(value: number) {
  return `৳ ${new Intl.NumberFormat("en-BD", { maximumFractionDigits: 2 }).format(value / 100)}`;
}
export function dateLabel(value: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Dhaka",
  }).format(new Date(`${value.slice(0, 10)}T12:00:00+06:00`));
}
export function age(date: string, now = today()) {
  return Math.max(
    0,
    Math.floor((Date.parse(now) - Date.parse(date)) / 86400000),
  );
}
export function uid(prefix = "ID") {
  return `${prefix}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}
export function validImei(value: string) {
  if (!/^\d{15}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let n = Number(value[i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}
export function makeImei(n: number) {
  const base = `351234${String(n).padStart(8, "0")}`;
  for (let i = 0; i < 10; i++) if (validImei(base + i)) return base + i;
  throw new Error("Invalid IMEI seed");
}
function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}
function amount(value: number, label: string, positive = false) {
  ensure(
    Number.isSafeInteger(value) && value >= (positive ? 1 : 0),
    `${label} must be a valid ${positive ? "positive " : ""}amount.`,
  );
}
export function distribute(total: number, weights: number[]) {
  const sum = weights.reduce((a, b) => a + b, 0);
  ensure(
    Number.isSafeInteger(sum) &&
      sum > 0 &&
      Number.isSafeInteger(total) &&
      total >= 0 &&
      weights.every((w) => Number.isSafeInteger(w) && w >= 0),
    "Invalid cost allocation.",
  );
  const values = weights.map((w) =>
    Number((BigInt(total) * BigInt(w)) / BigInt(sum)),
  );
  let remainder = total - values.reduce((a, b) => a + b, 0);
  for (let i = 0; remainder > 0; i = (i + 1) % values.length) {
    values[i]++;
    remainder--;
  }
  return values;
}
export function supplierBalance(s: DemoState, id: string) {
  return s.ledger
    .filter((l) => l.supplierId === id)
    .reduce((sum, l) => sum + l.credit - l.debit, 0);
}
export function supplierAdvance(s: DemoState, id: string, asOf?: string) {
  return s.payments
    .filter(
      (p) =>
        p.kind === "Supplier payment" &&
        p.supplierId === id &&
        (!asOf || p.date <= asOf),
    )
    .reduce((sum, p) => sum + p.advance, 0);
}
export function paidPurchase(s: DemoState, id: string) {
  return s.payments
    .filter((p) => p.kind === "Supplier payment")
    .reduce(
      (sum, p) =>
        sum +
        p.allocations
          .filter((a) => a.purchaseId === id)
          .reduce((a, b) => a + b.amount, 0),
      0,
    );
}
export function purchaseDue(s: DemoState, id: string) {
  const p = s.purchases.find((p) => p.id === id);
  return p ? Math.max(0, p.total - p.credits - paidPurchase(s, id)) : 0;
}
export function variantLabel(s: DemoState, id: string) {
  const v = s.variants.find((v) => v.id === id);
  return v
    ? [v.storage, v.color, v.region, v.ram].filter(Boolean).join(" / ")
    : "Unknown variant";
}
export function attributeValues(
  s: DemoState,
  name: "Storage" | "Color" | "Region" | "RAM",
) {
  const fields = {
    Storage: "storage",
    Color: "color",
    Region: "region",
    RAM: "ram",
  } as const;
  return [
    ...new Set(
      [
        ...(s.settings.attributes[name] ?? []),
        ...s.variants.map((variant) => variant[fields[name]]),
      ].filter(Boolean),
    ),
  ];
}
export function modelFor(s: DemoState, variantId: string) {
  return s.models.find(
    (m) => m.id === s.variants.find((v) => v.id === variantId)?.modelId,
  );
}
export function deviceLabel(s: DemoState, d: Pick<Device, "variantId">) {
  return `${modelFor(s, d.variantId)?.name ?? ""} · ${variantLabel(s, d.variantId)}`;
}
export function returned(s: DemoState, saleId: string, deviceId: string) {
  return s.returns.some(
    (r) =>
      r.kind === "Customer" &&
      r.transactionId === saleId &&
      r.deviceId === deviceId,
  );
}
export function saleFinancials(s: DemoState, sale: Sale) {
  if (sale.status === "Cancelled")
    return { revenue: 0, cost: 0, profit: 0, refunds: sale.total };
  const rs = s.returns.filter(
    (r) => r.kind === "Customer" && r.transactionId === sale.id,
  );
  const refunds = rs.reduce((a, r) => a + r.amount, 0);
  const cost = sale.lines
    .filter((l) => !rs.some((r) => r.deviceId === l.deviceId))
    .reduce((a, l) => a + l.cost, 0);
  return {
    revenue: sale.total - refunds,
    cost,
    profit: sale.total - refunds - cost,
    refunds,
  };
}
export function can(user: User | undefined, permission: string) {
  return (
    !!user?.active &&
    (user.role === "Owner" || user.permissions.includes(permission))
  );
}
export function permittedSale(user: User, sale: Sale) {
  return user.role === "Owner" || sale.actor === user.id;
}

export interface FinancialEvent {
  id: string;
  date: string;
  saleId: string;
  deviceId: string;
  revenue: number;
  cost: number;
  units: number;
  type: string;
  method: Method;
}
/** Report movements on the event date, including refunds against older invoices. */
export function financialEvents(s: DemoState): FinancialEvent[] {
  return s.sales.flatMap((sale) => {
    const original = sale.lines.map((l) => ({
      id: `${sale.id}-${l.deviceId}`,
      date: sale.date,
      saleId: sale.id,
      deviceId: l.deviceId,
      revenue: l.price - l.discount,
      cost: l.cost,
      units: 1,
      type: "Sale",
      method: sale.method,
    }));
    const refunds = s.returns
      .filter((r) => r.kind === "Customer" && r.transactionId === sale.id)
      .map((r) => {
        const l = sale.lines.find((l) => l.deviceId === r.deviceId)!;
        return {
          id: r.id,
          date: r.date,
          saleId: sale.id,
          deviceId: r.deviceId,
          revenue: -r.amount,
          cost: -l.cost,
          units: -1,
          type: "Customer return",
          method: r.method,
        };
      });
    const cancellation =
      sale.status === "Cancelled"
        ? sale.lines.map((l) => ({
            id: `cancel-${sale.id}-${l.deviceId}`,
            date:
              sale.cancellation?.date ??
              s.payments.find(
                (p) => p.saleId === sale.id && p.kind === "Customer refund",
              )?.date ??
              sale.date,
            saleId: sale.id,
            deviceId: l.deviceId,
            revenue: -(l.price - l.discount),
            cost: -l.cost,
            units: -1,
            type: "Cancellation",
            method: sale.method,
          }))
        : [];
    return [...original, ...refunds, ...cancellation];
  });
}

/** Pure transaction boundary: validate and stage on a clone; never mutate the supplied state. */
export function transact(
  previous: DemoState,
  userId: string,
  command: Command,
  key: string,
  createId: (prefix?: string) => string = uid,
): { state: DemoState; reference: string } {
  ensure(
    !previous.processed.includes(key),
    "This transaction has already been submitted.",
  );
  const foundUser = previous.users.find((u) => u.id === userId);
  ensure(foundUser?.active, "Select an active account first.");
  const user: User = foundUser;
  const staffPermission =
    command.type === "sale" ||
    command.type === "saleEntry" ||
    command.type === "customer"
      ? "sales"
      : command.type === "purchase" || command.type === "purchaseEntry"
        ? "purchase"
        : "owner";
  ensure(
    staffPermission === "owner"
      ? user.role === "Owner"
      : can(user, staffPermission),
    "Owner authorization is required for this action.",
  );
  ensure(
    !["pay", "collectCustomer", "amendPurchase"].includes(command.type),
    "Deferred payments, collections and purchase total amendments are disabled.",
  );
  if (command.type === "supplierReturn")
    ensure(
      command.settlement === "Refund",
      "Supplier returns require an immediate refund.",
    );
  if (command.type === "saleEntry") {
    let staged = previous;
    const input = { ...command.input };
    if (command.newCustomer) {
      const phone = normalizeMobile(command.newCustomer.phone);
      ensure(
        !phone ||
          !(previous.customers ?? []).some(
            (c) => normalizeMobile(c.phone) === phone,
          ),
        "A customer with this mobile already exists. Select their profile instead.",
      );
      const id = createId("CUS");
      staged = transact(
        previous,
        userId,
        {
          type: "customer",
          record: { ...command.newCustomer, id, active: true },
        },
        `${key}:customer`,
        createId,
      ).state;
      input.customerId = id;
    }
    return transact(staged, userId, { type: "sale", input }, key, createId);
  }
  if (command.type === "purchaseEntry") {
    const draft = command.input;
    ensure(
      user.role === "Owner" ||
        (draft.supplier.kind === "existing" &&
          draft.lines.every((line) => line.product.kind === "existing")),
      "Only the owner may create suppliers or products during a purchase.",
    );
    let staged = previous;
    let sequence = 0;
    const resolved = resolvePurchaseEntry(
      () => staged,
      draft,
      (part) => {
        const result = transact(
          staged,
          userId,
          part,
          `${key}:entry:${++sequence}`,
          createId,
        );
        staged = result.state;
        return result.reference;
      },
      createId,
    );
    return transact(
      staged,
      userId,
      { type: "purchase", input: resolved },
      key,
      createId,
    );
  }
  const s: DemoState = structuredClone(previous);
  const now = today();
  let reference = "";
  const event = (
    id: string,
    title: string,
    ref: string,
    notes = "",
    date = now,
  ) =>
    s.events.push({
      id: createId("EV"),
      deviceId: id,
      date,
      title,
      reference: ref,
      notes,
      actor: user.id,
    });
  const ledger = (
    supplierId: string,
    type: string,
    ref: string,
    debit: number,
    credit: number,
    date: string,
  ) =>
    s.ledger.push({
      id: createId("LED"),
      supplierId,
      date,
      type,
      reference: ref,
      debit,
      credit,
    });
  const method = (value: Method) =>
    ensure(
      value === "Cash" || s.settings.paymentMethods.includes(value),
      "This payment method is disabled.",
    );
  const validDate = (value: string) =>
    ensure(
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(value)) &&
        new Date(value).toISOString().slice(0, 10) === value &&
        value <= now,
      "Use a valid date that is not in the future.",
    );
  const findDevice = (id: string) => {
    const d = s.devices.find((d) => d.id === id);
    ensure(d, "Device not found.");
    return d;
  };
  const checkDeviceDate = (deviceId: string, date: string) =>
    ensure(
      s.events
        .filter((e) => e.deviceId === deviceId)
        .every((e) => e.date <= date),
      "Transaction date cannot precede the device’s latest lifecycle event.",
    );
  function pay(
    supplierId: string,
    value: number,
    date: string,
    paymentMethod: Method,
    paymentReference: string,
    notes: string,
    preferred?: string,
    paymentDetails?: PaymentDetails,
  ) {
    amount(value, "Payment", true);
    method(paymentMethod);
    validatePaymentDetails(
      paymentMethod,
      value,
      paymentReference,
      paymentDetails,
    );
    validDate(date);
    ensure(
      s.suppliers.some((x) => x.id === supplierId),
      "Supplier not found.",
    );
    const balance = supplierBalance(s, supplierId);
    ensure(
      value <= Math.max(0, balance) || s.settings.allowAdvances,
      "Payment exceeds the outstanding balance. Enable supplier advances in settings if required.",
    );
    let remaining = value;
    const allocations: { purchaseId: string; amount: number }[] = [];
    let openingAllocation = 0;
    if (preferred) {
      const p = s.purchases.find(
        (p) => p.id === preferred && p.supplierId === supplierId,
      );
      ensure(
        p && date >= p.date && value <= purchaseDue(s, preferred),
        "Selected purchase cannot receive this amount or payment date.",
      );
      allocations.push({ purchaseId: preferred, amount: value });
      remaining = 0;
    } else {
      const supplier = s.suppliers.find((x) => x.id === supplierId)!;
      const openingRemaining = Math.max(
        0,
        supplier.opening -
          s.payments
            .filter((p) => p.supplierId === supplierId)
            .reduce((a, p) => a + p.openingAllocation, 0),
      );
      if (date >= supplier.openingDate) {
        openingAllocation = Math.min(remaining, openingRemaining);
        remaining -= openingAllocation;
      }
      for (const p of s.purchases
        .filter((p) => p.supplierId === supplierId && p.date <= date)
        .sort((a, b) => a.date.localeCompare(b.date))) {
        const allocated = Math.min(remaining, purchaseDue(s, p.id));
        if (allocated) {
          allocations.push({ purchaseId: p.id, amount: allocated });
          remaining -= allocated;
        }
      }
      ensure(
        remaining === 0 || s.settings.allowAdvances,
        "Payment date precedes the payable transactions.",
      );
    }
    const id = createId("PAY");
    s.payments.push({
      id,
      date,
      kind: "Supplier payment",
      supplierId,
      amount: value,
      method: paymentMethod,
      reference: paymentReference,
      paymentDetails: cleanPaymentDetails(paymentMethod, value, paymentDetails),
      notes,
      allocations,
      openingAllocation,
      advance: remaining,
    });
    ledger(supplierId, "Payment", id, value, 0, date);
    return id;
  }
  switch (command.type) {
    case "customer": {
      const r = {
        ...command.record,
        name: command.record.name.trim(),
        phone: normalizeMobile(command.record.phone),
      };
      ensure(r.name, "Customer name is required.");
      ensure(
        !r.phone || validMobile(r.phone),
        "Use a valid Bangladesh mobile number.",
      );
      ensure(
        !r.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email),
        "Use a valid customer email.",
      );
      s.customers ??= [];
      const old = s.customers.find((c) => c.id === r.id);
      ensure(
        user.role === "Owner" || (old ? old.active === r.active : r.active),
        "Only the Owner can change customer status.",
      );
      ensure(
        !r.phone ||
          !s.customers.some(
            (c) => c.id !== r.id && normalizeMobile(c.phone) === r.phone,
          ),
        "A customer with this mobile already exists. Select their profile instead.",
      );
      if (old) Object.assign(old, r);
      else s.customers.push(r);
      reference = r.id;
      break;
    }
    case "collectCustomer": {
      const p = command;
      validatePaymentDetails(p.method, p.amount, p.reference, p.paymentDetails);
      validDate(p.date);
      method(p.method);
      amount(p.amount, "Collection", true);
      ensure(
        s.customers?.some((c) => c.id === p.customerId),
        "Customer not found.",
      );
      const candidates = s.sales
        .filter(
          (sale) =>
            sale.customerId === p.customerId &&
            (!p.saleId || sale.id === p.saleId) &&
            sale.status !== "Cancelled" &&
            saleSettlement(s, sale).due > 0,
        )
        .sort(
          (a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id),
        );
      ensure(
        candidates.length > 0,
        "No unpaid invoice is available for this collection.",
      );
      if (p.expectedDues)
        ensure(
          p.expectedDues.length === candidates.length &&
            p.expectedDues.every((a) =>
              candidates.some(
                (sale) =>
                  sale.id === a.saleId &&
                  saleSettlement(s, sale).due === a.amount,
              ),
            ),
          "Invoice balances have changed. Review the latest balances before collecting.",
        );
      ensure(
        p.amount <=
          (p.saleId
            ? saleSettlement(s, candidates[0]).due
            : customerBalance(s, p.customerId)),
        "Collection exceeds the outstanding balance.",
      );
      let remaining = p.amount;
      const allocations: { saleId: string; amount: number }[] = [];
      for (const sale of candidates) {
        if (!remaining) break;
        const value = Math.min(remaining, saleSettlement(s, sale).due);
        ensure(
          p.date >= latestSettlement(s, sale),
          "Collection date cannot precede the invoice's latest settlement event.",
        );
        allocations.push({ saleId: sale.id, amount: value });
        remaining -= value;
      }
      ensure(
        remaining === 0,
        "Collection cannot be allocated to these invoices.",
      );
      reference = createId("COL");
      const contact = s.customers!.find((c) => c.id === p.customerId)!;
      const before = customerBalance(s, p.customerId);
      s.payments.push({
        id: reference,
        date: p.date,
        kind: "Customer collection",
        customerId: p.customerId,
        customerAllocations: allocations,
        amount: p.amount,
        method: p.method,
        reference: p.reference,
        paymentDetails: cleanPaymentDetails(
          p.method,
          p.amount,
          p.paymentDetails,
        ),
        notes: p.notes,
        allocations: [],
        openingAllocation: 0,
        advance: 0,
        receipt: {
          business: s.settings.name,
          address: s.settings.address,
          phone: s.settings.phone,
          customer: contact.name,
          mobile: contact.phone,
          before,
          after: before - p.amount,
        },
      });
      break;
    }
    case "purchase": {
      const p = command.input;
      ensure(p.method === "Cash", "Purchases must be paid in Cash.");
      ensure(
        p.discount === 0 && p.incidental === 0,
        "Purchase discounts and incidental costs are disabled.",
      );
      const supplier = s.suppliers.find((x) => x.id === p.supplierId);
      ensure(
        supplier?.name.trim() &&
          validMobile(supplier.phone) &&
          supplier.address.trim(),
        "Supplier name, valid mobile number and address are required.",
      );
      ensure(p.bill.trim(), "Bill number is required.");
      validDate(p.date);
      method(p.method);
      ensure(
        s.suppliers.some((x) => x.id === p.supplierId && x.active),
        "Select an active supplier.",
      );
      ensure(p.lines.length, "Add at least one purchase line.");
      amount(p.discount, "Discount");
      amount(p.incidental, "Incidental costs");
      amount(p.paid, "Paid amount");
      const imeis = new Set(
        s.devices.flatMap((d) => [d.imei1, d.imei2]).filter(Boolean),
      );
      const weights: number[] = [];
      for (const line of p.lines) {
        const v = s.variants.find((v) => v.id === line.variantId);
        ensure(
          v?.active &&
            s.models.some((m) => m.id === v.modelId && m.active) &&
            s.brands.some(
              (b) => b.id === modelFor(s, v.id)?.brandId && b.active,
            ),
          "Select an active product and variant.",
        );
        amount(line.rate, "Purchase rate", true);
        ensure(
          Number.isInteger(line.quantity) &&
            line.quantity > 0 &&
            line.quantity === line.devices.length,
          "Quantity must equal the number of physical devices.",
        );
        for (const d of line.devices) {
          amount(d.targetPrice ?? 0, "Target price", true);
          for (const value of [d.imei1, d.imei2]) {
            if (!value) continue;
            ensure(
              validImei(value),
              `IMEI ${value} must have 15 digits and a valid checksum.`,
            );
            ensure(
              !imeis.has(value),
              `IMEI ${value} already exists, including historical devices.`,
            );
            imeis.add(value);
          }
          ensure(d.imei1, "IMEI 1 is required for every device.");
          weights.push(line.rate);
        }
      }
      const subtotal = weights.reduce((a, b) => a + b, 0);
      ensure(
        p.discount < subtotal,
        "Discount must be less than the purchase subtotal.",
      );
      const total = subtotal - p.discount + p.incidental;
      amount(total, "Purchase total", true);
      ensure(p.paid === total, "Purchases must be paid in full immediately.");
      reference = createId("PUR");
      const costs = distribute(total, weights);
      let index = 0;
      const lines = p.lines.map((line) => {
        const deviceIds = line.devices.map((input) => {
          const id = createId("BT");
          s.devices.push({
            ...input,
            id,
            variantId: line.variantId,
            supplierId: p.supplierId,
            purchaseId: reference,
            cost: costs[index++],
            acquired: p.date,
            status: "In Stock",
            notes: p.notes,
          });
          event(id, "Purchased / Received", reference, "", p.date);
          return id;
        });
        return {
          variantId: line.variantId,
          quantity: line.quantity,
          rate: line.rate,
          deviceIds,
        };
      });
      s.purchases.push({
        id: reference,
        date: p.date,
        supplierId: p.supplierId,
        bill: p.bill,
        notes: p.notes,
        lines,
        subtotal,
        discount: p.discount,
        incidental: p.incidental,
        total,
        credits: 0,
        amendments: [],
      });
      ledger(p.supplierId, "Purchase", reference, 0, total, p.date);
      if (p.paid)
        pay(
          p.supplierId,
          p.paid,
          p.date,
          p.method,
          p.reference,
          `Payment at purchase ${reference}`,
          reference,
          p.paymentDetails,
        );
      break;
    }
    case "pay":
      reference = pay(
        command.supplierId,
        command.amount,
        command.date,
        command.method,
        command.reference,
        command.notes,
        command.purchaseId,
        command.paymentDetails,
      );
      break;
    case "sale": {
      const p = command.input;
      ensure(
        s.settings.paymentMethods.includes(p.method),
        "This payment method is disabled.",
      );
      validatePaymentDetails(
        p.method,
        p.received,
        p.reference,
        p.paymentDetails,
      );

      ensure(
        p.paymentMode !== "Credit sale" && !p.dueDate,
        "Credit sales are disabled.",
      );
      ensure(p.lines.length, "Add at least one device.");
      p.lines.forEach((line) => {
        amount(line.price, "Selling price", true);
        amount(line.discount, "Discount");
      });
      const discount =
        p.discount ?? p.lines.reduce((sum, line) => sum + line.discount, 0);
      const subtotal = p.lines.reduce((sum, line) => sum + line.price, 0);
      amount(subtotal, "Invoice total", true);
      amount(discount, "Discount");
      ensure(discount < subtotal, "Discount must be less than the subtotal.");
      const discounts = distribute(
        discount,
        p.lines.map((line) => line.price),
      );
      validDate(p.date);
      method(p.method);
      ensure(p.lines.length, "Add at least one device.");
      ensure(
        new Set(p.lines.map((l) => l.deviceId)).size === p.lines.length,
        "A device can appear only once per invoice.",
      );
      const lines = p.lines.map((input, index) => {
        const l = { ...input, discount: discounts[index] };
        const d = findDevice(l.deviceId);
        checkDeviceDate(d.id, p.date);
        ensure(d.status === "In Stock", `${d.imei1} is no longer available.`);
        ensure(p.date >= d.acquired, "Sale date cannot precede acquisition.");
        amount(l.price, "Selling price", true);
        amount(l.discount, "Discount");
        ensure(
          l.discount <= l.price,
          "Discount must be less than the selling price.",
        );
        return {
          ...l,
          cost: d.cost,
          description: deviceLabel(s, d),
          imei1: d.imei1,
          warranty: d.warranty,
        };
      });
      const total = lines.reduce((a, l) => a + l.price - l.discount, 0);
      amount(total, "Invoice total", true);
      amount(p.received, "Received amount");
      amount(p.tendered, "Tendered amount");
      ensure(p.received <= total, "Received amount exceeds the invoice total.");
      const customer = p.customerId
        ? s.customers?.find((c) => c.id === p.customerId && c.active)
        : undefined;
      ensure(!p.customerId || customer, "Select an active customer.");
      ensure(
        customer?.name.trim() &&
          validMobile(customer.phone) &&
          customer.address.trim(),
        "Customer name, valid mobile number and address are required.",
      );
      ensure(
        p.received === total && p.tendered === total,
        "Sales must be paid in full immediately.",
      );
      ensure(
        p.method !== "Cash" || p.tendered >= p.received,
        "Cash tendered is less than the amount collected.",
      );
      if (p.exchangeReturnId) {
        const r = s.returns.find(
          (r) => r.id === p.exchangeReturnId && r.kind === "Customer",
        );
        ensure(
          r && !r.exchangeSaleId && user.role === "Owner",
          "Exchange return is unavailable or already settled.",
        );
        ensure(p.date >= r.date, "Exchange sale cannot precede the return.");
      }
      reference = `${s.settings.invoicePrefix}-${String(s.settings.invoiceSequence).padStart(5, "0")}`;
      ensure(
        !s.sales.some((x) => x.id === reference),
        "Invoice number already exists. Update the sequence in settings.",
      );
      s.settings.invoiceSequence++;
      const { name, address, phone, warranty, terms } = s.settings;
      s.sales.push({
        ...p,
        id: reference,
        paymentDetails: cleanPaymentDetails(
          p.method,
          p.received,
          p.paymentDetails,
        ),
        customer: customer?.name ?? p.customer,
        phone: customer?.phone ?? p.phone,
        customerAddress: customer?.address ?? "",
        customerEmail: customer?.email ?? "",
        lines,
        total,
        status: "Completed",
        actor: user.id,
        invoice: {
          name,
          address,
          phone,
          logo: branding.logo.src,
          warranty,
          terms,
        },
      });
      for (const l of lines) {
        findDevice(l.deviceId).status = "Sold";
        event(l.deviceId, "Sold", reference, "", p.date);
      }
      if (p.received > 0)
        s.payments.push({
          id: createId("PAY"),
          date: p.date,
          kind: "Sales collection",
          saleId: reference,
          amount: p.received,
          customerId: customer?.id,
          method: p.method,
          reference: p.reference,
          paymentDetails: cleanPaymentDetails(
            p.method,
            p.received,
            p.paymentDetails,
          ),
          notes: "",
          allocations: [],
          openingAllocation: 0,
          advance: 0,
        });
      if (p.exchangeReturnId)
        s.returns.find((r) => r.id === p.exchangeReturnId)!.exchangeSaleId =
          reference;
      break;
    }
    case "customerReturn": {
      const p = command;
      validDate(p.date);
      method(p.method);
      ensure(p.reason.trim(), "Return reason is required.");
      const sale = s.sales.find((x) => x.id === p.saleId);
      ensure(
        sale && sale.status !== "Cancelled",
        "Original sale is unavailable.",
      );
      const line = sale.lines.find((l) => l.deviceId === p.deviceId);
      ensure(
        line && !returned(s, sale.id, p.deviceId),
        "This device has already been refunded or is not on the invoice.",
      );
      const d = findDevice(p.deviceId);
      checkDeviceDate(d.id, p.date);
      ensure(
        d.status === "Sold" && p.imei === d.imei1 && p.date >= sale.date,
        "Verify the physical IMEI and return date.",
      );
      amount(p.amount, "Refund", line.price - line.discount > 0);
      ensure(
        p.amount <= line.price - line.discount,
        "Refund exceeds the device’s eligible net sale amount.",
      );
      ensure(
        p.date >= latestSettlement(s, sale),
        "Return date cannot precede the invoice's latest settlement event.",
      );
      const before = saleSettlement(s, sale);
      const dueReduction = Math.min(before.due, p.amount);
      const cashRefund = p.amount - dueReduction;
      validatePaymentDetails(
        p.method,
        cashRefund,
        p.paymentReference ?? "",
        p.paymentDetails,
      );
      ensure(
        cashRefund <= before.netCollected,
        "Refund exceeds the invoice's remaining net collections.",
      );
      reference = createId("RET");
      s.returns.push({
        id: reference,
        kind: "Customer",
        date: p.date,
        deviceId: d.id,
        transactionId: sale.id,
        amount: p.amount,
        dueReduction,
        cashRefund,
        paymentDetails: cleanPaymentDetails(
          p.method,
          cashRefund,
          p.paymentDetails,
        ),
        paymentReference: p.paymentReference,
        reason: p.reason,
        method: p.method,
        actor: user.id,
      });
      d.status = "Quarantined";
      sale.status = sale.lines.every((l) => returned(s, sale.id, l.deviceId))
        ? "Returned"
        : "Partially Returned";
      if (cashRefund > 0)
        s.payments.push({
          id: createId("REF"),
          date: p.date,
          kind: "Customer refund",
          saleId: sale.id,
          amount: cashRefund,
          returnId: reference,
          paymentDetails: cleanPaymentDetails(
            p.method,
            cashRefund,
            p.paymentDetails,
          ),
          customerId: sale.customerId,
          method: p.method,
          reference: p.paymentReference || reference,
          notes: p.reason,
          allocations: [],
          openingAllocation: 0,
          advance: 0,
        });
      event(d.id, "Customer return · Quarantined", reference, p.reason, p.date);
      break;
    }
    case "supplierReturn": {
      const p = command;
      validatePaymentDetails(
        p.method,
        p.settlement === "Refund" ? p.amount : 0,
        p.paymentReference ?? "",
        p.paymentDetails,
      );
      validDate(p.date);
      method(p.method);
      const d = findDevice(p.deviceId);
      checkDeviceDate(d.id, p.date);
      ensure(
        ["In Stock", "Quarantined"].includes(d.status),
        "Only available or quarantined devices can be returned to a supplier.",
      );
      ensure(
        p.reason.trim() && p.date >= d.acquired,
        "A reason and valid return date are required.",
      );
      amount(p.amount, "Return amount", true);
      ensure(
        p.amount <= d.cost,
        "Return value cannot exceed acquisition cost.",
      );
      const purchase = s.purchases.find((x) => x.id === d.purchaseId)!;
      if (p.settlement === "Credit") {
        ensure(
          p.amount <= purchaseDue(s, purchase.id) &&
            p.amount <= supplierBalance(s, d.supplierId),
          "Credit exceeds the unpaid purchase balance. Choose a supplier refund instead.",
        );
        purchase.credits += p.amount;
      } else {
        ensure(
          purchaseDue(s, purchase.id) === 0,
          "Settle this purchase before recording a cash refund, or select supplier credit.",
        );
      }
      reference = createId("SR");
      s.returns.push({
        id: reference,
        kind: "Supplier",
        date: p.date,
        deviceId: d.id,
        transactionId: purchase.id,
        amount: p.amount,
        reason: p.reason,
        method: p.method,
        settlement: p.settlement,
        paymentDetails: cleanPaymentDetails(
          p.method,
          p.settlement === "Refund" ? p.amount : 0,
          p.paymentDetails,
        ),
        paymentReference: p.paymentReference,
        actor: user.id,
      });
      if (p.settlement === "Credit")
        ledger(
          d.supplierId,
          "Supplier return credit",
          reference,
          p.amount,
          0,
          p.date,
        );
      else
        s.payments.push({
          id: createId("REF"),
          date: p.date,
          kind: "Supplier refund",
          returnId: reference,
          paymentDetails: cleanPaymentDetails(
            p.method,
            p.settlement === "Refund" ? p.amount : 0,
            p.paymentDetails,
          ),
          supplierId: d.supplierId,
          amount: p.amount,
          method: p.method,
          reference: p.paymentReference || reference,
          notes: p.reason,
          allocations: [],
          openingAllocation: 0,
          advance: 0,
        });
      d.status = "Returned to Supplier";
      event(d.id, "Returned to supplier", reference, p.reason, p.date);
      break;
    }
    case "adjust": {
      const p = command;
      validDate(p.date);
      const d = findDevice(p.deviceId);
      checkDeviceDate(d.id, p.date);
      ensure(
        p.reason.trim() && p.date >= d.acquired,
        "A reason and valid adjustment date are required.",
      );
      const transitions: Record<
        typeof p.action,
        { from: DeviceStatus[]; to: DeviceStatus }
      > = {
        Quarantine: { from: ["In Stock"], to: "Quarantined" },
        "Release after inspection": { from: ["Quarantined"], to: "In Stock" },
        "Write off": { from: ["In Stock", "Quarantined"], to: "Written Off" },
        Recover: { from: ["Written Off"], to: "Quarantined" },
      };
      const t = transitions[p.action];
      ensure(
        t.from.includes(d.status),
        `Cannot ${p.action.toLowerCase()} a ${d.status.toLowerCase()} device.`,
      );
      reference = createId("ADJ");
      s.adjustments.push({
        id: reference,
        deviceId: d.id,
        date: p.date,
        type: p.action,
        reason: p.reason,
        from: d.status,
        to: t.to,
        actor: user.id,
      });
      d.status = t.to;
      event(d.id, p.action, reference, p.reason, p.date);
      break;
    }
    case "cancelSale": {
      const p = command;
      validDate(p.date);
      const sale = s.sales.find((x) => x.id === p.saleId);
      ensure(
        sale?.status === "Completed" && p.reason.trim(),
        "Only an unreturned completed sale can be cancelled; a reason is required.",
      );
      ensure(
        !sale.exchangeReturnId && p.date >= sale.date,
        "Reverse exchanges through their linked return workflow.",
      );
      for (const l of sale.lines)
        ensure(
          findDevice(l.deviceId).status === "Sold",
          "Device lifecycle prevents this cancellation.",
        );
      ensure(
        p.date >= latestSettlement(s, sale),
        "Cancellation date cannot precede the invoice's latest settlement event.",
      );
      for (const l of sale.lines) checkDeviceDate(l.deviceId, p.date);
      const settlement = saleSettlement(s, sale);
      const refundMethod = p.method ?? sale.method;
      method(refundMethod);
      validatePaymentDetails(
        refundMethod,
        settlement.netCollected,
        p.reference ?? "",
        p.paymentDetails,
      );
      sale.cancellation = {
        date: p.date,
        reason: p.reason,
        dueCleared: settlement.due,
        refunded: settlement.netCollected,
        method: refundMethod,
        reference: p.reference,
        paymentDetails: cleanPaymentDetails(
          refundMethod,
          settlement.netCollected,
          p.paymentDetails,
        ),
      };
      reference = sale.id;
      sale.status = "Cancelled";
      for (const l of sale.lines) {
        findDevice(l.deviceId).status = "In Stock";
        event(
          l.deviceId,
          "Sale cancelled · Stock restored",
          reference,
          p.reason,
          p.date,
        );
      }
      if (settlement.netCollected > 0)
        s.payments.push({
          id: createId("REF"),
          date: p.date,
          kind: "Customer refund",
          saleId: sale.id,
          amount: settlement.netCollected,
          customerId: sale.customerId,
          method: refundMethod,
          reference: p.reference || reference,
          paymentDetails: cleanPaymentDetails(
            refundMethod,
            settlement.netCollected,
            p.paymentDetails,
          ),
          notes: p.reason,
          allocations: [],
          openingAllocation: 0,
          advance: 0,
        });
      break;
    }
    case "amendPurchase": {
      const p = command;
      validDate(p.date);
      const purchase = s.purchases.find((x) => x.id === p.purchaseId);
      ensure(
        purchase && p.reason.trim() && p.date >= purchase.date,
        "Purchase, reason and valid correction date are required.",
      );
      const devices = s.devices.filter((d) => d.purchaseId === p.purchaseId);
      ensure(
        devices.every(
          (d) =>
            d.status === "In Stock" &&
            !s.events.some((e) => e.deviceId === d.id && e.title === "Sold"),
        ),
        "Purchase corrections are blocked once a device has been sold or left available stock.",
      );
      amount(p.total, "Corrected total", true);
      ensure(
        p.total >= paidPurchase(s, purchase.id) + purchase.credits,
        "Corrected total cannot be below settled amounts.",
      );
      const difference = p.total - purchase.total;
      purchase.amendments.push({
        date: p.date,
        reason: p.reason,
        oldTotal: purchase.total,
        newTotal: p.total,
      });
      const costs = distribute(
        p.total,
        devices.map((d) => d.cost),
      );
      devices.forEach((d, i) => {
        d.cost = costs[i];
        event(d.id, "Purchase cost corrected", purchase.id, p.reason, p.date);
      });
      purchase.total = p.total;
      ledger(
        purchase.supplierId,
        "Purchase correction",
        purchase.id,
        Math.max(0, -difference),
        Math.max(0, difference),
        p.date,
      );
      reference = purchase.id;
      break;
    }
    case "supplier": {
      const r = {
        ...command.record,
        phone: normalizeMobile(command.record.phone),
      };
      ensure(r.name.trim(), "Supplier name is required.");
      amount(r.opening, "Opening balance");
      validDate(r.openingDate);
      const old = s.suppliers.find((x) => x.id === r.id);
      if (old) {
        ensure(
          old.opening === r.opening && old.openingDate === r.openingDate,
          "Posted opening balances cannot be overwritten.",
        );
        Object.assign(old, r);
      } else {
        ensure(r.opening === 0, "Supplier opening balances are disabled.");
        s.suppliers.push(r);
        if (r.opening)
          ledger(r.id, "Opening balance", r.id, 0, r.opening, r.openingDate);
      }
      reference = r.id;
      break;
    }
    case "brand": {
      const r = command.record;
      ensure(r.name.trim(), "Brand name is required.");
      ensure(
        !s.brands.some(
          (b) =>
            b.id !== r.id &&
            b.name.toLowerCase() === r.name.trim().toLowerCase(),
        ),
        "This brand already exists.",
      );
      const old = s.brands.find((x) => x.id === r.id);
      if (old) Object.assign(old, r);
      else s.brands.push(r);
      reference = r.id;
      break;
    }
    case "model": {
      const r = command.record;
      ensure(
        r.name.trim() && s.brands.some((b) => b.id === r.brandId),
        "Model name and brand are required.",
      );
      ensure(
        !s.models.some(
          (m) =>
            m.id !== r.id &&
            m.brandId === r.brandId &&
            m.name.toLowerCase() === r.name.trim().toLowerCase(),
        ),
        "This model already exists for the brand.",
      );
      const old = s.models.find((x) => x.id === r.id);
      if (old) Object.assign(old, r);
      else s.models.push(r);
      reference = r.id;
      break;
    }
    case "variant": {
      const r = command.record;
      ensure(
        s.models.some((m) => m.id === r.modelId) &&
          r.storage.trim() &&
          r.color.trim(),
        "Model, ROM and color are required.",
      );
      amount(r.suggestedPrice, "Suggested price");
      const signature = (v: typeof r) =>
        [v.modelId, v.storage, v.color, v.region, v.ram, v.code, v.attributes]
          .join("|")
          .toLowerCase();
      ensure(
        !s.variants.some((v) => v.id !== r.id && signature(v) === signature(r)),
        "This variant combination already exists.",
      );
      const old = s.variants.find((x) => x.id === r.id);
      if (old) Object.assign(old, r);
      else s.variants.push(r);
      reference = r.id;
      break;
    }
    case "settings": {
      const r = command.record;
      ensure(
        r.name.trim() && /^[A-Z0-9-]+$/i.test(r.invoicePrefix),
        "Business name and a valid invoice prefix are required.",
      );
      ensure(
        Number.isInteger(r.invoiceSequence) && r.invoiceSequence > 0,
        "Invoice sequence must be a positive integer.",
      );
      ensure(
        r.currency === "BDT" && r.timezone === "Asia/Dhaka",
        "Currency must be BDT and timezone must be Asia/Dhaka.",
      );
      ensure(
        r.paymentMethods.length > 0 &&
          r.paymentMethods.every((m) =>
            ["Cash", "Bank transfer", "Mobile wallet"].includes(m),
          ),
        "Enable at least one supported payment method.",
      );
      ensure(
        Number.isInteger(r.lowStock) &&
          r.lowStock >= 0 &&
          r.aging.length === 3 &&
          r.aging.every(
            (n, i) => Number.isInteger(n) && n > (r.aging[i - 1] ?? 0),
          ),
        "Use a valid stock threshold and three increasing age boundaries.",
      );
      ensure(!r.allowAdvances, "Supplier advances are disabled.");
      s.settings = r;
      reference = "Business settings";
      break;
    }
    case "user": {
      const r = command.record;
      ensure(
        r.name.trim() && ["Owner", "Sales Staff"].includes(r.role),
        "Name and valid role are required.",
      );
      const old = s.users.find((x) => x.id === r.id);
      if (old) Object.assign(old, r);
      else s.users.push(r);
      ensure(
        s.users.some((u) => u.active && u.role === "Owner"),
        "At least one owner must remain active.",
      );
      reference = r.id;
      break;
    }
  }
  if (s.customerRevision) s.customerLedger = buildCustomerLedger(s);
  s.processed.push(key);
  s.audit.push({
    id: createId("AUD"),
    date: now,
    action: command.type,
    reference,
    reason: "reason" in command ? command.reason : "",
    actor: user.id,
  });
  return { state: s, reference };
}
