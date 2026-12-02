import { like, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createDatabase } from "../../src/platform/db/database.js";
import type { Database, Tx } from "../../src/platform/db/database.js";
import { brands } from "../../src/platform/db/schema/index.js";
import { AppError } from "../../src/platform/errors/app-error.js";
import { classifyDatabaseError } from "../../src/platform/errors/database-error.js";
import { toProblem } from "../../src/platform/errors/to-problem.js";
import { newId, unique } from "../support/database.js";
import { backendPid, gate, openPool, pause, setting } from "../support/platform.js";
import type { Gate } from "../support/platform.js";

// Document 08 §1.2, `Db.snapshot`: the reads of one report agree with each other, and reports can
// never take the connections that commands need (document 06 §7.1, rule 2).

const pool = openPool({ max: 5 });
const db = createDatabase(pool);

const countNamed = async (tx: Tx, prefix: string): Promise<number> =>
  tx.$count(brands, like(brands.name, `${prefix}%`));

const addBrand = async (prefix: string): Promise<void> => {
  await db.transaction((tx) =>
    tx.insert(brands).values({ id: newId(), name: `${prefix} ${unique()}` }),
  );
};

/** Starts `count` snapshots that stay open until their gate is opened. */
const holdSnapshots = async (
  database: Database,
  count: number,
): Promise<{ readonly release: Gate; readonly held: Promise<unknown> }> => {
  const release = gate();
  const started = Array.from({ length: count }, () => gate());
  const held = Promise.all(
    started.map((each) =>
      database.snapshot(async (tx) => {
        await backendPid(tx);
        each.open();
        await release.opened;
      }),
    ),
  );
  await Promise.all(started.map((each) => each.opened));
  return { release, held };
};

