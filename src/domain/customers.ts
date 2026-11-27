import type { CustomerLedgerEntry, DemoState, Sale } from "./types";
import { paymentDescription } from "./payment-details";

export const CUSTOMER_REVISION = 1;
const dhakaDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function normalizeMobile(value: string) {
  const digits = value.replace(/[\s()+.-]/g, "");
  return digits.startsWith("880") ? `0${digits.slice(3)}` : digits;
}
export function validMobile(value: string) {
  return /^01[3-9]\d{8}$/.test(normalizeMobile(value));
}
export function settlementDate() {
  return dhakaDate.format(new Date());
}
export function cancellationDate(s: DemoState, sale: Sale) {
  return (
    sale.cancellation?.date ??
    s.payments.find((p) => p.saleId === sale.id && p.kind === "Customer refund")
      ?.date ??
    sale.date
  );
}
export function allocatedTo(p: DemoState["payments"][number], saleId: string) {
  return p.kind === "Customer collection"
    ? (p.customerAllocations ?? [])
        .filter((a) => a.saleId === saleId)
        .reduce((sum, a) => sum + a.amount, 0)
    : p.kind === "Sales collection" && p.saleId === saleId
      ? p.amount
      : 0;
}
/** Public document fields only; payment notes and acquisition data never leave the workspace. */
export function invoicePayments(s: DemoState, sale: Sale) {
  return s.payments
    .flatMap((p) => {
      const collected = allocatedTo(p, sale.id);
      const refunded =
        p.kind === "Customer refund" && p.saleId === sale.id ? p.amount : 0;
      return collected || refunded
        ? [
            {
              id: p.id,
              date: p.date,
              type: refunded
                ? "Cash refund"
                : p.kind === "Sales collection"
                  ? "Original payment"
                  : "Later collection",
              amount: collected || refunded,
              method: p.method,
              reference: p.reference || p.id,
              details: paymentDescription(p.paymentDetails, true),
            },
          ]
        : [];
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}
/** All monetary settlement views, including historical reports, share this calculation. */
export function saleSettlement(
  s: DemoState,
  sale: Sale,
  asOf = settlementDate(),
) {
  const posted = sale.date <= asOf;
  const collections = s.payments
    .filter((p) => p.date <= asOf)
    .reduce((sum, p) => sum + allocatedTo(p, sale.id), 0);
  const refunds = s.payments
    .filter(
      (p) =>
        p.kind === "Customer refund" && p.saleId === sale.id && p.date <= asOf,
    )
    .reduce((sum, p) => sum + p.amount, 0);
  const returns = s.returns.filter(
    (r) =>
      r.kind === "Customer" && r.transactionId === sale.id && r.date <= asOf,
  );
  const returnValue = returns.reduce((sum, r) => sum + r.amount, 0);
  const dueReduction = returns.reduce(
    (sum, r) => sum + (r.dueReduction ?? 0),
    0,
  );
  const cancelled =
    sale.status === "Cancelled" && cancellationDate(s, sale) <= asOf;
  const netCollected = collections - refunds;
  const due = posted
    ? Math.max(0, (cancelled ? 0 : sale.total - returnValue) - netCollected)
    : 0;
  const overdue = due > 0 && !!sale.dueDate && sale.dueDate < asOf;
  const status =
    due === 0
      ? "Paid"
      : overdue
        ? "Overdue"
        : collections > 0
          ? "Partially Paid"
          : "Unpaid";
  return {
    asOf,
    initial: posted ? sale.received : 0,
    later: collections - (posted ? sale.received : 0),
    collections,
    refunds,
    returnValue,
    dueReduction,
    netCollected,
    due,
    overdue,
    status,
    cancelled,
  };
}
export function customerBalance(
  s: DemoState,
  customerId: string,
  asOf = settlementDate(),
) {
  return s.sales
    .filter((sale) => sale.customerId === customerId)
    .reduce((sum, sale) => sum + saleSettlement(s, sale, asOf).due, 0);
}
export function latestSettlement(s: DemoState, sale: Sale) {
  return [
    sale.date,
    ...s.payments
      .filter(
        (p) =>
          allocatedTo(p, sale.id) > 0 ||
          (p.kind === "Customer refund" && p.saleId === sale.id),
      )
      .map((p) => p.date),
    ...s.returns
      .filter((r) => r.kind === "Customer" && r.transactionId === sale.id)
      .map((r) => r.date),
    ...(sale.cancellation ? [sale.cancellation.date] : []),
  ]
    .sort()
    .at(-1)!;
}
/** Stable source-based entries: collections never add revenue or replace historical entries. */
export function buildCustomerLedger(s: DemoState): CustomerLedgerEntry[] {
  const rows: CustomerLedgerEntry[] = [];
  for (const sale of s.sales.filter((sale) => sale.customerId)) {
    const add = (
      key: string,
      date: string,
      type: string,
      reference: string,
      debit: number,
      credit: number,
    ) => {
      if (debit || credit)
        rows.push({
          id: `CL:${sale.id}:${key}`,
          customerId: sale.customerId!,
          saleId: sale.id,
          date,
          type,
          reference,
          debit,
          credit,
        });
    };
    add("sale", sale.date, "Invoice", sale.id, sale.total, 0);
    for (const p of s.payments) {
      const value = allocatedTo(p, sale.id);
      if (value) add(p.id, p.date, p.kind, p.id, 0, value);
      if (p.kind === "Customer refund" && p.saleId === sale.id)
        add(p.id, p.date, "Cash refund", p.id, p.amount, 0);
    }
    for (const r of s.returns.filter(
      (r) => r.kind === "Customer" && r.transactionId === sale.id,
    ))
      add(r.id, r.date, "Return credit", r.id, 0, r.amount);
    if (sale.status === "Cancelled")
      add(
        "cancel",
        cancellationDate(s, sale),
        "Cancellation credit",
        sale.id,
        0,
        sale.total,
      );
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

/** Independent migration: original invoice wording and money remain untouched. */
export function migrateCustomers(
  previous: DemoState,
  includeNewHistory = false,
): DemoState {
  if (
    (previous.customerRevision ?? 0) >= CUSTOMER_REVISION &&
    !includeNewHistory
  )
    return previous;
  const s = structuredClone(previous);
  s.customers ??= [];
  const used = new Set(s.customers.map((c) => c.id));
  let sequence = 0;
  for (const sale of s.sales) {
    if (sale.customerId) continue;
    const originalName = sale.customer.trim();
    const phone = normalizeMobile(sale.phone);
    const anonymous =
      !originalName || /^walk[ -]?in(?: customer)?$/i.test(originalName);
    if (anonymous && !validMobile(phone)) continue;
    const name = anonymous ? `Customer ${phone}` : originalName;
    const existing = validMobile(phone)
      ? s.customers.find((c) => c.phone && normalizeMobile(c.phone) === phone)
      : undefined;
    if (existing) sale.customerId = existing.id;
    else {
      let id: string;
      do {
        id = `CUSTOMER-M1-${++sequence}`;
      } while (used.has(id));
      used.add(id);
      s.customers.push({
        id,
        name,
        phone: validMobile(phone) ? phone : "",
        email: "",
        address: "",
        notes: "",
        active: true,
      });
      sale.customerId = id;
    }
  }
  s.customerLedger = buildCustomerLedger(s);
  s.customerRevision = CUSTOMER_REVISION;
  validateCustomers(s);
  return s;
}

export function validateCustomers(s: DemoState) {
  const require = (ok: boolean, message: string) => {
    if (!ok) throw new Error(message);
  };
  const customers = s.customers ?? [];
  require(customers.every(
    (c) => !!c.name.trim() && typeof c.active === "boolean",
  ), "Invalid customer contact.");
  require(new Set(customers.map((c) => c.id)).size ===
    customers.length, "Duplicate customer identifier.");
  const phones = customers
    .filter((c) => c.phone)
    .map((c) => normalizeMobile(c.phone));
  require(phones.every(validMobile) &&
    new Set(phones).size ===
      phones.length, "Invalid or duplicate customer mobile.");
  for (const p of s.payments.filter((p) => p.kind === "Customer collection")) {
    const allocations = p.customerAllocations ?? [];
    require(new Set(allocations.map((a) => a.saleId)).size ===
      allocations.length, "Repeated customer collection allocation.");
    require(p.amount > 0 &&
      Number.isSafeInteger(p.amount) &&
      allocations.reduce((sum, a) => sum + a.amount, 0) ===
        p.amount, "Customer collection does not reconcile.");
    require(allocations.every(
      (a) =>
        Number.isSafeInteger(a.amount) &&
        a.amount > 0 &&
        s.sales.some(
          (sale) =>
            sale.id === a.saleId &&
            sale.customerId === p.customerId &&
            sale.date <= p.date,
        ),
    ), "Invalid customer collection allocation.");
  }
  for (const sale of s.sales) {
    require(!sale.customerId ||
      customers.some(
        (c) => c.id === sale.customerId,
      ), "Missing linked customer.");
    require(Number.isSafeInteger(sale.received) &&
      sale.received >= 0 &&
      sale.received <= sale.total, "Invalid initial customer payment.");
    if (sale.received < sale.total)
      require(!!sale.customerId &&
        sale.paymentMode === "Credit sale" &&
        !!sale.dueDate &&
        sale.dueDate >= sale.date &&
        validMobile(sale.phone), "Invalid credit terms.");
    const totals = saleSettlement(s, sale);
    require(totals.netCollected >= 0 &&
      totals.netCollected <=
        (sale.status === "Cancelled"
          ? 0
          : sale.total -
            totals.returnValue), "Customer settlements exceed invoice value.");
    require(s.payments
      .filter((p) => p.kind === "Sales collection" && p.saleId === sale.id)
      .reduce((sum, p) => sum + p.amount, 0) ===
      sale.received, "Original collection does not reconcile.");
    if (sale.customerId) {
      const ledger = (s.customerLedger ?? []).filter(
        (l) => l.saleId === sale.id,
      );
      require(ledger.reduce((sum, l) => sum + l.debit - l.credit, 0) ===
        totals.due, "Customer ledger does not reconcile.");
    }
  }
  for (const r of s.returns.filter(
    (r) => r.kind === "Customer" && r.dueReduction !== undefined,
  )) {
    require(Number.isSafeInteger(r.dueReduction) &&
      r.dueReduction! >= 0 &&
      Number.isSafeInteger(r.cashRefund) &&
      r.cashRefund! >= 0 &&
      r.dueReduction! + r.cashRefund! ===
        r.amount, "Return settlement split does not reconcile.");
    require(s.payments
      .filter(
        (p) =>
          p.kind === "Customer refund" &&
          (p.returnId ?? p.reference) === r.id &&
          p.saleId === r.transactionId,
      )
      .reduce((sum, p) => sum + p.amount, 0) ===
      r.cashRefund, "Return cash refund does not reconcile.");
  }
  const expected = buildCustomerLedger(s);
  require(JSON.stringify(s.customerLedger ?? []) ===
    JSON.stringify(
      expected,
    ), "Customer ledger entries do not match their source transactions.");
}
