import { withPaymentTracking } from "./payment-tracking";
import { migrateCustomers } from "../../src/domain/customers";
import { enrichSeed } from "./seed-expansion";
import { makeImei, today, transact } from "../../src/domain/engine";
import type { Command, DemoState, Method } from "../../src/domain/types";

export function createLegacySeed(anchor = today()): DemoState {
  const day = (offset: number) =>
    new Date(Date.parse(`${anchor}T12:00:00Z`) - offset * 86400000)
      .toISOString()
      .slice(0, 10);
  let s: DemoState = {
    version: 1,
    initialized: anchor,
    suppliers: [],
    brands: [],
    models: [],
    variants: [],
    devices: [],
    events: [],
    purchases: [],
    sales: [],
    payments: [],
    ledger: [],
    returns: [],
    adjustments: [],
    audit: [],
    processed: [],
    users: [
      {
        id: "owner",
        name: "Arif Rahman",
        role: "Owner",
        active: true,
        permissions: ["*"],
      },
      {
        id: "staff",
        name: "Nadia Akter",
        role: "Sales Staff",
        active: true,
        permissions: ["sales"],
      },
    ],
    settings: {
      name: "Brother Telecom",
      address: "Level 3, Bashundhara City, Panthapath, Dhaka",
      phone: "+880 1712-345678",
      logo: "",
      currency: "BDT",
      timezone: "Asia/Dhaka",
      invoicePrefix: "BT",
      invoiceSequence: 1001,
      paymentMethods: ["Cash", "Bank transfer", "Mobile wallet"],
      warranty:
        "Warranty as specified for each device. Keep your original invoice.",
      terms:
        "Please check the device and IMEI before leaving the shop. Returns are subject to inspection.",
      lowStock: 3,
      aging: [30, 60, 90],
      allowAdvances: false,
      attributes: {
        Storage: ["64 GB", "128 GB", "256 GB", "512 GB", "1 TB"],
        Color: ["Silver", "Black", "Blue", "White", "Titanium"],
        Region: ["Global", "Indian", "USA", "Japanese", "Chinese"],
        RAM: ["6 GB", "8 GB", "12 GB", "16 GB"],
      },
    },
  };
  let count = 0;
  let idCount = 1;
  const run = (command: Command, actor = "owner") => {
    const result = transact(
      s,
      actor,
      withPaymentTracking(
        command,
        command.type === "cancelSale"
          ? s.sales.find((sale) => sale.id === command.saleId)?.method
          : undefined,
      ),
      `seed-${count++}`,
      (prefix) => `${prefix}-${String(idCount++).padStart(5, "0")}`,
    );
    s = result.state;
    return result.reference;
  };
  const names = [
    "Dhaka Mobile House",
    "Gadget Source BD",
    "Metro Telecom",
    "Smart Link Traders",
    "Prime Mobile Distribution",
  ];
  names.forEach((name, i) =>
    run({
      type: "supplier",
      record: {
        id: `supplier-${i + 1}`,
        name,
        contact: [
          "Rafiq Ahmed",
          "Hasan Ali",
          "Imran Hossain",
          "Sajid Khan",
          "Tanvir Islam",
        ][i],
        phone: `0171000000${i + 1}`,
        address: [
          "Bashundhara City, Dhaka",
          "Motaleb Plaza, Dhaka",
          "Eastern Plaza, Dhaka",
          "Jamuna Future Park, Dhaka",
          "Agrabad, Chattogram",
        ][i],
        notes:
          "Wholesale supply partner. Confirm model and region availability before ordering.",
        active: true,
        opening: 0,
        openingDate: day(120),
      },
    }),
  );
  ["Apple", "Samsung", "Google", "Xiaomi", "OnePlus"].forEach((name, i) =>
    run({
      type: "brand",
      record: { id: `brand-${i + 1}`, name, active: true },
    }),
  );
  [
    "iPhone 17 Pro",
    "Galaxy S25 Ultra",
    "Pixel 10",
    "Redmi Note 14 Pro",
    "OnePlus 13",
  ].forEach((name, i) =>
    run({
      type: "model",
      record: {
        id: `model-${i + 1}`,
        brandId: `brand-${i + 1}`,
        name,
        notes: "IMEI-tracked smartphone",
        active: true,
        image: "",
      },
    }),
  );
  const variants = [
    ["model-1", "256 GB", "Silver", "Global", "8 GB", 11000000],
    ["model-1", "512 GB", "Black", "USA", "8 GB", 14200000],
    ["model-2", "256 GB", "Titanium", "Global", "12 GB", 11200000],
    ["model-3", "128 GB", "Black", "Global", "12 GB", 6800000],
    ["model-4", "256 GB", "Blue", "Indian", "8 GB", 3400000],
    ["model-5", "256 GB", "Black", "Global", "12 GB", 7800000],
  ] as const;
  variants.forEach(
    ([modelId, storage, color, region, ram, suggestedPrice], i) =>
      run({
        type: "variant",
        record: {
          id: `variant-${i + 1}`,
          modelId,
          storage,
          color,
          region,
          ram,
          code: "",
          suggestedPrice,
          active: true,
          attributes: "",
        },
      }),
  );
  let deviceNumber = 1;
  const purchase = (
    supplierId: string,
    variantId: string,
    qty: number,
    rate: number,
    _paid: number,
    offset: number,
    _method: Method = "Bank transfer",
  ) => {
    void _method;
    return run({
      type: "purchase",
      input: {
        supplierId,
        date: day(offset),
        bill: `BILL-${String(count).padStart(4, "0")}`,
        notes: "",
        discount: 0,
        incidental: 0,
        paid: rate * qty,
        method: "Cash",
        reference: "",
        lines: [
          {
            variantId,
            rate,
            quantity: qty,
            devices: Array.from({ length: qty }, () => ({
              targetPrice: rate + 1000000,
              imei1: makeImei(deviceNumber++),
              imei2: "",
              serial: "",
              condition: "New",
              warranty: "12 months service warranty",
            })),
          },
        ],
      },
    });
  };
  for (let i = 0; i < 5; i++)
    purchase(
      `supplier-${i + 1}`,
      "variant-1",
      2,
      10000000,
      i === 0 ? 12000000 : i === 1 ? 20000000 : i === 2 ? 0 : 10000000,
      [0, 8, 18, 42, 95][i],
    );
  purchase("supplier-2", "variant-2", 2, 13000000, 13000000, 14);
  purchase("supplier-3", "variant-3", 4, 10000000, 20000000, 7);
  purchase("supplier-4", "variant-4", 4, 6000000, 24000000, 5);
  purchase("supplier-5", "variant-5", 5, 2900000, 14500000, 35);
  purchase("supplier-1", "variant-6", 3, 7000000, 10000000, 63);
  function sell(
    variantId: string,
    price: number,
    offset: number,
    customer: string,
    method: Method,
    actor = "staff",
  ) {
    const d = s.devices.find(
      (d) => d.variantId === variantId && d.status === "In Stock",
    )!;
    const sale = run(
      {
        type: "saleEntry",
        newCustomer: {
          name: customer,
          phone: `018${String(count).padStart(8, "0")}`,
          address: "Dhaka",
          email: "",
          notes: "",
        },
        input: {
          date: day(offset),
          customer,
          phone: "01812345678",
          lines: [{ deviceId: d.id, price, discount: 0 }],
          received: price,
          tendered: price,
          method,
          reference: "",
        },
      },
      actor,
    );
    return { sale, device: d.id };
  }
  sell("variant-3", 11200000, 0, "Farhan Ahmed", "Bank transfer");
  sell("variant-4", 6800000, 0, "Sadia Islam", "Cash");
  sell("variant-5", 3400000, 1, "Walk-in customer", "Mobile wallet");
  sell("variant-6", 7800000, 3, "Mahmud Hasan", "Cash");
  const r = sell("variant-4", 6800000, 2, "Rashed Karim", "Cash");
  run({
    type: "customerReturn",
    saleId: r.sale,
    deviceId: r.device,
    imei: s.devices.find((d) => d.id === r.device)!.imei1,
    amount: 6800000,
    reason: "Customer reported a display issue. Awaiting inspection.",
    method: "Cash",
    date: day(1),
  });
  const damaged = s.devices.find(
    (d) => d.variantId === "variant-5" && d.status === "In Stock",
  )!;
  run({
    type: "adjust",
    deviceId: damaged.id,
    action: "Quarantine",
    reason: "Packaging damage; inspection required.",
    date: day(1),
  });
  const supplierDevice = s.devices.find(
    (d) => d.variantId === "variant-5" && d.status === "In Stock",
  )!;
  run({
    type: "supplierReturn",
    deviceId: supplierDevice.id,
    amount: supplierDevice.cost,
    settlement: "Refund",
    reason: "Factory defect confirmed by supplier.",
    method: "Bank transfer",
    date: day(1),
  });
  (s.customers ?? []).forEach((customer, index) => {
    const oldId = customer.id;
    customer.id = `CUSTOMER-M1-${index + 1}`;
    s.sales.forEach((sale) => {
      if (sale.customerId === oldId) sale.customerId = customer.id;
    });
    s.payments.forEach((payment) => {
      if (payment.customerId === oldId) payment.customerId = customer.id;
    });
  });
  return s;
}

const seedCache = new Map<string, DemoState>();
export function createSeed(anchor = today()): DemoState {
  if (!seedCache.has(anchor))
    seedCache.set(
      anchor,
      migrateCustomers(enrichSeed(createLegacySeed(anchor), anchor)),
    );
  return structuredClone(seedCache.get(anchor)!);
}
