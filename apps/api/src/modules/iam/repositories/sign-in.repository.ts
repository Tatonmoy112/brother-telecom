import type { Permission, Role } from "@bt/contracts";
import { and, eq, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import {
  loginAttempts,
  loginChallenges,
  securityEvents,
  sessions,
  users,
  userTotp,
} from "../../../platform/db/schema/index.js";

// What sign-in reads and writes (docs/08-lld.md §6.1). Every function takes the transaction it
// runs in; none starts one.

export type Account = {
  readonly id: string;
  readonly name: string;
  readonly login: string;
  readonly role: Role;
  readonly passwordHash: string;
  readonly isActive: boolean;
  readonly mustChangePassword: boolean;
  readonly tempPasswordExpiresAt: Date | null;
  readonly pausedUntil: Date | null;
  /** True when the account has a confirmed authenticator. */
  readonly hasSecondFactor: boolean;
};

/** The account with this login name, compared without regard to letter case. */
export const findAccountByLogin = async (tx: Tx, login: string): Promise<Account | undefined> => {
  const [row] = await tx
    .select({
      id: users.id,
      name: users.name,
      login: users.login,
      role: users.role,
      passwordHash: users.passwordHash,
      isActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
      tempPasswordExpiresAt: users.tempPasswordExpiresAt,
      pausedUntil: users.pausedUntil,
      confirmedAt: userTotp.confirmedAt,
    })
    .from(users)
    .leftJoin(userTotp, eq(userTotp.userId, users.id))
    .where(eq(users.login, login));
  if (row === undefined) {
    return undefined;
  }
  const { confirmedAt, role, ...account } = row;
  return { ...account, role: role as Role, hasSecondFactor: confirmedAt !== null };
};

export type FailureCounts = {
  readonly fromAddress: number;
  readonly forAccountFromAddress: number;
  readonly forAccount: number;
};

type CountRow = { from_address: number; pair: number; account: number } & Record<string, unknown>;

/**
 * Failed sign-in attempts since `since`. Failed approvals sent by a seller are a different source
 * and are not counted: they must never refuse the Owner's own sign-in (FR-AUTH-022).
 */
export const countFailures = async (
  tx: Tx,
  input: { readonly ip: string; readonly userId: string | undefined; readonly since: Date },
): Promise<FailureCounts> => {
  const userId = input.userId ?? null;
  const result = await tx.execute<CountRow>(sql`
    SELECT count(*) FILTER (WHERE ip = ${input.ip}::inet)::int AS from_address,
           count(*) FILTER (WHERE ip = ${input.ip}::inet AND user_id = ${userId}::uuid)::int AS pair,
           count(*) FILTER (WHERE user_id = ${userId}::uuid)::int AS account
      FROM login_attempts
     WHERE NOT succeeded AND source = 'sign_in' AND attempted_at >= ${input.since.toISOString()}::timestamptz
       AND (ip = ${input.ip}::inet OR user_id = ${userId}::uuid)`);
  const row = result.rows[0];
  return {
    fromAddress: row?.from_address ?? 0,
    forAccountFromAddress: row?.pair ?? 0,
    forAccount: row?.account ?? 0,
  };
};

type Attempt = {
  readonly id: string;
  readonly userId: string | undefined;
  readonly ip: string;
  readonly at: Date;
  readonly succeeded: boolean;
};

export const insertAttempt = async (tx: Tx, attempt: Attempt): Promise<void> => {
  await tx.insert(loginAttempts).values({
    id: attempt.id,
    userId: attempt.userId ?? null,
    ip: attempt.ip,
    attemptedAt: attempt.at,
    succeeded: attempt.succeeded,
  });
};

export type SecurityEvent = {
  readonly id: string;
  readonly kind: string;
  readonly userId?: string | undefined;
  readonly ip: string | undefined;
  readonly at: Date;
  /** A reason or a route pattern. Never a typed login, a password or a request body. */
  readonly detail?: Readonly<Record<string, string>>;
};

export const insertSecurityEvent = async (tx: Tx, event: SecurityEvent): Promise<void> => {
  await tx.insert(securityEvents).values({
    id: event.id,
    kind: event.kind,
    userId: event.userId ?? null,
    ip: event.ip === undefined || event.ip === "" ? null : event.ip,
    occurredAt: event.at,
    detail: event.detail ?? null,
  });
};

/** Pauses a staff account, unless it is paused already. Says whether this call paused it. */
export const pauseStaff = async (
  tx: Tx,
  userId: string,
  until: Date,
  now: Date,
): Promise<boolean> => {
  const paused = await tx
    .update(users)
    .set({ pausedUntil: until })
    .where(
      and(
        eq(users.id, userId),
        eq(users.role, "staff"),
        sql`(${users.pausedUntil} IS NULL OR ${users.pausedUntil} <= ${now.toISOString()}::timestamptz)`,
      ),
    )
    .returning({ id: users.id });
  return paused.length === 1;
};

/** True when this user has signed in successfully from this address before. */
export const hasSignedInFrom = async (tx: Tx, userId: string, ip: string): Promise<boolean> =>
  (await tx.$count(
    loginAttempts,
    and(
      eq(loginAttempts.userId, userId),
      eq(loginAttempts.succeeded, true),
      sql`${loginAttempts.ip} = ${ip}::inet`,
    ),
  )) > 0;

/** True when this user has signed in successfully at all. */
export const hasSignedInBefore = async (tx: Tx, userId: string): Promise<boolean> =>
  (await tx.$count(
    loginAttempts,
    and(eq(loginAttempts.userId, userId), eq(loginAttempts.succeeded, true)),
  )) > 0;

export const recordSignIn = async (
  tx: Tx,
  input: {
    readonly userId: string;
    readonly at: Date;
    readonly newPasswordHash: string | undefined;
  },
): Promise<void> => {
  await tx
    .update(users)
    .set({
      lastLoginAt: input.at,
      ...(input.newPasswordHash === undefined ? {} : { passwordHash: input.newPasswordHash }),
    })
    .where(eq(users.id, input.userId));
};

type NewSession = {
  readonly id: string;
  readonly tokenHash: Buffer;
  readonly userId: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
  readonly ip: string;
  readonly userAgent: string | undefined;
};

export const insertSession = async (tx: Tx, session: NewSession): Promise<void> => {
  await tx.insert(sessions).values({
    id: session.id,
    tokenHash: session.tokenHash,
    userId: session.userId,
    createdAt: session.createdAt,
    lastSeenAt: session.createdAt,
    expiresAt: session.expiresAt,
    ip: session.ip === "" ? null : session.ip,
    userAgent: session.userAgent ?? null,
  });
};

type NewChallenge = {
  readonly id: string;
  readonly tokenHash: Buffer;
  readonly userId: string;
  readonly ip: string;
  readonly createdAt: Date;
  readonly expiresAt: Date;
};

export const insertChallenge = async (tx: Tx, challenge: NewChallenge): Promise<void> => {
  await tx.insert(loginChallenges).values(challenge);
};

export const updatePasswordHash = async (
  tx: Tx,
  userId: string,
  passwordHash: string,
): Promise<void> => {
  await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
};

type PermissionRow = { permission: Permission } & Record<string, unknown>;

/** The permissions stored for a user, sorted. An Owner's are not read from here: they hold all. */
export const findPermissions = async (tx: Tx, userId: string): Promise<Permission[]> => {
  const result = await tx.execute<PermissionRow>(
    sql`SELECT permission FROM user_permissions WHERE user_id = ${userId} ORDER BY permission`,
  );
  return result.rows.map((row) => row.permission);
};
