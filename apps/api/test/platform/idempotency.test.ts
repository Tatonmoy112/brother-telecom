import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { createDatabase } from "../../src/platform/db/database.js";
import type { Tx } from "../../src/platform/db/database.js";
import { brands } from "../../src/platform/db/schema/index.js";
import { AppError } from "../../src/platform/errors/app-error.js";
import { classifyDatabaseError } from "../../src/platform/errors/database-error.js";
import { toProblem } from "../../src/platform/errors/to-problem.js";
import { createIdempotency } from "../../src/platform/idempotency/idempotency.js";
import type {
  CommandResult,
  IdempotentRequest,
} from "../../src/platform/idempotency/idempotency.js";
import { hashRequest } from "../../src/platform/idempotency/request-hash.js";
import { insertUser, newId, unique } from "../support/database.js";
import { backendPid, gate, openPool, pause, setLocal } from "../support/platform.js";

// Document 07 §1.2 and document 08 §1.2, `Idempotency.run`, on a real PostgreSQL.
// The "command" of these tests creates a brand: one row that either exists once or does not.

const pool = openPool({ max: 6 });
const db = createDatabase(pool);
const idempotency = createIdempotency(db);

const requestFor = (
  userId: string,
  body: unknown = { name: "x" },
  route = "POST /probe",
): IdempotentRequest => ({
  userId,
  key: newId(),
  route,
  requestHash: hashRequest({ method: "POST", path: "/probe", query: "", body }),
});

type Created = { readonly id: string; readonly name: string };

/** A command that creates one brand and answers 201 with it. Counts how often it ran. */
const createBrand = (
  name = `Idem ${unique()}`,
): { runs: number; work: (tx: Tx) => Promise<CommandResult> } => {
  const command = {
    runs: 0,
    work: async (tx: Tx): Promise<CommandResult> => {
      command.runs += 1;
      const created: Created = { id: newId(), name };
      await tx.insert(brands).values(created);
      return { status: 201, body: created };
    },
  };
  return command;
};

const brandsNamed = async (name: string): Promise<number> => {
  const result = await pool.query("select 1 from brands where name = $1", [name]);
  return result.rowCount ?? 0;
};

const storedKey = async (
  request: IdempotentRequest,
): Promise<Record<string, unknown> | undefined> => {
  const result = await pool.query<Record<string, unknown>>(
    "select route, status_code, response from idempotency_keys where user_id = $1 and key = $2",
    [request.userId, request.key],
  );
  return result.rows[0];
};

const codeOf = (error: unknown): string =>
  error instanceof AppError ? error.code : `not an AppError: ${String(error)}`;

const failureOf = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => {
      throw new Error("the command was expected to fail");
    },
    (error: unknown) => error,
  );

