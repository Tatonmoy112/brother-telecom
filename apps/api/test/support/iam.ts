import { randomInt } from "node:crypto";

import type { Response } from "supertest";

import { hashBackupCode, newBackupCodes } from "../../src/modules/iam/services/backup-codes.js";
import type { PasswordHasher } from "../../src/modules/iam/services/password-hasher.js";
import { sealSecret } from "../../src/modules/iam/services/secret-box.js";
import { codeAt, newTotpSecret, stepAt } from "../../src/modules/iam/services/totp.js";
import type { Clock } from "../../src/platform/clock/clock.js";
import { fixedClock } from "../../src/platform/clock/fixed-clock.js";

import { testEnv } from "./app.js";
import type { TestApp } from "./app.js";
import { app as database, newId } from "./database.js";

// Helpers for the tests of sign-in and of everything behind it.

export const SESSION_COOKIE = "__Host-bt_session";

/**
 * A hasher that does no real hashing, for tests that sign in many times (throttling, guards).
 * The real one is tested on its own and used by the sign-in tests.
 */
export const fakeHasher = (): PasswordHasher & { verifications: number } => {
  const self = {
    verifications: 0,
    hash: (password: string) => Promise.resolve(`fake$${password}`),
    verify: (stored: string, password: string) => {
      self.verifications += 1;
      return Promise.resolve(password.length <= 128 && stored === `fake$${password}`);
    },
    verifyDummy: (): Promise<false> => {
      self.verifications += 1;
      return Promise.resolve(false);
    },
    needsRehash: () => false,
  };
  return self;
};

/** A clock the test moves forward by hand. */
export type MovableClock = Clock & { readonly advance: (ms: number) => void };

export const movableClock = (startIso: string): MovableClock => {
  let offset = 0;
  const start = fixedClock(startIso).now().getTime();
  const current = (): Clock => fixedClock(new Date(start + offset).toISOString());
  return {
    now: () => current().now(),
    today: () => current().today(),
    advance: (ms) => {
      offset += ms;
    },
  };
};

type NewUser = {
  readonly role?: "owner" | "staff";
  readonly passwordHash: string;
  readonly login?: string;
  readonly name?: string;
  readonly isActive?: boolean;
  readonly mustChangePassword?: boolean;
  readonly permissions?: readonly string[];
  readonly row?: Readonly<Record<string, unknown>>;
};

export type TestUser = { readonly id: string; readonly login: string };

/** A user in the shared test database, with a login name no other test uses. */
export const createUser = async (input: NewUser): Promise<TestUser> => {
  const id = newId();
  const row: Record<string, unknown> = {
    id,
    name: input.name ?? "Test User",
    login: input.login ?? `user.${id.slice(-12)}`,
    password_hash: input.passwordHash,
    role: input.role ?? "staff",
    is_active: input.isActive ?? true,
    must_change_password: input.mustChangePassword ?? false,
    ...input.row,
  };
  const columns = Object.keys(row);
  await database.query(
    `insert into users (${columns.join(", ")}) values (${columns.map((_, index) => `$${String(index + 1)}`).join(", ")})`,
    Object.values(row),
  );
  for (const permission of input.permissions ?? (row["role"] === "staff" ? ["sales.create"] : [])) {
    await database.query("insert into user_permissions (user_id, permission) values ($1, $2)", [
      id,
      permission,
    ]);
  }
  return { id, login: String(row["login"]) };
};

// Test files run in separate processes against one database, and the sign-in limits count by
// address there. Each process therefore takes its addresses from a place of its own in 10.0.0.0/8,
// chosen at random: with a few hundred addresses used out of sixteen million, two processes
// practically never meet. (A place derived from the process ID did collide now and then, and a
// test then found "its" address already refused by the throttling tests.)
const ADDRESS_SPACE = 2 ** 24;
const firstAddress = randomInt(ADDRESS_SPACE);
let addressSerial = 0;
/** A client address no other test uses, so the per-address limits of one test never meet another's. */
export const newAddress = (): string => {
  addressSerial += 1;
  const place = (firstAddress + addressSerial) % ADDRESS_SPACE;
  return `10.${String(place >> 16)}.${String((place >> 8) & 255)}.${String(place & 255)}`;
};

