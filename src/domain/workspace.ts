import { CUSTOMER_REVISION } from "./customers";
import { today } from "./engine";
import type { DemoState } from "./types";
import { branding } from "../lib/branding";

/** Business records are created only by actions in the workspace. */
export function createEmptyWorkspace(anchor = today()): DemoState {
  return {
    version: 1,
    customerRevision: CUSTOMER_REVISION,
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
    customers: [],
    customerLedger: [],
    users: [
      {
        id: "owner",
        name: "Owner",
        role: "Owner",
        active: true,
        permissions: ["*"],
      },
      {
        id: "staff",
        name: "Sales Staff",
        role: "Sales Staff",
        active: true,
        permissions: ["sales"],
      },
    ],
    settings: {
      name: branding.name,
      address: "",
      phone: "",
      logo: branding.logo.src,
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
}

/** Clear records without changing accounts, business preferences, or numbering. */
export function clearWorkspace(previous: DemoState): DemoState {
  return {
    ...createEmptyWorkspace(),
    users: structuredClone(previous.users),
    settings: structuredClone(previous.settings),
  };
}
