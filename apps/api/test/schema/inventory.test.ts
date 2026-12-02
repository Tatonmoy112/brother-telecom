import {
  DEVICE_EVENT_TYPES,
  DEVICE_STATUSES,
  DEVICE_TRIGGERS,
  type DeviceStatus,
  eventTypeFor,
  nextDeviceStatus,
} from "@bt/domain";
import { describe, expect, it } from "vitest";

import {
  app,
  expectRefused,
  insertPurchasedDevice,
  insertSupplier,
  insertUser,
  insertVariant,
  newId,
  newImei,
  unique,
} from "../support/database.js";

const UNIQUE = "23505";
const CHECK = "23514";
const FOREIGN_KEY = "23503";
const DENIED = "42501";

const insertBatch = async (user: string): Promise<string> => {
  const id = newId();
  await app.query(
    `insert into import_batches (id, batch_no, kind, file_name, file_sha256, status, started_at, row_count, created_by)
     values ($1, $2, 'opening_stock', 'stock.xlsx', $3, 'validated', now(), 1, $4)`,
    [id, `IMP-${unique()}`, Buffer.from(id), user],
  );
  return id;
};

type DeviceOverrides = Partial<{
  source: string;
  supplier: string | null;
  purchase: string | null;
  batch: string | null;
  cost: number;
  target: number;
  status: string;
}>;

/** Inserts a device, taking everything not overridden from a real purchased device's parents. */
const insertDevice = async (overrides: DeviceOverrides = {}): Promise<unknown> => {
  const base = await insertPurchasedDevice();
  const pick = <Value>(key: keyof DeviceOverrides, fallback: Value): Value =>
    key in overrides ? (overrides[key] as Value) : fallback;
  return app.query(
    `insert into devices (id, code, variant_id, source, supplier_id, purchase_id, opening_batch_id, cost_minor,
                          target_price_minor, acquired_on, status, last_event_on, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, '2026-11-20', $10, '2026-11-20', $11)`,
    [
      newId(),
      `DEV-${unique()}`,
      base.variant,
      pick("source", "purchase"),
      pick("supplier", base.supplier),
      pick("purchase", base.purchase),
      pick("batch", null),
      pick("cost", 9_500_000),
      pick("target", 11_000_000),
      pick("status", "in_stock"),
      base.user,
    ],
  );
};

describe("devices (document 06 §4.5)", () => {
  it("stores a purchased phone", async () => {
    const { device } = await insertPurchasedDevice();
    const { rows } = await app.query(
      `select status, condition, version from devices where id = $1`,
      [device],
    );
    expect(rows[0]).toEqual({ status: "in_stock", condition: "new", version: 1 });
  });

  it("stores opening stock with and without a supplier, and with no purchase", async () => {
    const user = await insertUser({ role: "owner" });
    const batch = await insertBatch(user);
    await insertDevice({ source: "opening_stock", purchase: null, batch });
    await insertDevice({ source: "opening_stock", purchase: null, batch, supplier: null });
  });

  it.each([
    ["a purchased phone without a purchase", { purchase: null }],
    ["a purchased phone without a supplier", { supplier: null }],
    ["opening stock without a batch", { source: "opening_stock", purchase: null }],
    ["a source that does not exist", { source: "gift" }],
  ] as const)("refuses %s", async (_name, overrides) => {
    await expectRefused(insertDevice(overrides), { code: CHECK, constraint: "devices_source_ck" });
  });

  it("refuses a purchased phone that also names an opening-stock batch", async () => {
    const user = await insertUser({ role: "owner" });
    await expectRefused(insertDevice({ batch: await insertBatch(user) }), {
      code: CHECK,
      constraint: "devices_source_ck",
    });
  });

  it("refuses opening stock that names a purchase", async () => {
    const user = await insertUser({ role: "owner" });
    await expectRefused(insertDevice({ source: "opening_stock", batch: await insertBatch(user) }), {
      code: CHECK,
      constraint: "devices_source_ck",
    });
  });

  // The copied supplier is tied to the purchase's supplier by a composite foreign key (review DB-15).
  it("refuses a purchased phone whose supplier is not its purchase's supplier", async () => {
    const user = await insertUser({ role: "owner" });
    await expectRefused(insertDevice({ supplier: await insertSupplier(user) }), {
      code: FOREIGN_KEY,
      constraint: "devices_purchase_supplier_fk",
    });
  });

  it.each([
    ["a cost of zero", { cost: 0 }, "devices_cost_ck"],
    ["a cost above the ceiling of one money field", { cost: 1_000_000_001 }, "devices_cost_ck"],
    ["a target price of zero", { target: 0 }, "devices_target_price_ck"],
    ["a target price above the ceiling", { target: 1_000_000_001 }, "devices_target_price_ck"],
    ["a status that does not exist", { status: "lost" }, "devices_status_ck"],
  ] as const)("refuses %s", async (_name, overrides, constraint) => {
    await expectRefused(insertDevice(overrides), { code: CHECK, constraint });
  });

  it("accepts a cost exactly at the ceiling", async () => {
    await insertDevice({ cost: 1_000_000_000, target: 1_000_000_000 });
  });

  it("lets the application change only the columns its commands change", async () => {
    const { device, variant } = await insertPurchasedDevice();
    await app.query(
      `update devices set status = 'quarantined', last_event_on = '2026-11-21', version = version + 1,
                          variant_id = $2, target_price_minor = 10500000 where id = $1`,
      [device, variant],
    );
    for (const change of [
      "code = 'DEV-X'",
      "acquired_on = '2020-01-01'",
      "purchase_id = null",
      "notes = 'x'",
    ]) {
      await expectRefused(app.query(`update devices set ${change} where id = $1`, [device]), {
        code: DENIED,
      });
    }
    await expectRefused(app.query(`delete from devices where id = $1`, [device]), { code: DENIED });
  });
});

