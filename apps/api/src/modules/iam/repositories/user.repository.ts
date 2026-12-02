import type { Permission, Role, UserListQuery } from "@bt/contracts";
import { and, asc, desc, eq, ilike, isNotNull, or, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { userPermissions, users } from "../../../platform/db/schema/index.js";

// What user management reads and writes (docs/08-lld.md §5, `Iam.saveUser`). Every function takes
// the transaction it runs in. A password hash is written here and never read.

/** A user as user management sees them. */
export type UserRecord = {
  readonly id: string;
  readonly name: string;
  readonly login: string;
  readonly role: Role;
  readonly isActive: boolean;
  readonly mustChangePassword: boolean;
  readonly pausedUntil: Date | null;
  readonly lastLoginAt: Date | null;
  readonly version: number;
  readonly hasSecondFactor: boolean;
  readonly canEnterPurchases: boolean;
};

const RECORD = {
  id: users.id,
  name: users.name,
  login: users.login,
  role: sql<Role>`users.role`,
  isActive: users.isActive,
  mustChangePassword: users.mustChangePassword,
  pausedUntil: users.pausedUntil,
  lastLoginAt: users.lastLoginAt,
  version: users.version,
  hasSecondFactor: sql<boolean>`EXISTS (SELECT 1 FROM user_totp t
    WHERE t.user_id = users.id AND t.confirmed_at IS NOT NULL)`,
  canEnterPurchases: sql<boolean>`EXISTS (SELECT 1 FROM user_permissions p
    WHERE p.user_id = users.id AND p.permission = 'purchase.create')`,
};

/** In a search, `%`, `_` and `\` are what the user typed, not wildcards (SRS FR-GEN-018). */
const containing = (text: string): string => `%${text.replace(/[\\%_]/g, "\\$&")}%`;

export type UserPage = { readonly rows: UserRecord[]; readonly total: number };

/** One page of users, and how many match in all. The search looks at the name and the login. */
export const listUsers = async (tx: Tx, query: UserListQuery): Promise<UserPage> => {
  const pattern = query.q === undefined || query.q === "" ? undefined : containing(query.q);
  const matching =
    pattern === undefined ? undefined : or(ilike(users.name, pattern), ilike(users.login, pattern));
  const column = query.sort?.key === "login" ? users.login : users.name;
  const direction = query.sort?.descending === true ? desc : asc;

  const rows = await tx
    .select(RECORD)
    .from(users)
    .where(matching)
    .orderBy(direction(column), asc(users.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { rows, total: await tx.$count(users, matching) };
};

export const findUser = async (tx: Tx, id: string): Promise<UserRecord | undefined> => {
  const [row] = await tx.select(RECORD).from(users).where(eq(users.id, id));
  return row;
};

type NewUser = {
  readonly id: string;
  readonly name: string;
  readonly login: string;
  readonly passwordHash: string;
  readonly role: Role;
  readonly isActive: boolean;
  readonly tempPasswordExpiresAt: Date;
  readonly actorId: string;
};

/** A new account. Its password is one the Owner typed, so it is temporary. */
export const insertUser = async (tx: Tx, user: NewUser): Promise<void> => {
  await tx.insert(users).values({
    id: user.id,
    name: user.name,
    login: user.login,
    passwordHash: user.passwordHash,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: true,
    tempPasswordExpiresAt: user.tempPasswordExpiresAt,
    createdBy: user.actorId,
    updatedBy: user.actorId,
  });
};

type UserEdit = {
  readonly id: string;
  /** The version the edit was made against. */
  readonly version: number;
  readonly name: string;
  readonly role: Role;
  readonly isActive: boolean;
  readonly actorId: string;
  readonly now: Date;
};

/**
 * Writes an edit, if the user still has the version it was made against. An Owner is never
 * paused, so a change of role to Owner clears a pause in the same statement (document 06 §4.1).
 */
export const updateUser = async (tx: Tx, edit: UserEdit): Promise<boolean> => {
  const updated = await tx
    .update(users)
    .set({
      name: edit.name,
      role: edit.role,
      isActive: edit.isActive,
      ...(edit.role === "owner" ? { pausedUntil: null } : {}),
      version: sql`${users.version} + 1`,
      updatedAt: edit.now,
      updatedBy: edit.actorId,
    })
    .where(and(eq(users.id, edit.id), eq(users.version, edit.version)))
    .returning({ id: users.id });
  return updated.length === 1;
};

/**
 * Locks every active Owner row until the transaction ends, in the order of document 06 §7
 * step 1, and returns their IDs as they are once the lock is held.
 */
export const lockActiveOwners = async (tx: Tx): Promise<string[]> => {
  const rows = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, "owner"), eq(users.isActive, true)))
    .orderBy(asc(users.id))
    .for("no key update");
  return rows.map((row) => row.id);
};

export const grantPermissions = async (
  tx: Tx,
  userId: string,
  permissions: readonly Permission[],
): Promise<void> => {
  await tx
    .insert(userPermissions)
    .values(permissions.map((permission) => ({ userId, permission })))
    .onConflictDoNothing();
};

export const revokePermission = async (
  tx: Tx,
  userId: string,
  permission: Permission,
): Promise<void> => {
  await tx
    .delete(userPermissions)
    .where(and(eq(userPermissions.userId, userId), eq(userPermissions.permission, permission)));
};

/** An Owner holds no permission rows: the role implies every permission (document 06 §4.1). */
export const deletePermissions = async (tx: Tx, userId: string): Promise<void> => {
  await tx.delete(userPermissions).where(eq(userPermissions.userId, userId));
};

type TemporaryPassword = {
  readonly userId: string;
  readonly passwordHash: string;
  readonly expiresAt: Date;
  /** Null when the recovery tool sets it: no user did. */
  readonly actorId: string | null;
  readonly now: Date;
};

/** Replaces a user's password with a temporary one. `false` when the user does not exist. */
export const setTemporaryPassword = async (tx: Tx, input: TemporaryPassword): Promise<boolean> => {
  const updated = await tx
    .update(users)
    .set({
      passwordHash: input.passwordHash,
      mustChangePassword: true,
      tempPasswordExpiresAt: input.expiresAt,
      passwordChangedAt: input.now,
      updatedAt: input.now,
      updatedBy: input.actorId,
    })
    .where(eq(users.id, input.userId))
    .returning({ id: users.id });
  return updated.length === 1;
};

type Release = { readonly userId: string; readonly actorId: string; readonly now: Date };

/** Lifts a pause set by sign-in throttling. `false` when the account was not paused. */
export const clearPause = async (tx: Tx, input: Release): Promise<boolean> => {
  const updated = await tx
    .update(users)
    .set({ pausedUntil: null, updatedAt: input.now, updatedBy: input.actorId })
    .where(and(eq(users.id, input.userId), isNotNull(users.pausedUntil)))
    .returning({ id: users.id });
  return updated.length === 1;
};
