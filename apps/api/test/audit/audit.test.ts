import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { AuditService } from "../../src/modules/audit/services/audit.service.js";
import type { AuditEntry } from "../../src/modules/audit/services/audit.service.js";
import { runInRequest, setRequestActor } from "../../src/platform/context/request-context.js";
import type { Database } from "../../src/platform/db/database.js";
import { DATABASE } from "../../src/platform/db/db.module.js";
import { startApp } from "../support/app.js";
import { app as appRole, expectRefused, insertUser, newId } from "../support/database.js";

// Document 08 §1.2 `Audit.record`, document 09 §7, ADR-0010: an audit entry is written inside the
// transaction of the change it describes, so one exists if and only if the other does.

const server = await startApp();
const audit = server.app.get(AuditService);
const db = server.app.get<Database>(DATABASE);

type StoredEntry = {
  actor_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  reference: string;
  reason: string;
  before: unknown;
  after: unknown;
  request_id: string;
  ip: string | null;
  occurred_at: Date;
};

const stored = async (requestId: string): Promise<StoredEntry[]> => {
  const result = await appRole.query<StoredEntry>(
    `select actor_id, action, entity_type, entity_id, reference, reason, before, after,
            request_id, host(ip) as ip, occurred_at
       from audit_log where request_id = $1 order by id`,
    [requestId],
  );
  return result.rows;
};

const newRequestId = (): string => `audit-test-${newId()}`;

const entry = (overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  action: "customer.update",
  entityType: "customer",
  entityId: newId(),
  reference: "CUS-000042",
  ...overrides,
});

/** Runs the work as a signed-in user's request would. */
const asRequest = async <T>(
  context: { requestId: string; ip?: string; actor?: string },
  work: () => Promise<T>,
): Promise<T> =>
  runInRequest({ requestId: context.requestId, ip: context.ip ?? "203.0.113.5" }, async () => {
    if (context.actor !== undefined) {
      setRequestActor(context.actor);
    }
    return work();
  });