describe("device_imeis: unique among rows in force (document 06 §4.5)", () => {
  const addImei = (device: string, slot: number, imei: string): Promise<unknown> =>
    app.query(`insert into device_imeis (id, device_id, slot, imei) values ($1, $2, $3, $4)`, [
      newId(),
      device,
      slot,
      imei,
    ]);
  const release = (device: string, slot: number): Promise<unknown> =>
    app.query(
      `update device_imeis set released_at = now() where device_id = $1 and slot = $2 and released_at is null`,
      [device, slot],
    );

  it("holds an IMEI in each of the two slots", async () => {
    const { device } = await insertPurchasedDevice();
    await addImei(device, 1, newImei());
    await addImei(device, 2, newImei());
  });

  it("refuses an IMEI already on another phone, in the same slot or the other one", async () => {
    const [first, second] = [await insertPurchasedDevice(), await insertPurchasedDevice()];
    const imei = newImei();
    await addImei(first.device, 1, imei);

    for (const slot of [1, 2]) {
      await expectRefused(addImei(second.device, slot, imei), {
        code: UNIQUE,
        constraint: "device_imeis_imei_uq",
      });
    }
  });

  // Edge-case review E2-04: a voided purchase or a corrected IMEI frees the number.
  it("accepts an IMEI on another phone once the first row is released", async () => {
    const [first, second] = [await insertPurchasedDevice(), await insertPurchasedDevice()];
    const imei = newImei();
    await addImei(first.device, 1, imei);
    await release(first.device, 1);
    await addImei(second.device, 1, imei);
  });

  it("allows one IMEI in force per phone and slot, with released rows kept beside it", async () => {
    const { device } = await insertPurchasedDevice();
    await addImei(device, 1, newImei());
    await expectRefused(addImei(device, 1, newImei()), {
      code: UNIQUE,
      constraint: "device_imeis_device_slot_uq",
    });

    await release(device, 1);
    await addImei(device, 1, newImei());
    const { rows } = await app.query<{ total: bigint; active: bigint }>(
      `select count(*) as total, count(*) filter (where released_at is null) as active
         from device_imeis where device_id = $1`,
      [device],
    );
    expect(rows[0]).toEqual({ total: 2n, active: 1n });
  });

  it.each([
    ["14 digits", "35693803564380", "device_imeis_imei_ck"],
    ["16 digits", "3569380356438091", "device_imeis_imei_ck"],
    ["a letter", "35693803564380A", "device_imeis_imei_ck"],
  ])("refuses an IMEI of %s", async (_name, imei, constraint) => {
    const { device } = await insertPurchasedDevice();
    await expectRefused(addImei(device, 1, imei), { code: CHECK, constraint });
  });

  it("refuses a third slot", async () => {
    const { device } = await insertPurchasedDevice();
    await expectRefused(addImei(device, 3, newImei()), {
      code: CHECK,
      constraint: "device_imeis_slot_ck",
    });
  });

  it("lets the application release a row but never delete or rewrite one", async () => {
    const { device } = await insertPurchasedDevice();
    await addImei(device, 1, newImei());
    await expectRefused(
      app.query(`update device_imeis set imei = $2 where device_id = $1`, [device, newImei()]),
      {
        code: DENIED,
      },
    );
    await expectRefused(app.query(`delete from device_imeis where device_id = $1`, [device]), {
      code: DENIED,
    });
  });
});

