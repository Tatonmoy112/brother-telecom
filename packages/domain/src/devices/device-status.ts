import { DomainError } from "../errors.js";

export const DEVICE_STATUSES = [
  "in_stock",
  "sold",
  "quarantined",
  "written_off",
  "returned_to_supplier",
  "voided",
] as const;
export type DeviceStatus = (typeof DEVICE_STATUSES)[number];

/** What a command does to a phone. Each trigger has one fixed result for each status it may start from. */
export const DEVICE_TRIGGERS = [
  "sale",
  "sale_cancelled",
  "customer_return",
  "customer_return_restock",
  "quarantine",
  "release",
  "write_off",
  "recover",
  "supplier_return",
  "return_voided",
  "purchase_voided",
  "opening_stock_voided",
  "supplier_return_voided_to_stock",
  "supplier_return_voided_to_quarantine",
] as const;
export type DeviceTrigger = (typeof DEVICE_TRIGGERS)[number];

export const DEVICE_EVENT_TYPES = [
  "purchased",
  "opening_stock",
  "sold",
  "sale_cancelled",
  "customer_return",
  "quarantined",
  "released",
  "written_off",
  "recovered",
  "returned_to_supplier",
  "return_voided",
  "purchase_voided",
  "opening_stock_voided",
  "supplier_return_voided",
  "corrected",
] as const;
export type DeviceEventType = (typeof DEVICE_EVENT_TYPES)[number];

type Move = {
  /** The event type written to `device_events` (document 06 §4.5). */
  readonly event: DeviceEventType;
  /** The status after the move, for each status the move may start from. Any other start is refused. */
  readonly to: Partial<Record<DeviceStatus, DeviceStatus>>;
};

/**
 * The device life cycle (SRS §4, §7.4, §8.1). This table is the whole rule: a move that is not in
 * it does not exist. The database repeats it as the check `device_events_move_ck`.
 */
const MOVES = {
  sale: { event: "sold", to: { in_stock: "sold" } },
  sale_cancelled: { event: "sale_cancelled", to: { sold: "in_stock" } },
  customer_return: { event: "customer_return", to: { sold: "quarantined" } },
  customer_return_restock: { event: "customer_return", to: { sold: "in_stock" } },
  quarantine: { event: "quarantined", to: { in_stock: "quarantined" } },
  release: { event: "released", to: { quarantined: "in_stock" } },
  write_off: {
    event: "written_off",
    to: { in_stock: "written_off", quarantined: "written_off" },
  },
  recover: { event: "recovered", to: { written_off: "quarantined" } },
  supplier_return: {
    event: "returned_to_supplier",
    to: { in_stock: "returned_to_supplier", quarantined: "returned_to_supplier" },
  },
  return_voided: { event: "return_voided", to: { quarantined: "sold", in_stock: "sold" } },
  purchase_voided: { event: "purchase_voided", to: { in_stock: "voided" } },
  opening_stock_voided: { event: "opening_stock_voided", to: { in_stock: "voided" } },
  supplier_return_voided_to_stock: {
    event: "supplier_return_voided",
    to: { returned_to_supplier: "in_stock" },
  },
  supplier_return_voided_to_quarantine: {
    event: "supplier_return_voided",
    to: { returned_to_supplier: "quarantined" },
  },
} as const satisfies Record<DeviceTrigger, Move>;

/** The status a phone has after `trigger`, or `INVALID_DEVICE_STATE` when the life cycle forbids it. */
export const nextDeviceStatus = (from: DeviceStatus, trigger: DeviceTrigger): DeviceStatus => {
  const move: Move = MOVES[trigger];
  const to = move.to[from];
  if (to === undefined) {
    throw new DomainError("INVALID_DEVICE_STATE");
  }
  return to;
};

/** The `device_events.type` recorded for a trigger. */
export const eventTypeFor = (trigger: DeviceTrigger): DeviceEventType => MOVES[trigger].event;
