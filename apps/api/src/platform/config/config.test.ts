import { describe, expect, it } from "vitest";

import { ConfigError, parseConfig } from "./config.js";

// Invented values only: nothing here is, or looks like, a real secret or a real address.
const PEPPER = "ab".repeat(32);
const TOTP_KEY = "cd".repeat(32);

const valid = (): Record<string, string | undefined> => ({
  NODE_ENV: "development",
  APP_MODE: "api",
  APP_BASE_URL: "http://localhost:3000",
  PORT: "4000",
  DATABASE_URL: "postgres://bt_app:bt_app_local@localhost:5432/brother_telecom",
  SESSION_TOKEN_PEPPER: PEPPER,
  TOTP_ENCRYPTION_KEY: TOTP_KEY,
  S3_ENDPOINT: "http://localhost:9090",
  S3_REGION: "us-east-1",
  S3_BUCKET: "bt-files",
  S3_ACCESS_KEY_ID: "bt_local",
  S3_SECRET_ACCESS_KEY: "bt_local_secret",
});

const production = (): Record<string, string | undefined> => ({
  ...valid(),
  NODE_ENV: "production",
  APP_BASE_URL: "https://shop.example.test",
});

const worker = (): Record<string, string | undefined> => ({
  ...production(),
  APP_MODE: "worker",
  SESSION_TOKEN_PEPPER: undefined,
  TOTP_ENCRYPTION_KEY: undefined,
  BACKUP_S3_ENDPOINT: "https://backup.example.test",
  BACKUP_S3_BUCKET: "bt-backups",
  BACKUP_S3_ACCESS_KEY_ID: "backup_key",
  BACKUP_S3_SECRET_ACCESS_KEY: "backup_secret",
  BACKUP_PUBLIC_KEY: "age1invented",
  ALERT_WEBHOOK_URL: "https://alerts.example.test/hook",
});

/** The names of the variables the parser refuses. */
const refused = (env: Record<string, string | undefined>): readonly string[] => {
  try {
    parseConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) {
      return error.variables;
    }
    throw error;
  }
  return [];
};

