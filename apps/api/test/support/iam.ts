import type { Response } from "supertest";

import type { PasswordHasher } from "../../src/modules/iam/services/password-hasher.js";
import type { Clock } from "../../src/platform/clock/clock.js";
import { fixedClock } from "../../src/platform/clock/fixed-clock.js";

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

let addressSerial = 0;
/** A client address no other test uses, so the per-address limits of one test never meet another's. */
export const newAddress = (): string => {
  addressSerial += 1;
  return `198.51.${String(Math.floor(addressSerial / 250) + (process.pid % 200))}.${String((addressSerial % 250) + 1)}`;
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