describe("AuditService.record", () => {
  it("writes one row with what was given and who, from where and under which request", async () => {
    const actor = await insertUser({ role: "owner" });
    const requestId = newRequestId();
    const given = entry({
      reason: "Customer changed their number",
      before: { phone: "01711111111" },
      after: { phone: "01722222222" },
    });
    const started = Date.now();

    await asRequest({ requestId, actor, ip: "203.0.113.9" }, () =>
      db.transaction((tx) => audit.record(tx, given)),
    );

    const rows = await stored(requestId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actor_id: actor,
      action: "customer.update",
      entity_type: "customer",
      entity_id: given.entityId,
      reference: "CUS-000042",
      reason: "Customer changed their number",
      before: { phone: "01711111111" },
      after: { phone: "01722222222" },
      request_id: requestId,
      ip: "203.0.113.9",
    });
    // The time is the database's own.
    expect(Math.abs((rows[0]?.occurred_at.getTime() ?? 0) - started)).toBeLessThan(60_000);
  });

  it("fills in what is optional: no entity, no reason, no before or after", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();

    await asRequest({ requestId, actor }, () =>
      db.transaction((tx) =>
        audit.record(tx, { action: "export.download", entityType: "export", reference: "" }),
      ),
    );

    expect((await stored(requestId))[0]).toMatchObject({
      entity_id: null,
      reference: "",
      reason: "",
      before: null,
      after: null,
    });
  });

  it("exists if the change committed", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();

    await asRequest({ requestId, actor }, () => db.transaction((tx) => audit.record(tx, entry())));

    expect(await stored(requestId)).toHaveLength(1);
  });

  it("does not exist if the change rolled back", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();

    await asRequest({ requestId, actor }, () =>
      db.transaction(async (tx) => {
        await audit.record(tx, entry());
        throw new Error("the command failed after writing its audit entry");
      }),
    ).catch(() => undefined);

    expect(await stored(requestId)).toHaveLength(0);
  });

  it("rolls the change back when the entry cannot be written", async () => {
    const requestId = newRequestId();
    const brand = newId();

    // An actor that is not a user: the audit row is refused by its foreign key.
    const failure = await asRequest({ requestId, actor: newId() }, () =>
      db.transaction(async (tx) => {
        await tx.execute(sql`insert into brands (id, name) values (${brand}, ${`Audit ${brand}`})`);
        await audit.record(tx, entry());
      }),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    const left = await appRole.query("select 1 from brands where id = $1", [brand]);
    expect(left.rowCount).toBe(0);
  });

  it("stores money as numbers and instants as text", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();
    const soldAt = new Date(Date.UTC(2026, 10, 30, 18, 0, 0));

    await asRequest({ requestId, actor }, () =>
      db.transaction((tx) =>
        audit.record(
          tx,
          entry({
            action: "sale.confirm",
            entityType: "sale",
            reference: "BT-01001",
            after: { totalMinor: 11_000_000n, soldAt, lines: [{ priceMinor: 5_500_000n }] },
          }),
        ),
      ),
    );

    expect((await stored(requestId))[0]?.after).toEqual({
      totalMinor: 11_000_000,
      soldAt: "2026-11-30T18:00:00.000Z",
      lines: [{ priceMinor: 5_500_000 }],
    });
  });

  it.each(["password", "passwordHash", "totp_secret", "sessionToken", "backupCodes"])(
    "refuses an entry whose values hold the key %s, and writes nothing",
    async (key) => {
      const actor = await insertUser();
      const requestId = newRequestId();

      const failure = await asRequest({ requestId, actor }, () =>
        db.transaction((tx) =>
          audit.record(tx, entry({ action: "user.update", after: { user: { [key]: "x" } } })),
        ),
      ).catch((error: unknown) => error);

      expect(String(failure)).toContain(`after.user.${key}`);
      expect(await stored(requestId)).toHaveLength(0);
    },
  );

  it.each([
    "Sale Confirm",
    "sale",
    "sale.",
    ".confirm",
    "sale..confirm",
    "SALE.CONFIRM",
    "sale.confirm!",
  ])("refuses the action %j: an action is written word.word", async (action) => {
    const actor = await insertUser();
    const requestId = newRequestId();

    await expect(
      asRequest({ requestId, actor }, () =>
        db.transaction((tx) => audit.record(tx, entry({ action }))),
      ),
    ).rejects.toThrow(/action/);
    expect(await stored(requestId)).toHaveLength(0);
  });

  it.each(["sale.confirm", "auth.login", "customer_return.void", "user.password.reset"])(
    "accepts the action %s",
    async (action) => {
      const actor = await insertUser();
      const requestId = newRequestId();

      await asRequest({ requestId, actor }, () =>
        db.transaction((tx) => audit.record(tx, entry({ action }))),
      );

      expect((await stored(requestId))[0]?.action).toBe(action);
    },
  );

  it("trims the reason and keeps an empty one empty", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();

    await asRequest({ requestId, actor }, () =>
      db.transaction(async (tx) => {
        await audit.record(tx, entry({ reason: "  Wrong phone entered  " }));
        await audit.record(tx, entry({ reason: "   " }));
      }),
    );

    expect((await stored(requestId)).map((row) => row.reason).sort()).toEqual([
      "",
      "Wrong phone entered",
    ]);
  });

  it("writes two hundred entries of one command, all or none", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();

    await asRequest({ requestId, actor }, () =>
      db.transaction(async (tx) => {
        for (let index = 0; index < 200; index += 1) {
          await audit.record(tx, entry({ reference: `DEV-${String(index).padStart(6, "0")}` }));
        }
      }),
    );

    const rows = await stored(requestId);
    expect(rows).toHaveLength(200);
    // IDs are made in order, so the rows read back in the order they were written.
    expect(rows.map((row) => row.reference)).toEqual(
      Array.from({ length: 200 }, (_unused, index) => `DEV-${String(index).padStart(6, "0")}`),
    );
  });

  describe("who and where", () => {
    it("records a request nobody has signed in to with no actor", async () => {
      const requestId = newRequestId();

      await asRequest({ requestId }, () =>
        db.transaction((tx) => audit.record(tx, entry({ action: "auth.login" }))),
      );

      expect((await stored(requestId))[0]).toMatchObject({ actor_id: null, ip: "203.0.113.5" });
    });

    it("stores no address when the request has none", async () => {
      const requestId = newRequestId();

      await asRequest({ requestId, ip: "" }, () =>
        db.transaction((tx) => audit.record(tx, entry())),
      );

      expect((await stored(requestId))[0]?.ip).toBeNull();
    });

    it("stores an IPv6 address", async () => {
      const requestId = newRequestId();

      await asRequest({ requestId, ip: "2001:db8::1" }, () =>
        db.transaction((tx) => audit.record(tx, entry())),
      );

      expect((await stored(requestId))[0]?.ip).toBe("2001:db8::1");
    });

    it("refuses to write outside a request when no source is named", async () => {
      await expect(db.transaction((tx) => audit.record(tx, entry()))).rejects.toThrow(/source/);
    });

    it("writes for a worker job that names itself, with no actor and no address", async () => {
      const requestId = `job-${newId()}`;

      await db.transaction((tx) =>
        audit.record(tx, entry({ action: "job.purge_sessions" }), { requestId }),
      );

      expect((await stored(requestId))[0]).toMatchObject({ actor_id: null, ip: null });
    });

    it("lets a named source say who acts, for the recovery tool", async () => {
      const actor = await insertUser({ role: "owner" });
      const requestId = `recovery-${newId()}`;

      await db.transaction((tx) => audit.record(tx, entry(), { requestId, actorId: actor }));

      expect((await stored(requestId))[0]?.actor_id).toBe(actor);
    });

    it("keeps the entries of two requests at once apart", async () => {
      const [first, second] = [await insertUser(), await insertUser()];
      const [firstId, secondId] = [newRequestId(), newRequestId()];

      await Promise.all([
        asRequest({ requestId: firstId, actor: first }, () =>
          db.transaction((tx) => audit.record(tx, entry())),
        ),
        asRequest({ requestId: secondId, actor: second }, () =>
          db.transaction((tx) => audit.record(tx, entry())),
        ),
      ]);

      expect((await stored(firstId))[0]?.actor_id).toBe(first);
      expect((await stored(secondId))[0]?.actor_id).toBe(second);
    });
  });

  it("writes rows the application role still cannot change or remove", async () => {
    const actor = await insertUser();
    const requestId = newRequestId();
    await asRequest({ requestId, actor }, () => db.transaction((tx) => audit.record(tx, entry())));

    await expectRefused(
      appRole.query("update audit_log set reason = 'edited' where request_id = $1", [requestId]),
      { code: "42501" },
    );
    await expectRefused(appRole.query("delete from audit_log where request_id = $1", [requestId]), {
      code: "42501",
    });
  });
});

