import { and, eq, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { users } from "../../../platform/db/schema/index.js";

// What a password check and a password change read and write (docs/09-security.md §2.2).

/** The stored hash of a user's password; `undefined` when the user does not exist. */
export const findPasswordHash = async (tx: Tx, userId: string): Promise<string | undefined> => {
  const [row] = await tx
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, userId));
  return row?.passwordHash;
};

type ShopRow = { name: string } & Record<string, unknown>;

/** The shop's name, which may not be used as a password. Empty when none is set yet. */
export const findShopName = async (tx: Tx): Promise<string> => {
  const result = await tx.execute<ShopRow>(sql`SELECT name FROM business_settings`);
  return result.rows[0]?.name ?? "";
};

type Replacement = {
  readonly userId: string;
  /** The hash the current password was checked against: a password changed meanwhile is kept. */
  readonly oldHash: string;
  readonly newHash: string;
  readonly now: Date;
};

/**
 * Stores the user's own new password. It is no longer a temporary one: the forced change and its
 * expiry are cleared. `false` when the password was changed by another request meanwhile.
 */
export const replaceOwnPassword = async (tx: Tx, input: Replacement): Promise<boolean> => {
  const changed = await tx
    .update(users)
    .set({
      passwordHash: input.newHash,
      mustChangePassword: false,
      tempPasswordExpiresAt: null,
      passwordChangedAt: input.now,
    })
    .where(and(eq(users.id, input.userId), eq(users.passwordHash, input.oldHash)))
    .returning({ id: users.id });
  return changed.length === 1;
};
