import { BACKUP_VARIABLES, ENV_NAMES, envSchema } from "./env.schema.js";
import type { Env } from "./env.schema.js";

// The one place the application learns about its environment. `parseConfig` is called once, at
// start-up; everything else receives the values it needs and never reads `process.env`.

type Storage = {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
};

type Backup = {
  readonly endpoint: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /** The key the dumps are encrypted to. Its private half is never on a server. */
  readonly publicKey: string;
};

export type Config = {
  readonly nodeEnv: Env["NODE_ENV"];
  readonly appMode: Env["APP_MODE"];
  /** The public origin, compared with the browser's `Origin` header. */
  readonly appBaseUrl: string;
  readonly port: number;
  readonly logLevel: Env["LOG_LEVEL"];
  /** The commit of the running image. Written to logs, never returned by an endpoint. */
  readonly releaseVersion: string;
  readonly database: { readonly url: string; readonly poolMax: number };
  /** The two secrets of sign-in. Present whenever the mode is `api`. */
  readonly sessionTokenPepper: string | undefined;
  readonly totpEncryptionKey: string | undefined;
  readonly storage: Storage;
  /** Present for the worker in production; absent on a developer's machine. */
  readonly backup: Backup | undefined;
  readonly idempotencyRetentionDays: number;
  readonly errorTrackingDsn: string | undefined;
  readonly alertWebhookUrl: string | undefined;
};

/** The environment is unusable. Names the variables at fault and never a value. */
export class ConfigError extends Error {
  override readonly name = "ConfigError";

  constructor(
    readonly variables: readonly string[],
    reasons: readonly string[],
  ) {
    super(`The configuration is not usable. ${reasons.join("; ")}.`);
  }
}

/** Pool sizes of docs/06-database-design.md §7.1: the worker runs one job at a time. */
const DEFAULT_POOL_MAX = { api: 10, worker: 3 } as const;

/** A variable left empty in an env file means the same as one that is not there. */
const withoutBlanks = (env: Readonly<Record<string, string | undefined>>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && entry[1].trim() !== "",
    ),
  );

const backupOf = (env: Env): Backup | undefined => {
  const [endpoint, bucket, accessKeyId, secretAccessKey, publicKey] = BACKUP_VARIABLES.map(
    (name) => env[name],
  );
  if (
    endpoint === undefined ||
    bucket === undefined ||
    accessKeyId === undefined ||
    secretAccessKey === undefined ||
    publicKey === undefined
  ) {
    return undefined;
  }
  return { endpoint, bucket, accessKeyId, secretAccessKey, publicKey };
};

const toConfig = (env: Env): Config => ({
  nodeEnv: env.NODE_ENV,
  appMode: env.APP_MODE,
  appBaseUrl: env.APP_BASE_URL,
  port: env.PORT,
  logLevel: env.LOG_LEVEL,
  releaseVersion: env.RELEASE_VERSION,
  database: Object.freeze({
    url: env.DATABASE_URL,
    poolMax: env.DATABASE_POOL_MAX ?? DEFAULT_POOL_MAX[env.APP_MODE],
  }),
  sessionTokenPepper: env.SESSION_TOKEN_PEPPER,
  totpEncryptionKey: env.TOTP_ENCRYPTION_KEY,
  storage: Object.freeze({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    bucket: env.S3_BUCKET,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
  }),
  backup: Object.freeze(backupOf(env)),
  idempotencyRetentionDays: env.IDEMPOTENCY_RETENTION_DAYS,
  errorTrackingDsn: env.ERROR_TRACKING_DSN,
  alertWebhookUrl: env.ALERT_WEBHOOK_URL,
});

/**
 * Checks the whole environment and returns it as typed, unchangeable values.
 * Throws one `ConfigError` listing every variable at fault, so a deployment is corrected in one go.
 */
export const parseConfig = (env: Readonly<Record<string, string | undefined>>): Config => {
  const result = envSchema.safeParse(withoutBlanks(env));
  if (result.success) {
    return Object.freeze(toConfig(result.data));
  }

  const reasons = new Map<string, string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0]);
    if (!reasons.has(name)) {
      reasons.set(name, `${name} ${issue.message}`);
    }
  }
  const order = (name: string): number => ENV_NAMES.indexOf(name as (typeof ENV_NAMES)[number]);
  const names = [...reasons.keys()].sort((left, right) => order(left) - order(right));

  // No `cause`: the validation error holds the values it refused.
  throw new ConfigError(
    names,
    names.map((name) => reasons.get(name) ?? name),
  );
};
