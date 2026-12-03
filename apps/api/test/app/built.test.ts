import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyMigrations } from "../../src/platform/db/migrate.js";
import { testEnv } from "../support/app.js";
import { pause } from "../support/platform.js";
import type { PreparedDatabase } from "../support/test-database.js";
import { createPreparedDatabase, MIGRATIONS_FOLDER } from "../support/test-database.js";

// The program as it will run in production: the one built file, started by Node.js with nothing but
// environment variables. Everything else is tested inside the test process; this proves that the
// entry file, the bundle and the start-up order really work together.

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const builtFile = fileURLToPath(new URL("../../dist/main.js", import.meta.url));
const migrateFile = fileURLToPath(new URL("../../dist/migrate.js", import.meta.url));
const reconcileFile = fileURLToPath(new URL("../../dist/reconcile.js", import.meta.url));
const bootstrapFile = fileURLToPath(new URL("../../dist/bootstrap-owner.js", import.meta.url));

const freePort = async (): Promise<number> => {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  probe.close();
  if (address === null || typeof address === "string") {
    throw new Error("no free port could be found");
  }
  return address.port;
};

type Running = {
  readonly child: ChildProcess;
  readonly output: () => string;
  readonly exited: Promise<number | null>;
};

const start = (env: Record<string, string>, file = builtFile): Running => {
  // Only what the program is documented to need: nothing is inherited from the test's environment
  // except what the operating system requires to start a process.
  const child = spawn(process.execPath, [file], {
    env: { PATH: process.env["PATH"], SystemRoot: process.env["SystemRoot"], ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let text = "";
  child.stdout.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
  child.stderr.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
  const exited = once(child, "exit").then(([code]) => code as number | null);
  return { child, output: () => text, exited };
};

const waitUntilLive = async (port: number, running: Running): Promise<void> => {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    if (running.child.exitCode !== null) {
      throw new Error(`the program stopped while starting:\n${running.output()}`);
    }
    const isUp = await fetch(`http://127.0.0.1:${String(port)}/api/health/live`).then(
      (response) => response.ok,
      () => false,
    );
    if (isUp) {
      return;
    }
    await pause(100);
  }
  throw new Error(`the program did not answer in time:\n${running.output()}`);
};

// Both built files are made once, before either group of tests.
beforeAll(() => {
  const build = spawnSync(process.execPath, ["tools/build-api.mjs"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  if (build.status !== 0) {
    throw new Error(`the build failed:\n${build.stdout}\n${build.stderr}`);
  }
}, 120_000);

describe("the built program", () => {
  it("starts from environment variables alone and reports its health", async () => {
    const port = await freePort();
    const running = start(testEnv({ PORT: String(port), LOG_LEVEL: "info" }));
    try {
      await waitUntilLive(port, running);

      const live = await fetch(`http://127.0.0.1:${String(port)}/api/health/live`);
      const ready = await fetch(`http://127.0.0.1:${String(port)}/api/health/ready`);
      const missing = await fetch(`http://127.0.0.1:${String(port)}/api/v1/nothing`);

      expect(await live.text()).toBe("ok");
      expect(await ready.text()).toBe("ok");
      expect(missing.status).toBe(404);
      expect(missing.headers.get("content-type")).toMatch(/^application\/problem\+json/);
      // The logs go to standard output as JSON lines, where the container platform collects them.
      await pause(100);
      const lines = running.output().split("\n").filter(Boolean);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) {
        expect(() => JSON.parse(line) as unknown).not.toThrow();
      }
      expect(running.output()).toContain('"msg":"listening"');
    } finally {
      running.child.kill();
      await running.exited;
    }
  }, 60_000);

  it("refuses to start with a faulty environment, names the variables and prints no value", async () => {
    const running = start({
      ...testEnv({ PORT: "99999", SESSION_TOKEN_PEPPER: "feedfacefeedface" }),
      DATABASE_URL: "mysql://someone:hunter2secret@db.internal.test/shop",
    });

    const code = await running.exited;

    expect(code).toBe(1);
    expect(running.output()).toContain("PORT");
    expect(running.output()).toContain("DATABASE_URL");
    expect(running.output()).toContain("SESSION_TOKEN_PEPPER");
    for (const secret of ["hunter2secret", "db.internal.test", "feedfacefeedface", "99999"]) {
      expect(running.output()).not.toContain(secret);
    }
    expect(running.output()).not.toContain("    at ");
  }, 30_000);

  it("exits with a failure when its port is already taken", async () => {
    // The same address the program listens on.
    const taken = createServer();
    taken.listen(0, "0.0.0.0");
    await once(taken, "listening");
    const address = taken.address();
    const port = address !== null && typeof address !== "string" ? address.port : 0;
    try {
      const running = start(testEnv({ PORT: String(port) }));

      expect(await running.exited).toBe(1);
      expect(running.output()).toContain("EADDRINUSE");
    } finally {
      taken.close();
    }
  }, 30_000);

  // Windows has no SIGTERM: `kill` ends the process at once there. The pipeline runs on Linux.
  it.skipIf(process.platform === "win32")(
    "stops cleanly on SIGTERM, with exit code 0",
    async () => {
      const port = await freePort();
      const running = start(testEnv({ PORT: String(port), LOG_LEVEL: "info" }));
      await waitUntilLive(port, running);

      const started = performance.now();
      running.child.kill("SIGTERM");
      const code = await running.exited;

      expect(code).toBe(0);
      expect(performance.now() - started).toBeLessThan(5000);
      expect(running.output()).toContain('"msg":"stopped"');
    },
    60_000,
  );
});

// The release step (docs/11-deployment-operations.md §6): migrate first, as the schema owner, and
// start the new containers afterwards.
describe("the migrate command", () => {
  const databases: PreparedDatabase[] = [];
  const freshDatabase = async (): Promise<PreparedDatabase> => {
    const database = await createPreparedDatabase();
    databases.push(database);
    return database;
  };

  afterAll(async () => {
    await Promise.all(databases.map((database) => database.drop()));
  });

  const migrate = async (
    env: Record<string, string>,
  ): Promise<{ code: number | null; output: string }> => {
    const running = start(env, migrateFile);
    const code = await running.exited;
    return { code, output: running.output() };
  };

  const tableCount = async (connectionString: string): Promise<number> => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      const result = await client.query<{ count: number }>(
        "select count(*)::int as count from pg_tables where schemaname = 'public'",
      );
      return result.rows[0]?.count ?? -1;
    } finally {
      await client.end();
    }
  };

  it("builds the whole schema on an empty database, after which the API is ready", async () => {
    const database = await freshDatabase();

    const first = await migrate({ DATABASE_MIGRATION_URL: database.migratorUrl });

    expect(first.output).toContain('"msg":"migrated"');
    expect(first.code).toBe(0);
    expect(JSON.parse(first.output.trim().split("\n").at(-1) ?? "{}")).toMatchObject({
      applied: 7,
      total: 7,
    });
    // The 37 tables and the migration journal.
    expect(await tableCount(database.migratorUrl)).toBe(38);

    const port = await freePort();
    const api = start(testEnv({ PORT: String(port), DATABASE_URL: database.appUrl }));
    try {
      await waitUntilLive(port, api);
      const ready = await fetch(`http://127.0.0.1:${String(port)}/api/health/ready`);
      expect(await ready.text()).toBe("ok");
    } finally {
      api.child.kill();
      await api.exited;
    }
  }, 90_000);

  it("applies nothing the second time", async () => {
    const database = await freshDatabase();
    await migrate({ DATABASE_MIGRATION_URL: database.migratorUrl });

    const second = await migrate({ DATABASE_MIGRATION_URL: database.migratorUrl });

    expect(second.code).toBe(0);
    expect(JSON.parse(second.output.trim().split("\n").at(-1) ?? "{}")).toMatchObject({
      applied: 0,
      total: 7,
    });
  }, 60_000);

  it("fails without the address of the schema owner, naming the variable", async () => {
    const result = await migrate({});

    expect(result.code).toBe(1);
    expect(result.output).toContain("DATABASE_MIGRATION_URL");
  }, 30_000);

  it("does not fall back to the application's address", async () => {
    const database = await freshDatabase();

    const result = await migrate({ DATABASE_URL: database.migratorUrl });

    expect(result.code).toBe(1);
    expect(await tableCount(database.migratorUrl)).toBe(0);
  }, 30_000);

  it("fails with a wrong password and prints neither the password nor the address", async () => {
    const database = await freshDatabase();
    const wrong = new URL(database.migratorUrl);
    wrong.password = "wrong-password-xyz";

    const result = await migrate({ DATABASE_MIGRATION_URL: wrong.toString() });

    expect(result.code).toBe(1);
    expect(result.output).toContain('"msg":"migration failed"');
    expect(result.output).not.toContain("wrong-password-xyz");
    expect(result.output).not.toContain(wrong.host);
    expect(await tableCount(database.migratorUrl)).toBe(0);
  }, 30_000);

  it("fails when the server cannot be reached, without printing where it looked", async () => {
    const result = await migrate({
      DATABASE_MIGRATION_URL: "postgres://bt_migrator:invented-secret@127.0.0.1:1/brother_telecom",
    });

    expect(result.code).toBe(1);
    expect(result.output).not.toContain("invented-secret");
    expect(result.output).not.toContain("127.0.0.1");
  }, 30_000);

  it("fails as the application role, which may not change the schema, and leaves nothing behind", async () => {
    const database = await freshDatabase();

    const result = await migrate({ DATABASE_MIGRATION_URL: database.appUrl });

    expect(result.code).toBe(1);
    expect(await tableCount(database.migratorUrl)).toBe(0);
  }, 30_000);

  it("refuses an address that is not a PostgreSQL address, without repeating it", async () => {
    const result = await migrate({ DATABASE_MIGRATION_URL: "mysql://root:hunter2secret@db/shop" });

    expect(result.code).toBe(1);
    expect(result.output).toContain("DATABASE_MIGRATION_URL");
    expect(result.output).not.toContain("hunter2secret");
  }, 30_000);
});

// The same program started with APP_MODE=worker (docs/08-lld.md §9): no HTTP server, only jobs.
describe("the worker", () => {
  const databases: PreparedDatabase[] = [];
  afterAll(async () => {
    await Promise.all(databases.map((database) => database.drop()));
  });

  const migratedDatabase = async (): Promise<PreparedDatabase> => {
    const database = await createPreparedDatabase();
    databases.push(database);
    await applyMigrations(database.migratorUrl, MIGRATIONS_FOLDER);
    return database;
  };

  /** The jobs this build schedules (document 08 §9, "Built so far"). */
  const JOB_COUNT = 6;

  type RunRow = { job: string; status: string };
  const runsIn = async (connectionString: string): Promise<RunRow[]> => {
    const client = new pg.Client({ connectionString });
    await client.connect();
    try {
      const result = await client.query<RunRow>("select job, status from job_runs order by job");
      return result.rows;
    } finally {
      await client.end();
    }
  };

  const waitForRuns = async (database: PreparedDatabase, running: Running): Promise<RunRow[]> => {
    // Generous: this file starts many processes and databases, and the machine may be busy.
    for (let attempt = 0; attempt < 450; attempt += 1) {
      if (running.child.exitCode !== null) {
        throw new Error(`the worker stopped:
${running.output()}`);
      }
      const runs = await runsIn(database.appUrl);
      if (runs.filter((run) => run.status !== "running").length >= JOB_COUNT) {
        return runs;
      }
      await pause(100);
    }
    throw new Error(`the worker ran no jobs in time:
${running.output()}`);
  };

  it("runs every job that is due soon after it starts, and serves no HTTP", async () => {
    const database = await migratedDatabase();
    const port = await freePort();
    const worker = start(
      testEnv({
        APP_MODE: "worker",
        PORT: String(port),
        DATABASE_URL: database.appUrl,
        LOG_LEVEL: "info",
      }),
    );
    try {
      const runs = await waitForRuns(database, worker);

      expect(runs).toEqual([
        { job: "audit_digest", status: "succeeded" },
        { job: "clock_check", status: "succeeded" },
        { job: "purge_idempotency", status: "succeeded" },
        { job: "purge_security_events", status: "succeeded" },
        { job: "purge_sessions", status: "succeeded" },
        { job: "reconciliation", status: "succeeded" },
      ]);
      const isListening = await fetch(`http://127.0.0.1:${String(port)}/api/health/live`).then(
        () => true,
        () => false,
      );
      expect(isListening).toBe(false);
      expect(worker.output()).toContain('"msg":"worker started"');
    } finally {
      worker.child.kill();
      await worker.exited;
    }
  }, 120_000);

  it("runs nothing again when it is restarted, or when a second worker joins", async () => {
    const database = await migratedDatabase();
    const env = testEnv({ APP_MODE: "worker", DATABASE_URL: database.appUrl, LOG_LEVEL: "info" });
    const first = start(env);
    try {
      await waitForRuns(database, first);
      const second = start(env);
      try {
        await pause(3000);

        expect(second.child.exitCode).toBeNull();
        expect(await runsIn(database.appUrl)).toHaveLength(JOB_COUNT);
      } finally {
        second.child.kill();
        await second.exited;
      }
    } finally {
      first.child.kill();
      await first.exited;
    }
  }, 120_000);

  it("makes the jobs health endpoint of the API answer ok", async () => {
    const database = await migratedDatabase();
    const worker = start(testEnv({ APP_MODE: "worker", DATABASE_URL: database.appUrl }));
    const port = await freePort();
    const api = start(testEnv({ PORT: String(port), DATABASE_URL: database.appUrl }));
    try {
      await waitUntilLive(port, api);
      const before = await fetch(`http://127.0.0.1:${String(port)}/api/health/jobs`);
      await waitForRuns(database, worker);
      const after = await fetch(`http://127.0.0.1:${String(port)}/api/health/jobs`);

      expect(["ok", "unavailable"]).toContain(await before.text());
      expect(await after.text()).toBe("ok");
    } finally {
      worker.child.kill();
      api.child.kill();
      await Promise.all([worker.exited, api.exited]);
    }
  }, 120_000);

  it.skipIf(process.platform === "win32")(
    "stops cleanly on SIGTERM, with exit code 0",
    async () => {
      const database = await migratedDatabase();
      const worker = start(
        testEnv({ APP_MODE: "worker", DATABASE_URL: database.appUrl, LOG_LEVEL: "info" }),
      );
      await waitForRuns(database, worker);

      worker.child.kill("SIGTERM");

      expect(await worker.exited).toBe(0);
      expect(worker.output()).toContain('"msg":"stopped"');
    },
    60_000,
  );

  // docs/11-deployment-operations.md §5: after a restore, "run the integrity check: it must pass".
  describe("the reconcile command", () => {
    const run = async (
      database: PreparedDatabase,
    ): Promise<{ code: number | null; output: string }> => {
      const running = start(
        testEnv({ DATABASE_URL: database.appUrl, LOG_LEVEL: "info" }),
        reconcileFile,
      );
      return { code: await running.exited, output: running.output() };
    };

    it("exits 0 on a database with nothing wrong, and records its run", async () => {
      const database = await migratedDatabase();

      const result = await run(database);

      expect(result.output).toContain('"msg":"job succeeded"');
      expect(result.code).toBe(0);
      expect(await runsIn(database.appUrl)).toEqual([
        { job: "reconciliation", status: "succeeded" },
      ]);
    }, 120_000);

    it("exits 1 and names the failing check when something is wrong", async () => {
      const database = await migratedDatabase();
      const owner = new pg.Client({ connectionString: database.migratorUrl });
      await owner.connect();
      try {
        // An invoice counter that could never issue a number: R-14 needs no other row to fail.
        await owner.query(
          "alter table document_counters drop constraint document_counters_next_value_ck",
        );
        await owner.query("update document_counters set next_value = 0 where key = 'invoice'");
      } finally {
        await owner.end();
      }

      const result = await run(database);

      expect(result.code).toBe(1);
      expect(result.output).toContain("R-14");
      expect(await runsIn(database.appUrl)).toEqual([{ job: "reconciliation", status: "failed" }]);
    }, 120_000);

    it("exits 1 with a faulty environment, naming the variable", async () => {
      const running = start({ ...testEnv(), DATABASE_URL: "" }, reconcileFile);

      expect(await running.exited).toBe(1);
      expect(running.output()).toContain("DATABASE_URL");
    }, 30_000);
  });
});

// docs/09-security.md §2.1: the one-time command of the first deployment.
describe("the bootstrap-owner command", () => {
  const databases: PreparedDatabase[] = [];
  afterAll(async () => {
    await Promise.all(databases.map((database) => database.drop()));
  });

  const migratedDatabase = async (): Promise<PreparedDatabase> => {
    const database = await createPreparedDatabase();
    databases.push(database);
    await applyMigrations(database.migratorUrl, MIGRATIONS_FOLDER);
    return database;
  };

  const PASSWORD = "first-Owner-temp-9f2";
  const run = async (
    database: PreparedDatabase,
    owner: Record<string, string>,
  ): Promise<{ code: number | null; output: string }> => {
    const running = start(
      { ...testEnv({ DATABASE_URL: database.appUrl }), ...owner },
      bootstrapFile,
    );
    return { code: await running.exited, output: running.output() };
  };

  type UserRow = {
    login: string;
    role: string;
    must_change_password: boolean;
    password_hash: string;
  };
  const usersIn = async (database: PreparedDatabase): Promise<UserRow[]> => {
    const client = new pg.Client({ connectionString: database.appUrl });
    await client.connect();
    try {
      const result = await client.query<UserRow>(
        "select login, role, must_change_password, password_hash from users order by created_at",
      );
      return result.rows;
    } finally {
      await client.end();
    }
  };

  it("creates the first Owner from the two variables and prints neither password nor hash", async () => {
    const database = await migratedDatabase();

    const result = await run(database, {
      INITIAL_OWNER_LOGIN: "first.owner",
      INITIAL_OWNER_PASSWORD: PASSWORD,
    });

    expect(result.output).toContain("first owner created");
    expect(result.code).toBe(0);
    const users = await usersIn(database);
    expect(users).toMatchObject([
      { login: "first.owner", role: "owner", must_change_password: true },
    ]);
    expect(result.output).not.toContain(PASSWORD);
    expect(result.output).not.toContain("argon2");
    expect(result.output).not.toContain(users[0]?.password_hash.slice(-20));
  }, 120_000);

  it("refuses a second run, and says why", async () => {
    const database = await migratedDatabase();
    const owner = { INITIAL_OWNER_LOGIN: "first.owner", INITIAL_OWNER_PASSWORD: PASSWORD };
    await run(database, owner);

    const second = await run(database, { ...owner, INITIAL_OWNER_LOGIN: "second.owner" });

    expect(second.code).toBe(1);
    expect(second.output).toContain("users_exist");
    expect(await usersIn(database)).toHaveLength(1);
  }, 120_000);

  it("refuses a common password without repeating it, and creates nobody", async () => {
    const database = await migratedDatabase();

    const result = await run(database, {
      INITIAL_OWNER_LOGIN: "first.owner",
      INITIAL_OWNER_PASSWORD: "qwertyuiop",
    });

    expect(result.code).toBe(1);
    expect(result.output).toContain("password_not_allowed");
    expect(result.output).not.toContain("qwertyuiop");
    expect(await usersIn(database)).toHaveLength(0);
  }, 120_000);

  it.each([
    ["the login name", { INITIAL_OWNER_PASSWORD: PASSWORD }],
    ["the password", { INITIAL_OWNER_LOGIN: "first.owner" }],
    ["both", {}],
    ["an empty password", { INITIAL_OWNER_LOGIN: "first.owner", INITIAL_OWNER_PASSWORD: "" }],
  ])(
    "exits 1 naming the variables when %s is missing",
    async (_name, owner) => {
      const database = await migratedDatabase();

      const result = await run(database, owner);

      expect(result.code).toBe(1);
      expect(result.output).toContain("INITIAL_OWNER_LOGIN");
      expect(result.output).toContain("INITIAL_OWNER_PASSWORD");
      expect(result.output).not.toContain(PASSWORD);
      expect(await usersIn(database)).toHaveLength(0);
    },
    120_000,
  );

  it("exits 1 when the database cannot be reached, without printing the password", async () => {
    const running = start(
      {
        ...testEnv({ DATABASE_URL: "postgres://bt_app:invented@127.0.0.1:1/brother_telecom" }),
        INITIAL_OWNER_LOGIN: "first.owner",
        INITIAL_OWNER_PASSWORD: PASSWORD,
      },
      bootstrapFile,
    );

    expect(await running.exited).toBe(1);
    expect(running.output()).not.toContain(PASSWORD);
  }, 60_000);
});
