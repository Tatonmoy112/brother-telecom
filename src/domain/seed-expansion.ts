import { migrateCustomers, validateCustomers } from "./customers";
import {
  makeImei,
  purchaseDue,
  supplierAdvance,
  supplierBalance,
  today,
  transact,
  validImei,
} from "./engine";
import type { Command, DemoState, Method } from "./types";

export const SEED_REVISION = 2;
export const LEGACY_SUPPLIER_NOTE =
  "Fictional supplier for client demonstration.";
const supplierNote =
  "Wholesale supply partner. Confirm model and region availability before ordering.";
const supplierDetails = [
  [
    "City Connect Distribution",
    "Shahriar Kabir",
    "01841002001",
    "Multiplan Center, Elephant Road, Dhaka",
  ],
  [
    "Eastern Gadget Supply",
    "Nusrat Jahan",
    "01921002002",
    "GEC Circle, Chattogram",
  ],
  ["North Star Telecom", "Mehedi Hasan", "01731002003", "Zindabazar, Sylhet"],
  [
    "Capital Mobile Traders",
    "Faisal Ahmed",
    "01681002004",
    "Baitul Mukarram Market, Dhaka",
  ],
  [
    "Orbit Device Distribution",
    "Ayesha Rahman",
    "01861002005",
    "New Market, Rajshahi",
  ],
  [
    "Unity Mobile Supply",
    "Rakib Chowdhury",
    "01951002006",
    "KDA Avenue, Khulna",
  ],
  [
    "South Link Electronics",
    "Sabbir Hossain",
    "01781002007",
    "Kandirpar, Cumilla",
  ],
];
const catalog = [
  ["Apple", "iPhone 16", 82000],
  ["Apple", "iPhone 16 Pro", 124000],
  ["Samsung", "Galaxy S24 Ultra", 96000],
  ["Samsung", "Galaxy A56", 43000],
  ["Google", "Pixel 9 Pro", 78000],
  ["Google", "Pixel 8a", 41000],
  ["Xiaomi", "Redmi Note 13 Pro", 26000],
  ["Xiaomi", "POCO X7 Pro", 34000],
  ["OnePlus", "OnePlus 12", 67000],
  ["OnePlus", "OnePlus Nord 4", 38000],
  ["Nothing", "Phone (3a)", 35000],
  ["Motorola", "Edge 50", 32000],
  ["Samsung", "Galaxy A36", 32000],
] as const;
const customers = [
  "Adnan Rahman",
  "Tasnim Akter",
  "Sakib Hasan",
  "Nabila Islam",
  "Arman Chowdhury",
  "Maliha Khan",
  "Samiul Ahmed",
  "Nafisa Karim",
  "Fahim Hossain",
  "Sumaiya Rahman",
  "Raihan Kabir",
  "Ishrat Jahan",
  "Tahmid Anwar",
  "Mushfiq Alam",
  "Sanjida Noor",
  "Rifat Mahmud",
  "Walk-in customer",
  "Zarin Tasnim",
  "Shuvo Das",
  "Mariam Sultana",
];

/** Check both generated and retained records before a staged enrichment is saved. */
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