describe("parseConfig", () => {
  it("reads a complete environment into typed values", () => {
    const config = parseConfig({ ...valid(), RELEASE_VERSION: "abc123", LOG_LEVEL: "debug" });

    expect(config).toMatchObject({
      nodeEnv: "development",
      appMode: "api",
      appBaseUrl: "http://localhost:3000",
      port: 4000,
      logLevel: "debug",
      releaseVersion: "abc123",
      database: { url: valid()["DATABASE_URL"], poolMax: 10 },
      sessionTokenPepper: PEPPER,
      totpEncryptionKey: TOTP_KEY,
      storage: { endpoint: "http://localhost:9090", region: "us-east-1", bucket: "bt-files" },
      idempotencyRetentionDays: 30,
    });
  });

  it("fills in the documented defaults", () => {
    const config = parseConfig(valid());

    expect(config.logLevel).toBe("info");
    expect(config.releaseVersion).toBe("unknown");
    expect(config.database.poolMax).toBe(10);
    expect(config.idempotencyRetentionDays).toBe(30);
    expect(config.errorTrackingDsn).toBeUndefined();
    expect(config.backup).toBeUndefined();
  });

  it("gives the worker a pool of three unless told otherwise", () => {
    expect(parseConfig(worker()).database.poolMax).toBe(3);
    expect(parseConfig({ ...worker(), DATABASE_POOL_MAX: "5" }).database.poolMax).toBe(5);
  });

  it("accepts the postgresql:// spelling of the database address", () => {
    const url = "postgresql://bt_app:bt_app_local@localhost:5432/brother_telecom";
    expect(parseConfig({ ...valid(), DATABASE_URL: url }).database.url).toBe(url);
  });

  it("ignores variables it does not know", () => {
    expect(refused({ ...valid(), PATH: "/usr/bin", SOMETHING_ELSE: "x" })).toEqual([]);
  });

  it.each([
    "NODE_ENV",
    "APP_MODE",
    "APP_BASE_URL",
    "PORT",
    "DATABASE_URL",
    "SESSION_TOKEN_PEPPER",
    "TOTP_ENCRYPTION_KEY",
    "S3_ENDPOINT",
    "S3_REGION",
    "S3_BUCKET",
    "S3_ACCESS_KEY_ID",
    "S3_SECRET_ACCESS_KEY",
  ])("refuses to start without %s", (name) => {
    expect(refused({ ...valid(), [name]: undefined })).toEqual([name]);
  });

  it("treats an empty or blank value as missing", () => {
    expect(refused({ ...valid(), DATABASE_URL: "" })).toEqual(["DATABASE_URL"]);
    expect(refused({ ...valid(), S3_BUCKET: "   " })).toEqual(["S3_BUCKET"]);
    // An optional variable left empty in the file falls back to its default.
    expect(parseConfig({ ...valid(), LOG_LEVEL: "" }).logLevel).toBe("info");
  });

  it.each([
    ["NODE_ENV", "staging"],
    ["NODE_ENV", "Production"],
    ["APP_MODE", "both"],
    ["LOG_LEVEL", "verbose"],
    ["APP_BASE_URL", "localhost:3000"],
    ["APP_BASE_URL", "ftp://localhost"],
    ["APP_BASE_URL", "http://localhost:3000/shop"],
    ["DATABASE_URL", "mysql://bt_app:x@localhost/brother_telecom"],
    ["DATABASE_URL", "localhost:5432"],
    ["DATABASE_URL", "postgres://localhost:5432"],
    ["S3_ENDPOINT", "not a url"],
    ["ERROR_TRACKING_DSN", "not a url"],
    ["PORT", "0"],
    ["PORT", "70000"],
    ["PORT", "4000.5"],
    ["PORT", "-1"],
    ["PORT", "4e3"],
    ["PORT", " 4000"],
    ["DATABASE_POOL_MAX", "0"],
    ["DATABASE_POOL_MAX", "1.5"],
    ["DATABASE_POOL_MAX", "abc"],
    ["DATABASE_POOL_MAX", "1000"],
    ["IDEMPOTENCY_RETENTION_DAYS", "0"],
    ["IDEMPOTENCY_RETENTION_DAYS", "366"],
    ["SESSION_TOKEN_PEPPER", "ab".repeat(31)],
    ["SESSION_TOKEN_PEPPER", "zz".repeat(32)],
    ["SESSION_TOKEN_PEPPER", "a".repeat(65)],
    ["TOTP_ENCRYPTION_KEY", "cd".repeat(31)],
    ["TOTP_ENCRYPTION_KEY", "cd".repeat(33)],
    ["TOTP_ENCRYPTION_KEY", "xy".repeat(32)],
  ])("refuses %s = %j", (name, value) => {
    expect(refused({ ...valid(), [name]: value })).toEqual([name]);
  });

  it("accepts a session pepper longer than 32 bytes", () => {
    expect(refused({ ...valid(), SESSION_TOKEN_PEPPER: "ab".repeat(48) })).toEqual([]);
  });

  it("reports every fault at once, in the order of the documents", () => {
    const env = { ...valid(), PORT: "x", DATABASE_URL: undefined, S3_BUCKET: undefined };
    expect(refused(env)).toEqual(["PORT", "DATABASE_URL", "S3_BUCKET"]);
  });

  describe("in production", () => {
    it("accepts an https address", () => {
      expect(refused(production())).toEqual([]);
    });

    it("refuses a public address that is not https", () => {
      const env = { ...production(), APP_BASE_URL: "http://shop.example.test" };
      expect(refused(env)).toEqual(["APP_BASE_URL"]);
    });
  });

  describe("for the worker", () => {
    it("needs no session or authenticator secret", () => {
      const config = parseConfig(worker());

      expect(config.sessionTokenPepper).toBeUndefined();
      expect(config.totpEncryptionKey).toBeUndefined();
      expect(config.backup).toEqual({
        endpoint: "https://backup.example.test",
        bucket: "bt-backups",
        accessKeyId: "backup_key",
        secretAccessKey: "backup_secret",
        publicKey: "age1invented",
      });
      expect(config.alertWebhookUrl).toBe("https://alerts.example.test/hook");
    });

    it.each([
      "BACKUP_S3_ENDPOINT",
      "BACKUP_S3_BUCKET",
      "BACKUP_S3_ACCESS_KEY_ID",
      "BACKUP_S3_SECRET_ACCESS_KEY",
      "BACKUP_PUBLIC_KEY",
      "ALERT_WEBHOOK_URL",
    ])("refuses to start in production without %s", (name) => {
      expect(refused({ ...worker(), [name]: undefined })).toEqual([name]);
    });

    it("starts without backups on a developer's machine", () => {
      const env = { ...valid(), APP_MODE: "worker" };
      expect(refused(env)).toEqual([]);
      expect(parseConfig(env).backup).toBeUndefined();
    });

    it("refuses a backup configuration that is only half filled in", () => {
      const env = { ...valid(), APP_MODE: "worker", BACKUP_S3_BUCKET: "bt-backups" };
      expect(refused(env)).toEqual([
        "BACKUP_S3_ENDPOINT",
        "BACKUP_S3_ACCESS_KEY_ID",
        "BACKUP_S3_SECRET_ACCESS_KEY",
        "BACKUP_PUBLIC_KEY",
      ]);
    });
  });

  describe("what a failure reveals", () => {
    it("names the variables and never prints a value", () => {
      const env = {
        ...valid(),
        DATABASE_URL: "mysql://someone:hunter2secret@db.internal.test/shop",
        SESSION_TOKEN_PEPPER: "feedfacefeedface",
        S3_SECRET_ACCESS_KEY: "",
        PORT: "99999",
      };

      let message = "";
      try {
        parseConfig(env);
      } catch (error) {
        message = `${String(error)} ${JSON.stringify(error)}`;
      }

      expect(message).toContain("DATABASE_URL");
      expect(message).toContain("SESSION_TOKEN_PEPPER");
      expect(message).toContain("S3_SECRET_ACCESS_KEY");
      expect(message).toContain("PORT");
      for (const secret of ["hunter2secret", "db.internal.test", "feedfacefeedface", "99999"]) {
        expect(message).not.toContain(secret);
      }
    });

    it("carries no cause that could hold the values", () => {
      try {
        parseConfig({});
        expect.unreachable();
      } catch (error) {
        expect(error).toBeInstanceOf(ConfigError);
        expect((error as ConfigError).cause).toBeUndefined();
      }
    });
  });

  it("returns values nobody can change afterwards", () => {
    const config = parseConfig(valid());

    expect(Object.isFrozen(config)).toBe(true);
    expect(Object.isFrozen(config.database)).toBe(true);
    expect(Object.isFrozen(config.storage)).toBe(true);
  });

  it("does not change the environment it was given", () => {
    const env = valid();
    const before = { ...env };
    parseConfig(env);
    expect(env).toEqual(before);
  });
});