describe("device_events: the life cycle as a database check (document 06 §4.5, SRS §4)", () => {
  type Move = readonly [type: string, from: string | null, to: string];
  const key = ([type, from, to]: Move): string => `${type}|${from ?? "null"}|${to}`;

  // The allowed moves come from the domain rule itself, so the two are compared with each other.
  const allowedMoves = (): Map<string, Move> => {
    const moves: Move[] = [
      ["purchased", null, "in_stock"],
      ["opening_stock", null, "in_stock"],
      ["corrected", "in_stock", "in_stock"],
      ["corrected", "quarantined", "quarantined"],
    ];
    for (const trigger of DEVICE_TRIGGERS) {
      for (const from of DEVICE_STATUSES) {
        try {
          moves.push([eventTypeFor(trigger), from, nextDeviceStatus(from, trigger)]);
        } catch {
          // Not a move the life cycle allows.
        }
      }
    }
    return new Map(moves.map((move) => [key(move), move]));
  };

  let version = 100;
  const record = (device: string, user: string, [type, from, to]: Move): Promise<unknown> =>
    app.query(
      `insert into device_events (id, device_id, device_version, event_on, type, from_status, to_status,
                                  ref_type, ref_id, created_by)
       values ($1, $2, $3, '2026-11-21', $4, $5, $6, 'adjustment', $7, $8)`,
      [newId(), device, version++, type, from, to, newId(), user],
    );

  it("accepts every move the domain rule allows", async () => {
    const { device, user } = await insertPurchasedDevice();
    const allowed = [...allowedMoves().values()];
    expect(allowed.length).toBeGreaterThan(20);
    for (const move of allowed) {
      await record(device, user, move);
    }
  });

  it("refuses every other combination of event type, status before and status after", async () => {
    const { device, user } = await insertPurchasedDevice();
    const allowed = allowedMoves();
    const before: (DeviceStatus | null)[] = [null, ...DEVICE_STATUSES];
    const everyMove = DEVICE_EVENT_TYPES.flatMap((type) =>
      before.flatMap((from) => DEVICE_STATUSES.map((to): Move => [type, from, to])),
    );
    const forbidden = everyMove.filter((move) => !allowed.has(key(move)));

    // Several hundred statements: sent a few at a time, so the test stays quick on a busy server.
    for (let start = 0; start < forbidden.length; start += 12) {
      await Promise.all(
        forbidden.slice(start, start + 12).map((move) =>
          expect(record(device, user, move), key(move)).rejects.toMatchObject({
            code: CHECK,
            constraint: "device_events_move_ck",
          }),
        ),
      );
    }
    expect(forbidden).toHaveLength(everyMove.length - allowed.size);
    expect(everyMove).toHaveLength(DEVICE_EVENT_TYPES.length * 7 * DEVICE_STATUSES.length);
  }, 90_000);

  it("refuses an event type that does not exist", async () => {
    const { device, user } = await insertPurchasedDevice();
    await expectRefused(record(device, user, ["teleported", "in_stock", "sold"]), {
      code: CHECK,
      constraint: "device_events_move_ck",
    });
  });

  // The order of a phone's history is its version, assigned under the row lock (review DB-16).
  it("gives each event of a phone its own version", async () => {
    const { device, user } = await insertPurchasedDevice();
    const insert = (): Promise<unknown> =>
      app.query(
        `insert into device_events (id, device_id, device_version, event_on, type, from_status, to_status,
                                    ref_type, ref_id, created_by)
         values ($1, $2, 1, '2026-11-20', 'purchased', null, 'in_stock', 'purchase', $3, $4)`,
        [newId(), device, newId(), user],
      );
    await insert();
    await expectRefused(insert(), { code: UNIQUE, constraint: "device_events_device_version_uq" });
  });

  it("is append-only for the application", async () => {
    await expectRefused(app.query(`update device_events set notes = 'x'`), { code: DENIED });
    await expectRefused(app.query(`delete from device_events`), { code: DENIED });
  });
});

