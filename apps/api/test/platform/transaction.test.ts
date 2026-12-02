import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createDatabase } from "../../src/platform/db/database.js";
import type { Tx } from "../../src/platform/db/database.js";
import { brands } from "../../src/platform/db/schema/index.js";
import { classifyDatabaseError } from "../../src/platform/errors/database-error.js";
import { toProblem } from "../../src/platform/errors/to-problem.js";
import { insertCustomer, insertUser, newId, unique } from "../support/database.js";
import { backendPid, gate, openPool, pause, setLocal, setting } from "../support/platform.js";

// Document 08 §1.2, `Db.transaction`, on a real PostgreSQL as the application role.

const pool = openPool({ max: 4 });
const db = createDatabase(pool);

const newBrand = async (): Promise<string> => {
  const id = newId();
  await db.transaction((tx) => tx.insert(brands).values({ id, name: `Brand ${unique()}` }));
  return id;
};

const brandExists = async (id: string): Promise<boolean> => {
  const result = await pool.query("select 1 from brands where id = $1", [id]);
  return result.rowCount === 1;
};

const lockBrand = async (tx: Tx, id: string): Promise<void> => {
  await tx.execute(sql`select id from brands where id = ${id} for no key update`);
};

const failureOf = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => {
      throw new Error("the transaction was expected to fail");
    },
    (error: unknown) => error,
  );

