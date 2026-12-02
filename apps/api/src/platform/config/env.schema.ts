import { z } from "zod";

// The environment variables of the API and the worker (docs/11-deployment-operations.md §3).
//
// Every rule carries its own fixed message. The messages describe what is expected and never repeat
// what was received, so a start-up failure cannot print a secret into the logs.

const NODE_ENVS = ["development", "test", "production"] as const;
const APP_MODES = ["api", "worker"] as const;
const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

const hasProtocol = (value: string, protocols: readonly string[]): boolean =>
  URL.canParse(value) && protocols.includes(new URL(value).protocol);

const text = (message: string): z.ZodString => z.string({ error: message }).min(1, message);

const webUrl = (message: string): z.ZodString =>
  text(message).refine((value) => hasProtocol(value, ["http:", "https:"]), message);

/** A whole number written in digits only: no sign, no decimals, no exponent, no spaces. */
const wholeNumber = (min: number, max: number, message: string): z.ZodType<number, string> =>
  z
    .string({ error: message })
    .refine((value) => /^\d{1,9}$/.test(value) && Number(value) >= min && Number(value) <= max, {
      error: message,
    })
    .transform(Number);

/** An origin has no path: the origin check compares it with the browser's `Origin` header. */
const isOrigin = (value: string): boolean =>
  hasProtocol(value, ["http:", "https:"]) && new URL(value).origin === value;

const isDatabaseUrl = (value: string): boolean => {
  if (!hasProtocol(value, ["postgres:", "postgresql:"])) {
    return false;
  }
  const url = new URL(value);
  return url.hostname !== "" && url.pathname.length > 1;
};

/** Bytes written in hex: hex digits only, two for each byte. */
const isHexBytes = (value: string): boolean => /^[0-9a-f]+$/i.test(value) && value.length % 2 === 0;

const MESSAGES = {
  NODE_ENV: "must be development, test or production",
  APP_MODE: "must be api or worker",
  APP_BASE_URL: "must be the public address, such as https://shop.example, with no path",
  PORT: "must be a whole number from 1 to 65535",
  LOG_LEVEL: `must be one of ${LOG_LEVELS.join(", ")}`,
  DATABASE_URL: "must be a postgres:// address that names a host and a database",
  DATABASE_POOL_MAX: "must be a whole number from 1 to 50",
  SESSION_TOKEN_PEPPER: "must be at least 32 random bytes written in hex (64 characters or more)",
  TOTP_ENCRYPTION_KEY: "must be exactly 32 random bytes written in hex (64 characters)",
  S3_ENDPOINT: "must be an http or https address",
  REQUIRED: "is required",
  IDEMPOTENCY_RETENTION_DAYS: "must be a whole number from 1 to 365",
  ERROR_TRACKING_DSN: "must be an http or https address",
  ALERT_WEBHOOK_URL: "must be an http or https address",
  BACKUP_S3_ENDPOINT: "must be an http or https address",
  HTTPS_IN_PRODUCTION: "must be an https address in production",
  REQUIRED_FOR_API: "is required when APP_MODE is api",
  REQUIRED_FOR_PRODUCTION_WORKER: "is required for the worker in production",
  BACKUP_INCOMPLETE: "is required when any other backup variable is set",
} as const;