describe("stock_adjustments", () => {
  type Adjustment = readonly [action: string, from: string, to: string, loss: number];
  const adjust = async (
    [action, from, to, loss]: Adjustment,
    reason = "Checked",
  ): Promise<unknown> => {
    const { device, user } = await insertPurchasedDevice();
    return app.query(
      `insert into stock_adjustments (id, adjustment_no, device_id, adjusted_on, action, from_status,
                                      to_status, reason, loss_minor, created_by)
       values ($1, $2, $3, '2026-11-21', $4, $5, $6, $7, $8, $9)`,
      [newId(), `ADJ-${unique()}`, device, action, from, to, reason, loss, user],
    );
  };

  it.each<Adjustment>([
    ["quarantine", "in_stock", "quarantined", 0],
    ["release", "quarantined", "in_stock", 0],
    ["write_off", "in_stock", "written_off", 9_500_000],
    ["write_off", "quarantined", "written_off", 9_500_000],
    ["recover", "written_off", "quarantined", -9_500_000],
  ])("accepts %s from %s to %s with a loss of %i", async (...adjustment) => {
    await adjust(adjustment);
  });

  it.each<Adjustment>([
    ["write_off", "in_stock", "written_off", 0],
    ["write_off", "in_stock", "written_off", -1],
    ["quarantine", "in_stock", "quarantined", 500],
    ["recover", "written_off", "quarantined", 9_500_000],
    ["recover", "written_off", "in_stock", -9_500_000],
    ["release", "in_stock", "in_stock", 0],
    ["quarantine", "sold", "quarantined", 0],
    ["destroy", "in_stock", "written_off", 9_500_000],
  ])("refuses %s from %s to %s with a loss of %i", async (...adjustment) => {
    await expectRefused(adjust(adjustment), {
      code: CHECK,
      constraint: "stock_adjustments_action_ck",
    });
  });

  it("refuses a blank reason", async () => {
    await expectRefused(adjust(["quarantine", "in_stock", "quarantined", 0], "  "), {
      code: CHECK,
      constraint: "stock_adjustments_reason_ck",
    });
  });
});

describe("stock_verifications and their scans", () => {
  const start = async (): Promise<{ id: string; user: string }> => {
    const user = await insertUser({ role: "owner" });
    const id = newId();
    await app.query(
      `insert into stock_verifications (id, verification_no, started_at, created_by) values ($1, $2, now(), $3)`,
      [id, `VER-${unique()}`, user],
    );
    return { id, user };
  };
  const CLOSE = `closed_at = now(), expected_count = 10, matched_count = 8, missing_count = 1,
                 unexpected_count = 0, changed_count = 1`;

  it("opens with no counts and closes with all five", async () => {
    const { id } = await start();
    expect(
      (await app.query(`update stock_verifications set ${CLOSE} where id = $1`, [id])).rowCount,
    ).toBe(1);
  });

  it.each([
    [
      "counts while it is still open",
      "expected_count = 10, matched_count = 8, missing_count = 1, unexpected_count = 0, changed_count = 1",
    ],
    ["a close without counts", "closed_at = now()"],
    ["a close with one count missing", CLOSE.replace("changed_count = 1", "changed_count = null")],
  ])("refuses %s", async (_name, change) => {
    const { id } = await start();
    await expectRefused(app.query(`update stock_verifications set ${change} where id = $1`, [id]), {
      code: CHECK,
      constraint: "stock_verifications_counts_ck",
    });
  });

  it("keeps each scanned IMEI once per session, and only known results", async () => {
    const { id } = await start();
    const imei = newImei();
    const scan = (result: string): Promise<unknown> =>
      app.query(
        `insert into stock_verification_scans (id, verification_id, imei, result) values ($1, $2, $3, $4)`,
        [newId(), id, imei, result],
      );
    await scan("not_registered");
    await expectRefused(scan("not_registered"), {
      code: UNIQUE,
      constraint: "stock_verification_scans_verification_imei_uq",
    });
    await expectRefused(
      app.query(
        `insert into stock_verification_scans (id, verification_id, imei, result) values ($1, $2, $3, 'maybe')`,
        [newId(), id, newImei()],
      ),
      { code: CHECK, constraint: "stock_verification_scans_result_ck" },
    );
  });

  it("lets the application replace a session's scans, but not move its start", async () => {
    const { id } = await start();
    await app.query(`delete from stock_verification_scans where verification_id = $1`, [id]);
    await expectRefused(
      app.query(`update stock_verifications set started_at = now() where id = $1`, [id]),
      {
        code: DENIED,
      },
    );
  });
});

describe("a phone's variant", () => {
  it("must exist", async () => {
    const user = await insertUser({ role: "owner" });
    const { device } = await insertPurchasedDevice();
    await expectRefused(
      app.query(`update devices set variant_id = $2 where id = $1`, [device, newId()]),
      {
        code: FOREIGN_KEY,
        constraint: "devices_variant_id_fk",
      },
    );
    await app.query(`update devices set variant_id = $2 where id = $1`, [
      device,
      await insertVariant(user),
    ]);
  });
});
