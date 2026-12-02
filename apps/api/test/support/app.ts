import "reflect-metadata";

import { Writable } from "node:stream";

import type { Type } from "@nestjs/common";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { Test } from "@nestjs/testing";
import request from "supertest";
import type TestAgent from "supertest/lib/agent.js";
import { afterAll } from "vitest";

import { AppModule } from "../../src/app.module.js";
import { configureApp } from "../../src/configure-app.js";
import { parseConfig } from "../../src/platform/config/config.js";
import { SHIPPED_MIGRATIONS } from "../../src/platform/health/health.module.js";
import type { ShippedMigrations } from "../../src/platform/health/readiness.js";
import { LOG_DESTINATION } from "../../src/platform/logging/logging.module.js";

// Starts the real application inside the test process, on the test database, with its log output
// kept in memory so a test can read exactly what would have been written.

export type LogLine = Readonly<Record<string, unknown>>;

export type TestApp = {
  readonly app: NestExpressApplication;
  readonly http: () => TestAgent;
  /** Without the `Origin` header: for the tests of the origin check itself. */
  readonly rawHttp: () => TestAgent;
  /** Every log line written so far, parsed. */
  readonly logs: () => readonly LogLine[];
  /** Everything written to the log, as raw text: for "this value appears nowhere" checks. */
  readonly logText: () => string;
  readonly close: () => Promise<void>;
};

type Options = {
  /** Extra controllers, for routes that exist only to provoke a behaviour. */
  readonly controllers?: readonly Type[];
  /** Environment variables that differ from the test defaults. */
  readonly env?: Readonly<Record<string, string>>;
  /** Pretend the code was shipped with other migrations than the database has. */
  readonly shippedMigrations?: ShippedMigrations;
  /** Providers to replace, as pairs of token and value: a clock the test moves, a cheap hasher. */
  readonly overrides?: readonly (readonly [token: symbol, value: unknown])[];
};

/** The origin the test application is configured for; the origin check lets it through. */
export const TEST_ORIGIN = "http://localhost:3000";

const testDatabaseUrl = (): string => {
  const value = process.env["BT_TEST_APP_URL"];
  if (value === undefined) {
    throw new Error("BT_TEST_APP_URL is not set: run the tests through vitest's global setup.");
  }
  return value;
};

/** An environment as `.env.example` describes it, with invented secrets. */
export const testEnv = (
  overrides: Readonly<Record<string, string>> = {},
): Record<string, string> => ({
  NODE_ENV: "test",
  APP_MODE: "api",
  APP_BASE_URL: "http://localhost:3000",
  PORT: "4000",
  LOG_LEVEL: "debug",
  RELEASE_VERSION: "test-release",
  DATABASE_URL: testDatabaseUrl(),
  DATABASE_POOL_MAX: "3",
  SESSION_TOKEN_PEPPER: "ab".repeat(32),
  TOTP_ENCRYPTION_KEY: "cd".repeat(32),
  S3_ENDPOINT: "http://localhost:9090",
  S3_REGION: "us-east-1",
  S3_BUCKET: "bt-files",
  S3_ACCESS_KEY_ID: "bt_local",
  S3_SECRET_ACCESS_KEY: "bt_local_secret",
  ...overrides,
});

const started: TestApp[] = [];

export const startApp = async (options: Options = {}): Promise<TestApp> => {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString("utf8"));
      done();
    },
  });

  let builder = Test.createTestingModule({
    imports: [AppModule.forRoot(parseConfig(testEnv(options.env)))],
    controllers: [...(options.controllers ?? [])],
  })
    .overrideProvider(LOG_DESTINATION)
    .useValue(destination);
  if (options.shippedMigrations !== undefined) {
    builder = builder.overrideProvider(SHIPPED_MIGRATIONS).useValue(options.shippedMigrations);
  }
  for (const [token, value] of options.overrides ?? []) {
    builder = builder.overrideProvider(token).useValue(value);
  }

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>();
  // The application writes its own structured log; the framework's console output is off.
  app.useLogger(false);
  configureApp(app);
  try {
    await app.init();
  } catch (error) {
    // An application that refuses to start must still let go of its database connections.
    await app.close();
    throw error;
  }

  const logText = (): string => chunks.join("");
  let isClosed = false;
  const testApp: TestApp = {
    app,
    // Every request comes from the application's own origin, as the browser's would.
    http: () => request.agent(app.getHttpServer()).set("Origin", TEST_ORIGIN),
    rawHttp: () => request(app.getHttpServer()),
    logText,
    logs: () =>
      logText()
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => JSON.parse(line) as LogLine),
    close: async () => {
      if (!isClosed) {
        isClosed = true;
        await app.close();
      }
    },
  };
  started.push(testApp);
  return testApp;
};

afterAll(async () => {
  await Promise.all(started.map((each) => each.close()));
});
