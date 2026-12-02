import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { testEnv } from "../support/app.js";
import { pause } from "../support/platform.js";

// The program as it will run in production: the one built file, started by Node.js with nothing but
// environment variables. Everything else is tested inside the test process; this proves that the
// entry file, the bundle and the start-up order really work together.

const repoRoot = fileURLToPath(new URL("../../../../", import.meta.url));
const builtFile = fileURLToPath(new URL("../../dist/main.js", import.meta.url));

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

const start = (env: Record<string, string>): Running => {
  // Only what the program is documented to need: nothing is inherited from the test's environment
  // except what the operating system requires to start a process.
  const child = spawn(process.execPath, [builtFile], {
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
  for (let attempt = 0; attempt < 100; attempt += 1) {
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

describe("the built program", () => {
  beforeAll(() => {
    const build = spawnSync(process.execPath, ["tools/build-api.mjs"], {
      cwd: repoRoot,
      encoding: "utf8",
    });
    if (build.status !== 0) {
      throw new Error(`the build failed:\n${build.stdout}\n${build.stderr}`);
    }
  }, 120_000);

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

  it("refuses worker mode until the job runner exists", async () => {
    const running = start({ ...testEnv({ APP_MODE: "worker" }) });

    expect(await running.exited).toBe(1);
    expect(running.output()).toContain("worker");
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
