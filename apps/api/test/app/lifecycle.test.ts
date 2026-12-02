import type pg from "pg";
import { describe, expect, it } from "vitest";

import type { Clock } from "../../src/platform/clock/clock.js";
import { CLOCK } from "../../src/platform/clock/clock.module.js";
import type { Config } from "../../src/platform/config/config.js";
import { CONFIG } from "../../src/platform/config/config.module.js";
import type { Database } from "../../src/platform/db/database.js";
import { DATABASE, POOL } from "../../src/platform/db/db.module.js";
import { startApp } from "../support/app.js";
import { pause } from "../support/platform.js";

import { ProbeController, slowRoute } from "./probe.controller.js";

// Starting and stopping (document 11 §6): a release restarts the API while the shop is working.

describe("stopping the application", () => {
  it("closes the connection pool, so the process can end", async () => {
    const server = await startApp();
    const pool = server.app.get<pg.Pool>(POOL);
    await server.http().get("/api/health/ready");

    expect(pool.totalCount).toBeGreaterThan(0);

    await server.close();

    expect(pool.ended).toBe(true);
    expect(pool.totalCount).toBe(0);
  });

  it("lets a request that is being served finish first", async () => {
    const server = await startApp({ controllers: [ProbeController] });
    await server.app.listen(0, "127.0.0.1");
    const address = await server.app.getUrl();

    const inFlight = fetch(`${address}/api/v1/probe/slow`);
    await pause(200);
    const closing = server.close();
    await pause(100);
    slowRoute.release();

    const response = await inFlight;
    await closing;

    expect(response.status).toBe(200);
    expect(await response.text()).toBe("finished");
  });

  it("can be stopped twice without failing", async () => {
    const server = await startApp();

    await server.app.close();

    await expect(server.app.close()).resolves.toBeUndefined();
  });
});

describe("what the application provides to its modules", () => {
  it("offers the configuration, the clock and the database under their tokens", async () => {
    const server = await startApp({ env: { RELEASE_VERSION: "abc123" } });

    const config = server.app.get<Config>(CONFIG);
    const clock = server.app.get<Clock>(CLOCK);
    const database = server.app.get<Database>(DATABASE);

    expect(config.releaseVersion).toBe("abc123");
    expect(Object.isFrozen(config)).toBe(true);
    expect(clock.today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await expect(database.snapshot(() => Promise.resolve("works"))).resolves.toBe("works");
  });

  it("names its connections after its mode", async () => {
    const server = await startApp();

    const result = await server.app
      .get<pg.Pool>(POOL)
      .query<{ name: string }>("select current_setting('application_name') as name");

    expect(result.rows[0]?.name).toBe("bt-api");
  });
});

describe("two applications in one process", () => {
  it("keep their own pools and logs apart", async () => {
    const first = await startApp();
    const second = await startApp();

    await first.http().get("/api/v1/nothing").set("X-Request-Id", "first-app-0001");

    expect(first.app.get<pg.Pool>(POOL)).not.toBe(second.app.get<pg.Pool>(POOL));
    expect(first.logText()).toContain("first-app-0001");
    expect(second.logText()).not.toContain("first-app-0001");
  });
});