describe("snapshot", () => {
  it("returns what the work returns", async () => {
    await expect(db.snapshot(() => Promise.resolve("report"))).resolves.toBe("report");
  });

  it("runs REPEATABLE READ, READ ONLY, with the longer limit for one statement", async () => {
    const seen = await db.snapshot(async (tx) => ({
      isolation: await setting(tx, "transaction_isolation"),
      readOnly: await setting(tx, "transaction_read_only"),
      statement: await setting(tx, "statement_timeout"),
      lock: await setting(tx, "lock_timeout"),
    }));

    expect(seen).toEqual({
      isolation: "repeatable read",
      readOnly: "on",
      statement: "2min",
      lock: "5s",
    });
  });

  it("shows every statement the same data, whatever is committed meanwhile", async () => {
    const prefix = `Snap ${unique()}`;
    await addBrand(prefix);

    const seen = await db.snapshot(async (tx) => {
      const before = await countNamed(tx, prefix);
      await addBrand(prefix);
      await addBrand(prefix);
      return { before, after: await countNamed(tx, prefix) };
    });

    expect(seen).toEqual({ before: 1, after: 1 });
    expect(await db.snapshot((tx) => countNamed(tx, prefix))).toBe(3);
  });

  it("differs from a transaction, where the second read sees the new rows", async () => {
    const prefix = `Read ${unique()}`;

    const seen = await db.transaction(async (tx) => {
      const before = await countNamed(tx, prefix);
      await addBrand(prefix);
      return { before, after: await countNamed(tx, prefix) };
    });

    expect(seen).toEqual({ before: 0, after: 1 });
  });

  it("refuses to write", async () => {
    const name = `Never ${unique()}`;

    const thrown = await db
      .snapshot((tx) => tx.insert(brands).values({ id: newId(), name }))
      .catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Error);
    expect(toProblem(thrown, "req").problem.status).toBeGreaterThanOrEqual(500);
    const rows = await pool.query("select 1 from brands where name = $1", [name]);
    expect(rows.rowCount).toBe(0);
  });

  it("passes the work's error on unchanged and frees its place", async () => {
    const limited = createDatabase(pool, { snapshotLimit: 1, snapshotWaitMs: 200 });
    const failure = new Error("the report could not be built");

    await expect(limited.snapshot(() => Promise.reject(failure))).rejects.toBe(failure);
    await expect(limited.snapshot(() => Promise.resolve("next"))).resolves.toBe("next");
  });

  it("leaves the ordinary limits on the connection afterwards", async () => {
    const single = openPool({ max: 1 });
    const one = createDatabase(single);

    const inside = await one.snapshot(async (tx) => [
      await backendPid(tx),
      await setting(tx, "statement_timeout"),
    ]);
    const after = await one.transaction(async (tx) => [
      await backendPid(tx),
      await setting(tx, "statement_timeout"),
      await setting(tx, "transaction_isolation"),
      await setting(tx, "transaction_read_only"),
    ]);

    expect(inside[1]).toBe("2min");
    expect(after).toEqual([inside[0], "15s", "read committed", "off"]);
  });

  it("does not retry a statement that runs too long", async () => {
    let attempts = 0;

    const thrown = await db
      .snapshot(async (tx) => {
        attempts += 1;
        await tx.execute(sql`select set_config('statement_timeout', '100ms', true)`);
        await tx.execute(sql`select pg_sleep(2)`);
      })
      .catch((error: unknown) => error);

    expect(classifyDatabaseError(thrown)?.kind).toBe("timeout");
    expect(attempts).toBe(1);
  });

  describe("the limit of three at once", () => {
    it("runs three together and starts the fourth when one of them ends", async () => {
      const limited = createDatabase(pool, { snapshotWaitMs: 5000 });
      const { release, held } = await holdSnapshots(limited, 3);
      let hasFourthStarted = false;

      const fourth = limited.snapshot(() => {
        hasFourthStarted = true;
        return Promise.resolve("fourth");
      });
      await pause(150);

      expect(hasFourthStarted).toBe(false);

      release.open();
      await held;

      await expect(fourth).resolves.toBe("fourth");
    });

    it("answers 503 to the fourth when it has waited as long as allowed", async () => {
      const limited = createDatabase(pool, { snapshotWaitMs: 150 });
      const { release, held } = await holdSnapshots(limited, 3);
      let hasFourthStarted = false;

      const thrown = await limited
        .snapshot(() => {
          hasFourthStarted = true;
          return Promise.resolve();
        })
        .catch((error: unknown) => error);
      release.open();
      await held;

      expect(thrown).toBeInstanceOf(AppError);
      expect(toProblem(thrown, "req").problem).toMatchObject({
        status: 503,
        code: "SERVICE_UNAVAILABLE",
      });
      expect(hasFourthStarted).toBe(false);
    });

    it("holds no more than three connections, so a command is served at once (TC-DB-15)", async () => {
      // A pool of four: were snapshots allowed a fourth connection, the sale below would wait.
      const four = openPool({ max: 4, connectionTimeoutMs: 1000 });
      const limited = createDatabase(four, { snapshotWaitMs: 5000 });
      const { release, held } = await holdSnapshots(limited, 3);
      const queued = [limited.snapshot(backendPid), limited.snapshot(backendPid)];
      await pause(100);
      const prefix = `Sale ${unique()}`;

      const started = performance.now();
      await limited.transaction((tx) =>
        tx.insert(brands).values({ id: newId(), name: `${prefix} x` }),
      );
      const took = performance.now() - started;

      expect(took).toBeLessThan(500);
      expect(four.totalCount).toBeLessThanOrEqual(4);
      expect(await limited.transaction((tx) => countNamed(tx, prefix))).toBe(1);

      release.open();
      await held;
      await expect(Promise.all(queued)).resolves.toHaveLength(2);
    });

    it("counts each database's snapshots on their own", async () => {
      const first = createDatabase(pool, { snapshotLimit: 1, snapshotWaitMs: 100 });
      const second = createDatabase(pool, { snapshotLimit: 1, snapshotWaitMs: 100 });
      const { release, held } = await holdSnapshots(first, 1);

      await expect(second.snapshot(() => Promise.resolve("free"))).resolves.toBe("free");

      release.open();
      await held;
    });
  });
});