describe("AuditService.entriesByAction", () => {
  /** Two actions no other test writes, so that the shared database holds only these entries of them. */
  const ownActions = (): [string, string] => {
    const word = `read_${newId().replaceAll("-", "")}`;
    return [`${word}.made`, `${word}.undone`];
  };

  const write = (actor: string, entries: readonly AuditEntry[]): Promise<void> =>
    asRequest({ requestId: newRequestId(), actor }, () =>
      db.transaction(async (tx) => {
        for (const each of entries) {
          await audit.record(tx, each);
        }
      }),
    );

  const EARLY = new Date("2000-01-01T00:00:00.000Z");

  it("returns the entries of the named actions, newest first, with who and what", async () => {
    const actor = await insertUser({ role: "owner" });
    const [made, undone] = ownActions();
    const first = entry({ action: made, reason: "the first", after: { role: "owner" } });
    const second = entry({ action: undone });
    await write(actor, [first]);
    await write(actor, [second, entry({ action: "customer.update" })]);

    const found = await db.snapshot((tx) =>
      audit.entriesByAction(tx, { actions: [made, undone], from: EARLY, limit: 10 }),
    );

    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ action: undone, entityId: second.entityId, actorId: actor });
    expect(found[1]).toMatchObject({
      action: made,
      entityId: first.entityId,
      actorId: actor,
      reason: "the first",
      after: { role: "owner" },
    });
    expect(found[1]?.occurredAt).toBeInstanceOf(Date);
    expect(found[0]?.occurredAt.getTime()).toBeGreaterThanOrEqual(
      found[1]?.occurredAt.getTime() ?? 0,
    );
  });

  it("includes `from`, leaves out `before`, and keeps to its limit", async () => {
    const actor = await insertUser();
    const [made] = ownActions();
    for (let count = 0; count < 4; count += 1) {
      await write(actor, [entry({ action: made, reason: `entry ${String(count)}` })]);
    }
    const all = await db.snapshot((tx) =>
      audit.entriesByAction(tx, { actions: [made], from: EARLY, limit: 10 }),
    );
    const times = all.map((each) => each.occurredAt);

    const window = await db.snapshot((tx) =>
      audit.entriesByAction(tx, {
        actions: [made],
        from: times[2] ?? EARLY,
        before: times[0] ?? EARLY,
        limit: 10,
      }),
    );
    const limited = await db.snapshot((tx) =>
      audit.entriesByAction(tx, { actions: [made], from: EARLY, limit: 2 }),
    );

    expect(all.map((each) => each.reason)).toEqual(["entry 3", "entry 2", "entry 1", "entry 0"]);
    expect(window.map((each) => each.reason)).toEqual(["entry 2", "entry 1"]);
    expect(limited.map((each) => each.reason)).toEqual(["entry 3", "entry 2"]);
  });

  it("returns nothing for no action, and nothing of an action nobody wrote", async () => {
    const [made] = ownActions();

    const none = await db.snapshot((tx) =>
      audit.entriesByAction(tx, { actions: [], from: EARLY, limit: 10 }),
    );
    const unknown = await db.snapshot((tx) =>
      audit.entriesByAction(tx, { actions: [made], from: EARLY, limit: 10 }),
    );

    expect(none).toEqual([]);
    expect(unknown).toEqual([]);
  });
});