type Credentials = { readonly login: string; readonly password: string; readonly ip?: string };

export const signIn = (server: TestApp, credentials: Credentials): Promise<Response> =>
  server
    .http()
    .post("/api/v1/auth/login")
    .set("X-Forwarded-For", credentials.ip ?? newAddress())
    .send({ login: credentials.login, password: credentials.password });

/** The session cookie a response set, as the `Cookie` header of a later request; "" when none. */
export const cookieOf = (response: Response): string => {
  const header = response.headers["set-cookie"] as string[] | string | undefined;
  const cookies = header === undefined ? [] : [header].flat();
  const session = cookies.find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`));
  return session?.split(";")[0] ?? "";
};

/** The whole `Set-Cookie` line of the session cookie, for checking its attributes. */
export const setCookieLine = (response: Response): string => {
  const header = response.headers["set-cookie"] as string[] | string | undefined;
  const cookies = header === undefined ? [] : [header].flat();
  return cookies.find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`)) ?? "";
};

/** An Owner who has finished enrolment, with what only their phone and their paper would hold. */
export type EnrolledOwner = TestUser & {
  readonly secret: Buffer;
  readonly backupCodes: readonly string[];
};

/**
 * An Owner with a confirmed authenticator and ten backup codes, written straight into the database
 * under the test environment's key. Enrolment through the API has its own tests.
 */
export const createEnrolledOwner = async (input: NewUser): Promise<EnrolledOwner> => {
  const user = await createUser({ ...input, role: "owner" });
  const key = testEnv()["TOTP_ENCRYPTION_KEY"] ?? "";
  const secret = newTotpSecret();
  const backupCodes = newBackupCodes();
  await database.query(
    "insert into user_totp (user_id, secret_encrypted, confirmed_at) values ($1, $2, now())",
    [user.id, sealSecret(key, user.id, secret)],
  );
  for (const code of backupCodes) {
    await database.query("insert into user_backup_codes (user_id, code_hash) values ($1, $2)", [
      user.id,
      hashBackupCode(key, code),
    ]);
  }
  return { ...user, secret, backupCodes };
};

/** The code an authenticator app shows at this moment, or a number of 30-second steps away. */
export const codeFor = (secret: Buffer, now: Date, stepsAway = 0): string =>
  codeAt(secret, stepAt(now) + BigInt(stepsAway));

/** The first step of an Owner's sign-in: the pending token the second step needs. */
export const pendingTokenOf = async (
  server: TestApp,
  credentials: Credentials,
): Promise<string> => {
  const response = await signIn(server, credentials);
  const { pendingToken } = response.body as { pendingToken?: string };
  if (response.status !== 200 || pendingToken === undefined) {
    throw new Error(`Sign-in did not ask for a code: ${String(response.status)}`);
  }
  return pendingToken;
};

type Verification = { readonly pendingToken: string; readonly code: string; readonly ip: string };

/** The second step of an Owner's sign-in (API-AUTH-10). */
export const verifyCode = (server: TestApp, input: Verification): Promise<Response> =>
  server
    .http()
    .post("/api/v1/auth/login/verify")
    .set("X-Forwarded-For", input.ip)
    .send({ pendingToken: input.pendingToken, code: input.code });

/** Both steps of an Owner's sign-in; gives the session cookie. `now` is the server's time. */
export const signInOwner = async (
  server: TestApp,
  owner: EnrolledOwner,
  input: { readonly password: string; readonly now: Date; readonly stepsAway?: number },
): Promise<string> => {
  const ip = newAddress();
  const pendingToken = await pendingTokenOf(server, {
    login: owner.login,
    password: input.password,
    ip,
  });
  const response = await verifyCode(server, {
    pendingToken,
    code: codeFor(owner.secret, input.now, input.stepsAway ?? 0),
    ip,
  });
  const cookie = cookieOf(response);
  if (cookie === "") {
    throw new Error(`The Owner's second step failed: ${String(response.status)}`);
  }
  return cookie;
};
