import { loginSchema } from "@bt/contracts";
import { assertPasswordAllowed, DomainError } from "@bt/domain";
import { sql } from "drizzle-orm";

import type { Clock } from "../../platform/clock/clock.js";
import { addMs } from "../../platform/clock/shop-time.js";
import type { Database } from "../../platform/db/database.js";
import type { IdGenerator } from "../../platform/db/id-generator.js";
import { users } from "../../platform/db/schema/index.js";
import type { AuditService } from "../audit/services/audit.service.js";

import { isCommonPassword } from "./services/common-passwords.js";
import type { PasswordHasher } from "./services/password-hasher.js";

// The first Owner (docs/09-security.md §2.1). There is no sign-up and nobody to create the first
// account, so the operator runs this once during the first deployment. It works only on a
// database with no user at all; afterwards accounts are created by an Owner, in the application.

type Refusal = "users_exist" | "login_not_allowed" | "password_not_allowed";

const MESSAGES: Readonly<Record<Refusal, string>> = {
  users_exist: "A user already exists. The first Owner can be created only on an empty database.",
  login_not_allowed:
    "The login name must be 3 to 40 letters, digits, dots, underscores or hyphens.",
  password_not_allowed:
    "The password is not allowed: it must be 10 to 128 characters, and not the login name, the shop name or a commonly used password.",
};

/** The command did not create an Owner, for a reason the operator can act on. */
export class BootstrapRefused extends Error {
  override readonly name = "BootstrapRefused";

  constructor(readonly reason: Refusal) {
    super(MESSAGES[reason]);
  }
}

type Parts = {
  readonly database: Database;
  readonly clock: Clock;
  readonly newId: IdGenerator;
  readonly hasher: PasswordHasher;
  readonly audit: AuditService;
};

type Input = { readonly login: string; readonly password: string };

/** A password someone else has seen is temporary: it must be changed within this time. */
const TEMPORARY_PASSWORD_MS = 72 * 3_600_000;

type ShopRow = { name: string } & Record<string, unknown>;

/** Creates the first Owner and returns the new user's ID. Throws `BootstrapRefused` otherwise. */
export const bootstrapOwner = async (parts: Parts, input: Input): Promise<{ id: string }> => {
  const login = loginSchema.safeParse(input.login);
  if (!login.success) {
    throw new BootstrapRefused("login_not_allowed");
  }
  const shop = await parts.database.transaction((tx) =>
    tx.execute<ShopRow>(sql`SELECT name FROM business_settings`),
  );
  try {
    assertPasswordAllowed({
      password: input.password,
      login: login.data,
      name: login.data,
      shopName: shop.rows[0]?.name ?? "",
      isCommon: isCommonPassword,
    });
  } catch (error) {
    if (error instanceof DomainError) {
      // A new error: the rule's own error must never travel with the password near it.
      throw new BootstrapRefused("password_not_allowed");
    }
    throw error;
  }

  // Hashed before the transaction begins: nothing slow runs inside one.
  const passwordHash = await parts.hasher.hash(input.password);
  const id = parts.newId();

  await parts.database.transaction(async (tx) => {
    // Two operators starting the command at the same moment: the second waits here, and then
    // finds the first one's user.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('bt-bootstrap-owner'))`);
    if ((await tx.$count(users)) > 0) {
      throw new BootstrapRefused("users_exist");
    }
    await tx.insert(users).values({
      id,
      name: login.data,
      login: login.data,
      passwordHash,
      role: "owner",
      mustChangePassword: true,
      tempPasswordExpiresAt: addMs(parts.clock.now(), TEMPORARY_PASSWORD_MS),
    });
    await parts.audit.record(
      tx,
      {
        action: "user.bootstrap",
        entityType: "user",
        entityId: id,
        reference: login.data,
        after: { login: login.data, role: "owner" },
      },
      { requestId: `bootstrap-${id}` },
    );
  });
  return { id };
};