describe("transaction", () => {
  describe("the ordinary cases", () => {
    it("commits what the work wrote and returns what it returned", async () => {
      const id = newId();

      const result = await db.transaction(async (tx) => {
        await tx.insert(brands).values({ id, name: `Brand ${unique()}` });
        return "saved";
      });

      expect(result).toBe("saved");
      expect(await brandExists(id)).toBe(true);
    });

    it("runs at READ COMMITTED and can write", async () => {
      const seen = await db.transaction(async (tx) => ({
        isolation: await setting(tx, "transaction_isolation"),
        readOnly: await setting(tx, "transaction_read_only"),
      }));

      expect(seen).toEqual({ isolation: "read committed", readOnly: "off" });
    });

    it("gives the work one connection for all its statements", async () => {
      const pids = await db.transaction(async (tx) => [
        await backendPid(tx),
        await backendPid(tx),
        await backendPid(tx),
      ]);

      expect(new Set(pids).size).toBe(1);
    });

    it("reads back rows through the query builder with their types", async () => {
      const id = await newBrand();

      const rows = await db.transaction((tx) => tx.select().from(brands).where(eq(brands.id, id)));

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id, version: 1, isActive: true });
      expect(rows[0]?.createdAt).toBeInstanceOf(Date);
    });

    it("rolls everything back when the work throws, and passes the same error on", async () => {
      const id = newId();
      const failure = new Error("the rule refused the sale");

      const thrown = await failureOf(
        db.transaction(async (tx) => {
          await tx.insert(brands).values({ id, name: `Brand ${unique()}` });
          throw failure;
        }),
      );

      expect(thrown).toBe(failure);
      expect(await brandExists(id)).toBe(false);
    });

    it("passes on a thrown value that is not an Error, after rolling back", async () => {
      const id = newId();
      const odd: unknown = "boom";

      const thrown = await failureOf(
        db.transaction(async (tx) => {
          await tx.insert(brands).values({ id, name: `Brand ${unique()}` });
          throw odd;
        }),
      );

      expect(thrown).toBe("boom");
      expect(await brandExists(id)).toBe(false);
    });

    it("returns every connection after a mix of commits and failures", async () => {
      const outcomes = await Promise.allSettled(
        Array.from({ length: 60 }, (_unused, index) =>
          db.transaction(async (tx) => {
            await tx.insert(brands).values({ id: newId(), name: `Brand ${unique()}` });
            if (index % 3 === 0) {
              throw new Error("every third one fails");
            }
            return index;
          }),
        ),
      );

      expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(40);
      expect(pool.waitingCount).toBe(0);
      expect(pool.idleCount).toBe(pool.totalCount);
      expect(pool.totalCount).toBeLessThanOrEqual(4);
    });
  });

  describe("an error from the database inside the work", () => {
    it("reports a duplicate as the unique violation it is, and saves nothing", async () => {
      const first = newId();
      const second = newId();
      const name = `Brand ${unique()}`;
      await db.transaction((tx) => tx.insert(brands).values({ id: first, name }));

      const thrown = await failureOf(
        db.transaction(async (tx) => {
          await tx.insert(brands).values({ id: second, name: `Other ${unique()}` });
          await tx.insert(brands).values({ id: newId(), name: `  ${name.toUpperCase()} ` });
        }),
      );

      expect(classifyDatabaseError(thrown)).toEqual({
        kind: "unique_violation",
        constraint: "brands_name_uq",
      });
      expect(toProblem(thrown, "req").problem.code).toBe("BRAND_EXISTS");
      expect(await brandExists(second)).toBe(false);
    });

    it("reports a check refused at commit as a defect, and leaves the connection usable", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);
      const user = await insertUser({ role: "owner" });
      const customer = await insertCustomer(user);
      const payment = newId();

      // A payment with no allocation: refused by the deferred check only when COMMIT runs.
      const thrown = await failureOf(
        one.transaction(async (tx) => {
          await tx.execute(
            sql`insert into payments (id, payment_no, paid_on, direction, kind, customer_id, amount_minor, created_by)
                values (${payment}, ${`PAY-${unique()}`}, '2026-11-30', 'in', 'sale_receipt', ${customer}, 100, ${user})`,
          );
        }),
      );

      expect(classifyDatabaseError(thrown)).toEqual({
        kind: "integrity_violation",
        constraint: "payments_allocated_check",
      });
      expect(toProblem(thrown, "req")).toMatchObject({ problem: { status: 500 }, alert: true });
      const left = await single.query("select 1 from payments where id = $1", [payment]);
      expect(left.rowCount).toBe(0);
      expect(await one.transaction((tx) => setting(tx, "transaction_isolation"))).toBe(
        "read committed",
      );
    });
  });

  describe("retries", () => {
    it("resolves a real deadlock: both commands commit, one of them at its second attempt", async () => {
      const [first, second] = [await newBrand(), await newBrand()];
      const retries: string[] = [];
      const retrying = createDatabase(pool, { onRetry: (kind) => retries.push(kind) });
      const holdsFirst = gate();
      const holdsSecond = gate();

      // Two commands that lock the same two rows in opposite orders: exactly what the lock order of
      // document 06 §7 forbids, and what the helper must survive if it ever happens.
      const one = retrying.transaction(async (tx) => {
        await lockBrand(tx, first);
        holdsFirst.open();
        await holdsSecond.opened;
        await lockBrand(tx, second);
        await tx
          .update(brands)
          .set({ version: sql`version + 1` })
          .where(eq(brands.id, second));
      });
      const two = retrying.transaction(async (tx) => {
        await lockBrand(tx, second);
        holdsSecond.open();
        await holdsFirst.opened;
        await lockBrand(tx, first);
        await tx
          .update(brands)
          .set({ version: sql`version + 1` })
          .where(eq(brands.id, first));
      });

      await expect(Promise.all([one, two])).resolves.toBeDefined();

      expect(retries).toEqual(["deadlock"]);
      const rows = await pool.query<{ version: number }>(
        "select version from brands where id = any($1::uuid[])",
        [[first, second]],
      );
      expect(rows.rows.map((row) => row.version)).toEqual([2, 2]);
    });

    it.each([
      ["a deadlock", "40P01"],
      ["a serialisation failure", "40001"],
    ])(
      "tries four times in all when every attempt ends in %s, then gives up",
      async (_name, code) => {
        const id = newId();
        const failure = Object.assign(new Error("always"), { code });
        const retries: number[] = [];
        const retrying = createDatabase(pool, {
          onRetry: (_kind, attempt) => retries.push(attempt),
        });
        let attempts = 0;

        const thrown = await failureOf(
          retrying.transaction(async (tx) => {
            attempts += 1;
            await tx.insert(brands).values({ id, name: `Brand ${unique()}` });
            throw failure;
          }),
        );

        expect(thrown).toBe(failure);
        expect(attempts).toBe(4);
        expect(retries).toEqual([1, 2, 3]);
        expect(toProblem(thrown, "req").problem).toMatchObject({ status: 409, code: "BUSY" });
        expect(await brandExists(id)).toBe(false);
      },
    );

    it("succeeds when a later attempt does", async () => {
      let attempts = 0;

      const result = await db.transaction(() => {
        attempts += 1;
        if (attempts < 3) {
          return Promise.reject(Object.assign(new Error("not yet"), { code: "40001" }));
        }
        return Promise.resolve("third time");
      });

      expect(result).toBe("third time");
      expect(attempts).toBe(3);
    });

    it.each([
      ["a business error", new Error("refused by a rule")],
      ["a unique violation", Object.assign(new Error("dup"), { code: "23505" })],
      ["a lock timeout", Object.assign(new Error("lock"), { code: "55P03" })],
      ["a statement timeout", Object.assign(new Error("slow"), { code: "57014" })],
    ])("does not retry %s", async (_name, failure) => {
      let attempts = 0;

      const thrown = await failureOf(
        db.transaction(() => {
          attempts += 1;
          return Promise.reject(failure);
        }),
      );

      expect(thrown).toBe(failure);
      expect(attempts).toBe(1);
    });
  });

  describe("timeouts (TC-DB-06, TC-DB-11)", () => {
    it("answers BUSY when a row stays locked by another command, without retrying", async () => {
      const id = await newBrand();
      const locked = gate();
      const release = gate();
      const holder = db.transaction(async (tx) => {
        await lockBrand(tx, id);
        locked.open();
        await release.opened;
      });
      await locked.opened;
      let attempts = 0;

      const thrown = await failureOf(
        db.transaction(async (tx) => {
          attempts += 1;
          await setLocal(tx, "lock_timeout", "200ms");
          await lockBrand(tx, id);
        }),
      );
      release.open();
      await holder;

      expect(classifyDatabaseError(thrown)?.kind).toBe("lock_timeout");
      expect(toProblem(thrown, "req").problem).toMatchObject({ status: 409, code: "BUSY" });
      expect(attempts).toBe(1);
    });

    it("waits five seconds for a lock with the real setting, no more", async () => {
      const id = await newBrand();
      const locked = gate();
      const release = gate();
      const holder = db.transaction(async (tx) => {
        await lockBrand(tx, id);
        locked.open();
        await release.opened;
      });
      await locked.opened;

      const started = performance.now();
      const thrown = await failureOf(db.transaction((tx) => lockBrand(tx, id)));
      const waited = performance.now() - started;
      release.open();
      await holder;

      expect(classifyDatabaseError(thrown)?.kind).toBe("lock_timeout");
      expect(waited).toBeGreaterThanOrEqual(4800);
      expect(waited).toBeLessThan(8000);
    });

    it("answers 503 for a statement that runs too long, runs the work once, and keeps the connection", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);
      const pid = await one.transaction(backendPid);
      let attempts = 0;

      const thrown = await failureOf(
        one.transaction(async (tx) => {
          attempts += 1;
          await setLocal(tx, "statement_timeout", "100ms");
          await tx.execute(sql`select pg_sleep(2)`);
        }),
      );

      expect(classifyDatabaseError(thrown)?.kind).toBe("timeout");
      expect(toProblem(thrown, "req")).toMatchObject({ problem: { status: 503 }, alert: true });
      expect(attempts).toBe(1);
      // The statement was cancelled, not the session: the same connection serves the next command.
      expect(await one.transaction(backendPid)).toBe(pid);
      expect(await one.transaction((tx) => setting(tx, "statement_timeout"))).toBe("15s");
    });

    it("ends a transaction that stopped talking, frees its lock, and does not retry", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);
      const id = await newBrand();
      let attempts = 0;

      const thrown = await failureOf(
        one.transaction(async (tx) => {
          attempts += 1;
          await setLocal(tx, "idle_in_transaction_session_timeout", "200ms");
          await lockBrand(tx, id);
          await pause(700);
          await tx.update(brands).set({ version: 99 }).where(eq(brands.id, id));
        }),
      );

      expect(classifyDatabaseError(thrown)?.kind).toBe("timeout");
      expect(toProblem(thrown, "req")).toMatchObject({ problem: { status: 503 }, alert: true });
      expect(attempts).toBe(1);
      // The lock is gone and nothing was written.
      const version = await db.transaction(async (tx) => {
        await setLocal(tx, "lock_timeout", "500ms");
        await lockBrand(tx, id);
        const rows = await tx.select().from(brands).where(eq(brands.id, id));
        return rows[0]?.version;
      });
      expect(version).toBe(1);
      // The dead connection left the pool, and the pool opened another.
      expect(await one.transaction((tx) => setting(tx, "lock_timeout"))).toBe("5s");
      expect(single.totalCount).toBe(1);
    });

    it("ends a transaction that runs past its total limit, and does not retry", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);
      const id = newId();
      let attempts = 0;
      // The limit is the session's, read when the transaction begins: shorten it on the one
      // connection of this pool.
      await single.query("select set_config('transaction_timeout', '300ms', false)");

      const thrown = await failureOf(
        one.transaction(async (tx) => {
          attempts += 1;
          await tx.insert(brands).values({ id, name: `Brand ${unique()}` });
          await tx.execute(sql`select pg_sleep(2)`);
        }),
      );

      expect(classifyDatabaseError(thrown)?.kind).toBe("timeout");
      expect(toProblem(thrown, "req")).toMatchObject({ problem: { status: 503 }, alert: true });
      expect(attempts).toBe(1);
      expect(await brandExists(id)).toBe(false);
      // The server ended the session; the pool opened a new one with the ordinary limit.
      expect(await one.transaction((tx) => setting(tx, "transaction_timeout"))).toBe("1min");
    });

    it("cannot have its total limit changed from inside: PostgreSQL fixes it at BEGIN", async () => {
      // This is why an import's longer limit is set before BEGIN and not with SET LOCAL.
      const result = await db.transaction(async (tx) => {
        await setLocal(tx, "transaction_timeout", "200ms");
        await tx.execute(sql`select pg_sleep(0.8)`);
        return "still running";
      });

      expect(result).toBe("still running");
    });
  });

  describe("a lost connection", () => {
    it("answers 503, runs the work once, and throws the dead connection away", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);
      const id = newId();
      let attempts = 0;
      let killed = 0;

      const thrown = await failureOf(
        one.transaction(async (tx) => {
          attempts += 1;
          killed = await backendPid(tx);
          await tx.insert(brands).values({ id, name: `Brand ${unique()}` });
          await pool.query("select pg_terminate_backend($1)", [killed]);
          await pause(200);
          await tx.insert(brands).values({ id: newId(), name: `Brand ${unique()}` });
        }),
      );

      expect(classifyDatabaseError(thrown)?.kind).toBe("connection_lost");
      expect(toProblem(thrown, "req").problem.status).toBe(503);
      expect(attempts).toBe(1);
      expect(await brandExists(id)).toBe(false);
      expect(await one.transaction(backendPid)).not.toBe(killed);
      expect(single.totalCount).toBe(1);
    });

    it("keeps the work's own error when the connection died under it", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);
      const failure = new Error("the rule refused the sale");

      const thrown = await failureOf(
        one.transaction(async (tx) => {
          await pool.query("select pg_terminate_backend($1)", [await backendPid(tx)]);
          await pause(200);
          throw failure;
        }),
      );

      expect(thrown).toBe(failure);
      // The rollback could not be sent; the connection is not handed to the next command.
      expect(await one.transaction((tx) => setting(tx, "transaction_isolation"))).toBe(
        "read committed",
      );
    });

    it("does not crash the process when a connection dies while the work is busy elsewhere", async () => {
      const single = openPool({ max: 1 });
      const one = createDatabase(single);

      const result = await failureOf(
        one.transaction(async (tx) => {
          await pool.query("select pg_terminate_backend($1)", [await backendPid(tx)]);
          await pause(300);
          return "the work itself did not fail";
        }),
      );

      // The commit could not be sent, so the command did not happen.
      expect(classifyDatabaseError(result)?.kind).toBe("connection_lost");
    });
  });

  describe("the exceptions of document 06 §7.1", () => {
    const single = openPool({ max: 1 });
    const one = createDatabase(single);

    const limits = async (tx: Tx): Promise<Record<string, string>> => ({
      statement: await setting(tx, "statement_timeout"),
      transaction: await setting(tx, "transaction_timeout"),
      commit: await setting(tx, "synchronous_commit"),
    });

    it("uses the ordinary limits by default", async () => {
      expect(await one.transaction(limits)).toEqual({
        statement: "15s",
        transaction: "1min",
        commit: "on",
      });
    });

    it("gives an import its longer limits", async () => {
      expect(await one.transaction(limits, { timeouts: "import" })).toEqual({
        statement: "1min",
        transaction: "5min",
        commit: "on",
      });
    });

    it("gives a worker job its longer limits", async () => {
      expect(await one.transaction(limits, { timeouts: "job" })).toEqual({
        statement: "5min",
        transaction: "10min",
        commit: "on",
      });
    });

    it("does not wait for a standby for writes whose loss costs nothing", async () => {
      expect(await one.transaction(limits, { relaxedDurability: true })).toMatchObject({
        statement: "15s",
        commit: "off",
      });
    });

    it("really lets a job run past the ordinary limit of the session", async () => {
      const short = openPool({ max: 1 });
      const database = createDatabase(short);
      await short.query("select set_config('transaction_timeout', '300ms', false)");

      const result = await database.transaction(
        async (tx) => {
          await tx.execute(sql`select pg_sleep(0.9)`);
          return "finished";
        },
        { timeouts: "job" },
      );

      expect(result).toBe("finished");
    });

    it("puts the ordinary limit back even when the longer transaction could not begin cleanly", async () => {
      const pid = await one.transaction(backendPid);

      await failureOf(
        one.transaction(
          async (tx) => {
            await tx.execute(sql`select 1 / 0`);
          },
          { timeouts: "import" },
        ),
      );

      expect(await one.transaction(async (tx) => [await backendPid(tx), await limits(tx)])).toEqual(
        [pid, { statement: "15s", transaction: "1min", commit: "on" }],
      );
    });

    it("never leaves an exception behind on the connection, after a commit or after a failure", async () => {
      const pid = await one.transaction(backendPid);

      await one.transaction(limits, { timeouts: "job", relaxedDurability: true });
      const afterCommit = await one.transaction(async (tx) => [
        await backendPid(tx),
        await limits(tx),
      ]);
      await failureOf(
        one.transaction(() => Promise.reject(new Error("fails")), {
          timeouts: "import",
          relaxedDurability: true,
        }),
      );
      const afterFailure = await one.transaction(async (tx) => [
        await backendPid(tx),
        await limits(tx),
      ]);

      const ordinary = { statement: "15s", transaction: "1min", commit: "on" };
      expect(afterCommit).toEqual([pid, ordinary]);
      expect(afterFailure).toEqual([pid, ordinary]);
    });
  });
});