/** Add a fixed, isolated activity pack; never consume the original walkthrough stock. */
export function enrichSeed(previous: DemoState, anchor = today()): DemoState {
  if ((previous.seedRevision ?? 1) >= SEED_REVISION) return previous;
  let state = structuredClone(previous);
  const owner = state.users.find(
    (user) => user.active && user.role === "Owner",
  );
  if (!owner)
    throw new Error(
      "An active Owner account is required to update workspace records.",
    );
  const staff =
    state.users.find(
      (user) =>
        user.active &&
        user.role === "Sales Staff" &&
        user.permissions.includes("sales"),
    ) ?? owner;
  const day = (offset: number) =>
    new Date(Date.parse(`${anchor}T12:00:00Z`) - offset * 86400000)
      .toISOString()
      .slice(0, 10);
  const usedIds = new Set(
    Object.values(state)
      .filter(Array.isArray)
      .flatMap((records) =>
        records.map((record: { id?: string }) => record.id).filter(Boolean),
      ),
  );
  let nextId = 1,
    nextCommand = 1,
    nextImei = 60000;
  const id = (prefix = "ID") => {
    let value: string;
    do {
      value = `${prefix}-WS2-${String(nextId++).padStart(5, "0")}`;
    } while (usedIds.has(value));
    usedIds.add(value);
    return value;
  };
  const usedImeis = new Set(
    state.devices
      .flatMap((device) => [device.imei1, device.imei2])
      .filter(Boolean),
  );
  const imei = () => {
    let value: string;
    do {
      value = makeImei(nextImei++);
    } while (usedImeis.has(value));
    usedImeis.add(value);
    return value;
  };
  const methods = state.settings.paymentMethods;
  const method = (index: number): Method => methods[index % methods.length];
  if (!methods.length)
    throw new Error(
      "Configure at least one payment method before updating workspace records.",
    );
  function run(command: Command, offset: number, actor = owner!.id) {
    let key: string;
    do {
      key = `workspace-seed-2-${nextCommand++}`;
    } while (state.processed.includes(key));
    const result = transact(state, actor, command, key, id);
    state = result.state;
    // Seeded history describes its historical transaction date, not import day.
    state.audit.at(-1)!.date = day(offset);
    return result.reference;
  }
  state.suppliers.forEach((supplier) => {
    if (supplier.notes === LEGACY_SUPPLIER_NOTE) supplier.notes = supplierNote;
  });
  const suppliers = supplierDetails.map(
    ([name, contact, phone, address], index) => {
      const supplierId = id("SUP");
      run(
        {
          type: "supplier",
          record: {
            id: supplierId,
            name,
            contact,
            phone,
            address,
            active: true,
            notes: [
              "Weekly wholesale shipments; verify region codes on receipt.",
              "Payment references required for bank settlements.",
              "Mixed-brand supplier; confirm warranty terms per shipment.",
            ][index % 3],
            opening: index === 0 ? 1800000 : index === 3 ? 2750000 : 0,
            openingDate: day(90),
          },
        },
        90,
      );
      return supplierId;
    },
  );
  const variants: string[] = [];
  catalog.forEach(([brandName, name, sellingPrice], index) => {
    let brand = state.brands.find(
      (record) => record.name.toLowerCase() === brandName.toLowerCase(),
    );
    if (brand && !brand.active) return;
    if (!brand) {
      const brandId = id("BR");
      run(
        {
          type: "brand",
          record: { id: brandId, name: brandName, active: true },
        },
        90,
      );
      brand = state.brands.find((record) => record.id === brandId)!;
    }
    let model = state.models.find(
      (record) =>
        record.brandId === brand!.id &&
        record.name.toLowerCase() === name.toLowerCase(),
    );
    if (model && !model.active) return;
    if (!model) {
      const modelId = id("MOD");
      run(
        {
          type: "model",
          record: {
            id: modelId,
            name,
            brandId: brand.id,
            active: true,
            image: "",
            notes: `${brandName} smartphone. Confirm storage, regional specification and warranty before invoicing.`,
          },
        },
        90,
      );
      model = state.models.find((record) => record.id === modelId)!;
    }
    for (let option = 0; option < (index < 8 ? 3 : 2); option++) {
      const variantId = id("VAR");
      run(
        {
          type: "variant",
          record: {
            id: variantId,
            modelId: model.id,
            storage: ["128 GB", "256 GB", "512 GB"][option],
            color: ["Black", "Blue", "White"][(index + option) % 3],
            region: ["Global", "Indian", "USA"][option],
            ram: brandName === "Apple" ? "" : option === 0 ? "8 GB" : "12 GB",
            code: `BT-${String(index + 6).padStart(2, "0")}-${option + 1}`,
            suggestedPrice: (sellingPrice + option * 6500) * 100,
            active: true,
            attributes: option === 1 ? "Dual SIM" : "",
          },
        },
        90,
      );
      variants.push(variantId);
    }
  });
  if (!variants.length)
    throw new Error(
      "No active products are available for additional workspace records.",
    );
  const addedDevices = new Set<string>(),
    reserved = new Set<string>();
  const purchases = new Map<number, string>(),
    sales = new Map<number, string>(),
    returns = new Map<number, string>();
  const jobs: { offset: number; priority: number; action: () => void }[] = [];
  const schedule = (offset: number, priority: number, action: () => void) =>
    jobs.push({ offset: Math.max(0, offset), priority, action });
  const purchaseDevice = (index: number) =>
    state.devices.find((device) => device.purchaseId === purchases.get(index))!;
  for (let index = 0; index < 50; index++) {
    const offset = 89 - Math.floor((index * 88) / 49);
    schedule(offset, 0, () => {
      const variant = state.variants.find(
        (record) => record.id === variants[index % variants.length],
      )!;
      const quantity = index < 22 ? 5 : 4;
      const rate =
        Math.round(
          (variant.suggestedPrice * (0.82 + (index % 4) * 0.015)) / 100,
        ) * 100;
      const discount = index % 5 === 0 ? 125000 : 0;
      const incidental = index % 3 === 0 ? 75000 : 0;
      const total = rate * quantity - discount + incidental;
      const paid =
        index % 4 === 0
          ? total
          : index % 4 === 1
            ? Math.floor(total * 0.6)
            : index % 4 === 2
              ? Math.floor(total * 0.35)
              : 0;
      const reference = run(
        {
          type: "purchase",
          input: {
            supplierId: suppliers[index % suppliers.length],
            date: day(offset),
            bill: `INV-${day(offset).replaceAll("-", "")}-${String(index + 101)}`,
            notes: [
              "Weekly stock replenishment. Quantity and IMEIs checked on receipt.",
              "Courier delivery received; accessories checked against supplier bill.",
              "Regional specification and warranty verified before shelving.",
            ][index % 3],
            discount,
            incidental,
            paid,
            method: method(index + 1),
            reference: paid ? `SETTLEMENT-${String(index + 101)}` : "",
            lines: [
              {
                variantId: variant.id,
                quantity,
                rate,
                devices: Array.from({ length: quantity }, (_, deviceIndex) => ({
                  imei1: imei(),
                  imei2: (index + deviceIndex) % 3 ? imei() : "",
                  serial: `BT${day(offset).replaceAll("-", "")}${String(index * 5 + deviceIndex + 101).padStart(5, "0")}`,
                  condition: index % 11 === 0 ? "Used" : "New",
                  warranty:
                    index % 11 === 0
                      ? "30 days service warranty"
                      : index % 2
                        ? "12 months service warranty"
                        : "12 months supplier warranty",
                })),
              },
            ],
          },
        },
        offset,
      );
      purchases.set(index, reference);
      const devices = state.devices.filter(
        (device) => device.purchaseId === reference,
      );
      devices.forEach((device) => addedDevices.add(device.id));
      if ([8, 9, 10, 11, 12, 13].includes(index)) reserved.add(devices[0].id);
    });
    if (index % 5 === 2 && index % 4 !== 0)
      schedule(offset - 7, 2, () => {
        const purchase = state.purchases.find(
          (record) => record.id === purchases.get(index),
        )!;
        const amount = Math.floor(purchaseDue(state, purchase.id) / 3);
        if (amount)
          run(
            {
              type: "pay",
              supplierId: purchase.supplierId,
              purchaseId: purchase.id,
              amount,
              date: day(Math.max(0, offset - 7)),
              method: method(index),
              reference: `PAYMENT-${String(index + 301)}`,
              notes:
                "Scheduled supplier settlement against the referenced bill.",
            },
            Math.max(0, offset - 7),
          );
      });
  }
  schedule(88, 2, () => {
    const purchase = state.purchases.find(
      (record) => record.id === purchases.get(0),
    )!;
    run(
      {
        type: "amendPurchase",
        purchaseId: purchase.id,
        total: purchase.total + 45000,
        date: day(88),
        reason:
          "Courier charge added after receipt of the final supplier bill.",
      },
      88,
    );
  });
  schedule(70, 2, () =>
    run(
      {
        type: "pay",
        supplierId: suppliers[0],
        amount: 600000,
        date: day(70),
        method: method(1),
        reference: "OPENING-SETTLEMENT-01",
        notes: "Part settlement of the opening account balance.",
      },
      70,
    ),
  );
  for (let index = 0; index < 95; index++) {
    const offset = 85 - Math.floor((index * 85) / 94);
    schedule(offset, 3, () => {
      const stock = state.devices.filter(
        (device) =>
          addedDevices.has(device.id) &&
          !reserved.has(device.id) &&
          device.status === "In Stock" &&
          device.acquired <= day(offset),
      );
      const quantity = index % 7 === 0 ? 2 : 1;
      if (stock.length < quantity)
        throw new Error(
          "Insufficient stock while preparing workspace activity.",
        );
      const start = (index * 7) % stock.length;
      const lines = Array.from({ length: quantity }, (_, line) => {
        const device = stock[(start + line) % stock.length];
        const variant = state.variants.find(
          (record) => record.id === device.variantId,
        )!;
        const price = Math.max(
          variant.suggestedPrice,
          Math.ceil((device.cost * 1.1) / 10000) * 10000,
        );
        return {
          deviceId: device.id,
          price,
          discount: index % 6 === 0 ? 50000 : 0,
        };
      });
      const total = lines.reduce(
        (sum, line) => sum + line.price - line.discount,
        0,
      );
      while (
        state.sales.some(
          (sale) =>
            sale.id ===
            `${state.settings.invoicePrefix}-${String(state.settings.invoiceSequence).padStart(5, "0")}`,
        )
      )
        state.settings.invoiceSequence++;
      const exchangeReturnId = index === 40 ? returns.get(36) : undefined;
      const reference = run(
        {
          type: "sale",
          input: {
            date: day(offset),
            customer: customers[index % customers.length],
            phone:
              index % customers.length === 16
                ? ""
                : `01${[7, 8, 9, 6][index % 4]}${String(23001000 + index * 137).padStart(8, "0")}`,
            lines,
            received: total,
            tendered:
              method(index) === "Cash"
                ? Math.ceil(total / 100000) * 100000
                : total,
            method: method(index),
            reference:
              method(index) === "Cash"
                ? ""
                : `TXN-${day(offset).replaceAll("-", "")}-${index + 401}`,
            ...(exchangeReturnId ? { exchangeReturnId } : {}),
          },
        },
        offset,
        exchangeReturnId || index % 4 === 0 ? owner.id : staff.id,
      );
      // Historical seed invoices use text branding; do not duplicate a large
      // locally uploaded logo across 95 additional snapshots in localStorage.
      state.sales.find((sale) => sale.id === reference)!.invoice.logo = "";
      sales.set(index, reference);
    });
    if ([8, 22, 36, 50, 64, 78].includes(index)) {
      schedule(offset - 2, 4, () => {
        const sale = state.sales.find(
          (record) => record.id === sales.get(index),
        )!;
        const line = sale.lines[0];
        returns.set(
          index,
          run(
            {
              type: "customerReturn",
              saleId: sale.id,
              deviceId: line.deviceId,
              imei: line.imei1,
              amount: line.price - line.discount,
              reason:
                index === 36
                  ? "Customer requested a different storage capacity."
                  : "Customer reported an intermittent charging issue; inspection required.",
              method: sale.method,
              date: day(offset - 2),
            },
            offset - 2,
          ),
        );
      });
      if ([8, 22, 50].includes(index))
        schedule(offset - 4, 5, () => {
          const record = state.returns.find(
            (record) => record.id === returns.get(index),
          )!;
          run(
            {
              type: "adjust",
              deviceId: record.deviceId,
              action: "Release after inspection",
              reason:
                "Charging, display and battery tests passed. Cleared for resale.",
              date: day(offset - 4),
            },
            offset - 4,
          );
        });
    }
    if ([15, 45, 75].includes(index))
      schedule(offset - 1, 4, () =>
        run(
          {
            type: "cancelSale",
            saleId: sales.get(index)!,
            reason:
              "Invoice reversed before collection; customer changed the selected model.",
            date: day(offset - 1),
          },
          offset - 1,
        ),
      );
  }
  for (const index of [8, 9]) {
    const offset = 89 - Math.floor((index * 88) / 49) - 3;
    schedule(offset, 4, () => {
      const device = purchaseDevice(index);
      run(
        {
          type: "supplierReturn",
          deviceId: device.id,
          amount: device.cost,
          settlement: index === 8 ? "Refund" : "Credit",
          reason:
            "Camera module failed incoming quality inspection; supplier accepted the return.",
          method: method(1),
          date: day(offset),
        },
        offset,
      );
    });
  }
  for (const index of [10, 11, 12, 13]) {
    const received = 89 - Math.floor((index * 88) / 49);
    schedule(received - 2, 4, () =>
      run(
        {
          type: "adjust",
          deviceId: purchaseDevice(index).id,
          action: index === 10 || index === 12 ? "Write off" : "Quarantine",
          reason:
            index === 10 || index === 12
              ? "Water damage confirmed during inspection; removed from saleable stock."
              : "Screen touch response requires bench inspection.",
          date: day(received - 2),
        },
        received - 2,
      ),
    );
    if (index === 10 || index === 13)
      schedule(received - 4, 5, () =>
        run(
          {
            type: "adjust",
            deviceId: purchaseDevice(index).id,
            action: index === 10 ? "Recover" : "Release after inspection",
            reason:
              index === 10
                ? "Recovered following board repair; final inspection pending."
                : "Display and touch tests passed; released to saleable stock.",
            date: day(received - 4),
          },
          received - 4,
        ),
      );
  }
  jobs
    .sort((a, b) => b.offset - a.offset || a.priority - b.priority)
    .forEach((job) => job.action());
  // The customer upgrade and activity pack may be applied in either order.
  if (state.customerRevision) state = migrateCustomers(state, true);
  validateWorkspace(state);
  state.seedRevision = SEED_REVISION;
  return state;
}