/** The variables in the order of the table in document 11 §3; faults are reported in this order. */
const variables = z.object({
  NODE_ENV: z.enum(NODE_ENVS, { error: MESSAGES.NODE_ENV }),
  APP_MODE: z.enum(APP_MODES, { error: MESSAGES.APP_MODE }),
  APP_BASE_URL: text(MESSAGES.APP_BASE_URL).refine(isOrigin, MESSAGES.APP_BASE_URL),
  PORT: wholeNumber(1, 65_535, MESSAGES.PORT),
  LOG_LEVEL: z.enum(LOG_LEVELS, { error: MESSAGES.LOG_LEVEL }).default("info"),
  RELEASE_VERSION: text(MESSAGES.REQUIRED).default("unknown"),
  DATABASE_URL: text(MESSAGES.DATABASE_URL).refine(isDatabaseUrl, MESSAGES.DATABASE_URL),
  DATABASE_POOL_MAX: wholeNumber(1, 50, MESSAGES.DATABASE_POOL_MAX).optional(),
  SESSION_TOKEN_PEPPER: text(MESSAGES.SESSION_TOKEN_PEPPER)
    .refine((value) => isHexBytes(value) && value.length >= 64, MESSAGES.SESSION_TOKEN_PEPPER)
    .optional(),
  TOTP_ENCRYPTION_KEY: text(MESSAGES.TOTP_ENCRYPTION_KEY)
    .refine((value) => isHexBytes(value) && value.length === 64, MESSAGES.TOTP_ENCRYPTION_KEY)
    .optional(),
  S3_ENDPOINT: webUrl(MESSAGES.S3_ENDPOINT),
  S3_REGION: text(MESSAGES.REQUIRED),
  S3_BUCKET: text(MESSAGES.REQUIRED),
  S3_ACCESS_KEY_ID: text(MESSAGES.REQUIRED),
  S3_SECRET_ACCESS_KEY: text(MESSAGES.REQUIRED),
  BACKUP_S3_ENDPOINT: webUrl(MESSAGES.BACKUP_S3_ENDPOINT).optional(),
  BACKUP_S3_BUCKET: text(MESSAGES.REQUIRED).optional(),
  BACKUP_S3_ACCESS_KEY_ID: text(MESSAGES.REQUIRED).optional(),
  BACKUP_S3_SECRET_ACCESS_KEY: text(MESSAGES.REQUIRED).optional(),
  BACKUP_PUBLIC_KEY: text(MESSAGES.REQUIRED).optional(),
  IDEMPOTENCY_RETENTION_DAYS: wholeNumber(1, 365, MESSAGES.IDEMPOTENCY_RETENTION_DAYS).default(30),
  ERROR_TRACKING_DSN: webUrl(MESSAGES.ERROR_TRACKING_DSN).optional(),
  ALERT_WEBHOOK_URL: webUrl(MESSAGES.ALERT_WEBHOOK_URL).optional(),
});

type Variables = z.infer<typeof variables>;
type Name = keyof Variables;

const API_SECRETS = ["SESSION_TOKEN_PEPPER", "TOTP_ENCRYPTION_KEY"] as const satisfies Name[];

export const BACKUP_VARIABLES = [
  "BACKUP_S3_ENDPOINT",
  "BACKUP_S3_BUCKET",
  "BACKUP_S3_ACCESS_KEY_ID",
  "BACKUP_S3_SECRET_ACCESS_KEY",
  "BACKUP_PUBLIC_KEY",
] as const satisfies Name[];

/** The variables that must be present, given the mode and the environment the others describe. */
const requiredTogether = (env: Variables): ReadonlyMap<Name, string> => {
  const required = new Map<Name, string>();
  const isProductionWorker = env.APP_MODE === "worker" && env.NODE_ENV === "production";

  if (env.APP_MODE === "api") {
    for (const name of API_SECRETS) {
      required.set(name, MESSAGES.REQUIRED_FOR_API);
    }
  }
  if (BACKUP_VARIABLES.some((name) => env[name] !== undefined)) {
    for (const name of BACKUP_VARIABLES) {
      required.set(name, MESSAGES.BACKUP_INCOMPLETE);
    }
  }
  if (isProductionWorker) {
    for (const name of [...BACKUP_VARIABLES, "ALERT_WEBHOOK_URL"] as const) {
      required.set(name, MESSAGES.REQUIRED_FOR_PRODUCTION_WORKER);
    }
  }
  return required;
};

export const envSchema = variables.superRefine((env, context) => {
  for (const [name, message] of requiredTogether(env)) {
    if (env[name] === undefined) {
      context.addIssue({ code: "custom", path: [name], message });
    }
  }
  // Session cookies are sent only over https (docs/09-security.md), so sign-in could not work.
  if (env.NODE_ENV === "production" && !env.APP_BASE_URL.startsWith("https://")) {
    context.addIssue({
      code: "custom",
      path: ["APP_BASE_URL"],
      message: MESSAGES.HTTPS_IN_PRODUCTION,
    });
  }
});

export type Env = z.infer<typeof envSchema>;

/** The names of the variables, in the order faults are reported. */
export const ENV_NAMES = Object.keys(variables.shape) as readonly Name[];