describe("Idempotency.run", () => {
  describe("the cases of document 07 §1.2", () => {
    it("runs a command whose key was not seen before, and stores its answer", async () => {
      const request = requestFor(await insertUser());
      const command = createBrand();

      const outcome = await idempotency.run(request, command.work);

      expect(outcome).toMatchObject({ status: 201, replayed: false });
      expect(command.runs).toBe(1);
      expect(await storedKey(request)).toEqual({
        route: "POST /probe",
        status_code: 201,
        response: outcome.body,
      });
    });

    it("returns the stored answer for the same key and request, and creates nothing new (TC-X-18)", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      const first = await idempotency.run(request, createBrand(name).work);
      const repeat = createBrand(name);

      const second = await idempotency.run(request, repeat.work);
      const third = await idempotency.run(request, repeat.work);

      expect(second).toEqual({ status: 201, body: first.body, replayed: true });
      expect(third).toEqual(second);
      expect(repeat.runs).toBe(0);
      expect(await brandsNamed(name)).toBe(1);
    });

    it("refuses the same key with a different body", async () => {
      const user = await insertUser();
      const request = requestFor(user, { name: "first" });
      await idempotency.run(request, createBrand().work);
      const other = createBrand();
      const changed = { ...request, requestHash: requestFor(user, { name: "second" }).requestHash };

      const failure = await failureOf(idempotency.run(changed, other.work));

      expect(codeOf(failure)).toBe("IDEMPOTENCY_CONFLICT");
      expect(other.runs).toBe(0);
    });

    it("refuses the same key and body on another route", async () => {
      const request = requestFor(await insertUser());
      await idempotency.run(request, createBrand().work);
      const other = createBrand();

      const failure = await failureOf(
        idempotency.run({ ...request, route: "POST /other" }, other.work),
      );

      expect(codeOf(failure)).toBe("IDEMPOTENCY_CONFLICT");
      expect(other.runs).toBe(0);
    });

    it("treats the same key value from another user as a different key", async () => {
      const first = requestFor(await insertUser());
      const second = { ...first, userId: await insertUser() };
      const [one, two] = [createBrand(), createBrand()];

      await idempotency.run(first, one.work);
      const outcome = await idempotency.run(second, two.work);

      expect(outcome.replayed).toBe(false);
      expect(two.runs).toBe(1);
      // And neither user is ever handed the other's stored answer.
      expect((await idempotency.run(first, createBrand().work)).body).not.toEqual(outcome.body);
    });

    it("stores an answer that has no body", async () => {
      const request = requestFor(await insertUser());

      const first = await idempotency.run(request, () =>
        Promise.resolve({ status: 204, body: undefined }),
      );
      const second = await idempotency.run(request, () =>
        Promise.resolve({ status: 500, body: "never" }),
      );

      expect(first).toEqual({ status: 204, body: null, replayed: false });
      expect(second).toEqual({ status: 204, body: null, replayed: true });
    });

    it("returns a replay exactly as the first answer went out: plain JSON", async () => {
      const request = requestFor(await insertUser());
      const body = { totalMinor: 11_000_000, lines: [{ a: null }], note: "৳ ok" };

      const first = await idempotency.run(request, () => Promise.resolve({ status: 200, body }));
      const second = await idempotency.run(request, () =>
        Promise.resolve({ status: 200, body: {} }),
      );

      expect(first.body).toEqual(body);
      expect(second.body).toEqual(body);
    });
  });

  describe("at the same moment (TC-X-19)", () => {
    it("runs the command once and gives both callers the successful answer", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      const started = gate();
      const finish = gate();
      const command = createBrand(name);
      const slow = async (tx: Tx): Promise<CommandResult> => {
        const result = await command.work(tx);
        started.open();
        await finish.opened;
        return result;
      };

      const first = idempotency.run(request, slow);
      await started.opened;
      const second = idempotency.run(request, slow);
      await pause(150);
      finish.open();
      const outcomes = await Promise.all([first, second]);

      expect(command.runs).toBe(1);
      expect(outcomes.map((outcome) => outcome.status)).toEqual([201, 201]);
      expect(outcomes[1].body).toEqual(outcomes[0].body);
      expect(outcomes.map((outcome) => outcome.replayed)).toEqual([false, true]);
      expect(await brandsNamed(name)).toBe(1);
    });

    it("lets three wait on one key and refuses the rest, then counts back to zero", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      const started = gate();
      const finish = gate();
      const command = createBrand(name);
      const slow = async (tx: Tx): Promise<CommandResult> => {
        const result = await command.work(tx);
        started.open();
        await finish.opened;
        return result;
      };

      const first = idempotency.run(request, slow);
      await started.opened;
      const rest = Array.from({ length: 9 }, () =>
        idempotency.run(request, slow).then(
          (outcome) => outcome.status,
          (error: unknown) => codeOf(error),
        ),
      );
      await pause(200);
      finish.open();
      const results = [(await first).status, ...(await Promise.all(rest))];

      expect(command.runs).toBe(1);
      expect(results.filter((result) => result === 201)).toHaveLength(4);
      expect(results.filter((result) => result === "RATE_LIMITED")).toHaveLength(6);
      expect(await brandsNamed(name)).toBe(1);
      // Nothing is left counted: a later repeat is served.
      expect((await idempotency.run(request, slow)).replayed).toBe(true);
    });

    it("counts each user's and each key's waiters on their own", async () => {
      const [one, two] = [requestFor(await insertUser()), requestFor(await insertUser())];
      const finish = gate();
      const slow =
        (command: ReturnType<typeof createBrand>) =>
        async (tx: Tx): Promise<CommandResult> => {
          const result = await command.work(tx);
          await finish.opened;
          return result;
        };

      const running = [one, two].flatMap((request) => {
        const command = createBrand();
        return Array.from({ length: 4 }, () => idempotency.run(request, slow(command)));
      });
      await pause(200);
      finish.open();

      const outcomes = await Promise.all(running);
      expect(outcomes.every((outcome) => outcome.status === 201)).toBe(true);
    });

    it("never makes commands with different keys wait for each other", async () => {
      const user = await insertUser();
      const finish = gate();
      const started = gate();
      const blocked = idempotency.run(requestFor(user), async (tx) => {
        const result = await createBrand().work(tx);
        started.open();
        await finish.opened;
        return result;
      });
      await started.opened;

      const other = await idempotency.run(requestFor(user), async (tx) => {
        await setLocal(tx, "lock_timeout", "300ms");
        return createBrand().work(tx);
      });
      finish.open();
      await blocked;

      expect(other.status).toBe(201);
    });

    it("answers BUSY to a duplicate that would wait longer than the lock limit, and serves it afterwards", async () => {
      const request = requestFor(await insertUser());
      const started = gate();
      const finish = gate();
      const first = idempotency.run(request, async (tx) => {
        const result = await createBrand().work(tx);
        started.open();
        await finish.opened;
        return result;
      });
      await started.opened;

      // A pool whose lock limit is short, standing in for a first command slower than 5 seconds.
      const impatient = createIdempotency({
        transaction: (work, options) =>
          db.transaction(async (tx) => {
            await setLocal(tx, "lock_timeout", "200ms");
            return work(tx);
          }, options),
        snapshot: db.snapshot,
      });
      const waiting = await failureOf(impatient.run(request, createBrand().work));
      finish.open();
      const firstOutcome = await first;

      expect(classifyDatabaseError(waiting)?.kind).toBe("lock_timeout");
      expect(toProblem(waiting, "req").problem.code).toBe("BUSY");
      expect(await impatient.run(request, createBrand().work)).toEqual({
        ...firstOutcome,
        replayed: true,
      });
    });
  });

  describe("when the command fails", () => {
    it("stores nothing, so the corrected request succeeds with the same key", async () => {
      const user = await insertUser();
      const request = requestFor(user, { name: "" });
      const refusal = new AppError("VALIDATION_FAILED");

      const failure = await failureOf(idempotency.run(request, () => Promise.reject(refusal)));
      const corrected = { ...request, requestHash: requestFor(user, { name: "ok" }).requestHash };
      const outcome = await idempotency.run(corrected, createBrand().work);

      expect(failure).toBe(refusal);
      expect(outcome).toMatchObject({ status: 201, replayed: false });
    });

    it("leaves none of the rows the command had written", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;

      await failureOf(
        idempotency.run(request, async (tx) => {
          await createBrand(name).work(tx);
          throw new AppError("DEVICE_NOT_AVAILABLE");
        }),
      );

      expect(await brandsNamed(name)).toBe(0);
      expect(await storedKey(request)).toBeUndefined();
    });

    it("lets a waiting duplicate run the command when the first one failed", async () => {
      const request = requestFor(await insertUser());
      const started = gate();
      const finish = gate();
      const first = failureOf(
        idempotency.run(request, async () => {
          started.open();
          await finish.opened;
          throw new AppError("BUSY");
        }),
      );
      await started.opened;
      const command = createBrand();

      const second = idempotency.run(request, command.work);
      await pause(150);
      finish.open();

      expect(codeOf(await first)).toBe("BUSY");
      expect(await second).toMatchObject({ status: 201, replayed: false });
      expect(command.runs).toBe(1);
    });

    it("stores the key once when the command is retried after a deadlock", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      let attempts = 0;

      const outcome = await idempotency.run(request, async (tx) => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error("deadlock detected"), { code: "40P01" });
        }
        return createBrand(name).work(tx);
      });

      expect(attempts).toBe(2);
      expect(outcome).toMatchObject({ status: 201, replayed: false });
      expect(await brandsNamed(name)).toBe(1);
    });

    it("refuses an answer that is not plain JSON, and stores nothing", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;

      const failure = await failureOf(
        idempotency.run(request, async (tx) => {
          await createBrand(name).work(tx);
          return { status: 201, body: { totalMinor: 5n } };
        }),
      );

      expect(failure).toBeInstanceOf(TypeError);
      expect(await brandsNamed(name)).toBe(0);
      expect(await storedKey(request)).toBeUndefined();
    });

    it.each([99, 600, 200.5, Number.NaN])("refuses the status %s", async (status) => {
      const request = requestFor(await insertUser());

      await expect(
        idempotency.run(request, () => Promise.resolve({ status, body: {} })),
      ).rejects.toThrow(RangeError);
      expect(await storedKey(request)).toBeUndefined();
    });

    it("fails as a defect for a user that does not exist", async () => {
      const failure = await failureOf(idempotency.run(requestFor(newId()), createBrand().work));

      expect(classifyDatabaseError(failure)).toMatchObject({
        kind: "integrity_violation",
        constraint: "idempotency_keys_user_id_fk",
      });
    });
  });

  describe("a lost connection (TC-DB-09, document 06 §7.1 rule 3)", () => {
    const killer = openPool({ max: 1 });
    const kill = async (pid: number): Promise<void> => {
      await killer.query("select pg_terminate_backend($1)", [pid]);
      await pause(200);
    };

    it("tries once more when the connection dies before the commit: one record", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      const command = createBrand(name);
      let attempts = 0;

      const outcome = await idempotency.run(request, async (tx) => {
        attempts += 1;
        const result = await command.work(tx);
        if (attempts === 1) {
          await kill(await backendPid(tx));
          await tx.execute(sql`select 1`);
        }
        return result;
      });

      expect(attempts).toBe(2);
      expect(outcome).toMatchObject({ status: 201, replayed: false });
      expect(await brandsNamed(name)).toBe(1);
    });

    it("replays the stored answer when the connection died after the commit: one record", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      const command = createBrand(name);
      let commits = 0;
      // A database whose first commit succeeds on the server, after which the answer is lost.
      const lossy = createIdempotency({
        transaction: async (work, options) => {
          const result = await db.transaction(work, options);
          commits += 1;
          if (commits === 1) {
            throw Object.assign(new Error("Connection terminated unexpectedly"), {});
          }
          return result;
        },
        snapshot: db.snapshot,
      });

      const outcome = await lossy.run(request, command.work);

      expect(command.runs).toBe(1);
      expect(outcome).toMatchObject({ status: 201, replayed: true });
      expect(await brandsNamed(name)).toBe(1);
    });

    it("answers 503 when the connection dies on both attempts, and leaves no record", async () => {
      const request = requestFor(await insertUser());
      const name = `Idem ${unique()}`;
      let attempts = 0;

      const failure = await failureOf(
        idempotency.run(request, async (tx) => {
          attempts += 1;
          await createBrand(name).work(tx);
          await kill(await backendPid(tx));
          await tx.execute(sql`select 1`);
          return { status: 201, body: {} };
        }),
      );

      expect(attempts).toBe(2);
      expect(classifyDatabaseError(failure)?.kind).toBe("connection_lost");
      expect(toProblem(failure, "req").problem.status).toBe(503);
      expect(await brandsNamed(name)).toBe(0);
      expect(await storedKey(request)).toBeUndefined();
    });

    it("does not try again after a timeout (TC-DB-11)", async () => {
      const request = requestFor(await insertUser());
      let attempts = 0;

      const failure = await failureOf(
        idempotency.run(request, async (tx) => {
          attempts += 1;
          await setLocal(tx, "statement_timeout", "100ms");
          await tx.execute(sql`select pg_sleep(2)`);
          return { status: 201, body: {} };
        }),
      );

      expect(attempts).toBe(1);
      expect(classifyDatabaseError(failure)?.kind).toBe("timeout");
    });

    it("does not try again after a business error or a pool with no free connection", async () => {
      const request = requestFor(await insertUser());
      let attempts = 0;
      const full = createIdempotency({
        transaction: () => {
          attempts += 1;
          return Promise.reject(new Error("timeout exceeded when trying to connect"));
        },
        snapshot: db.snapshot,
      });

      await failureOf(full.run(request, createBrand().work));

      expect(attempts).toBe(1);
    });
  });

  it("writes rows the purge can find by their age", async () => {
    const request = requestFor(await insertUser());
    await idempotency.run(request, createBrand().work);

    const result = await pool.query<{ age: number }>(
      "select extract(epoch from now() - created_at)::int as age from idempotency_keys where user_id = $1 and key = $2",
      [request.userId, request.key],
    );

    expect(result.rows[0]?.age).toBeLessThan(60);
    // The command's own row is in the same transaction as its key.
    const body = (await storedKey(request))?.["response"] as { id: string };
    expect(await db.transaction((tx) => tx.$count(brands, eq(brands.id, body.id)))).toBe(1);
  });
});
