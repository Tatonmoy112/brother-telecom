import type { Permission, Role } from "@bt/contracts";
import { and, desc, eq, ne, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { sessions } from "../../../platform/db/schema/index.js";

// What the session guard reads on every request (docs/08-lld.md §6.2).

export type LoadedSession = {
  readonly sessionId: string;
  readonly expiresAt: Date;
  readonly lastSeenAt: Date;
  readonly steppedUpAt: Date | null;
  readonly userId: string;
  readonly name: string;
  readonly login: string;
  readonly role: Role;
  readonly isActive: boolean;
  readonly mustChangePassword: boolean;
  readonly hasSecondFactor: boolean;
  /** The permissions stored for the user. An Owner's are not read from here. */
  readonly permissions: readonly Permission[];
};

type SessionRow = {
  session_id: string;
  expires_at_ms: number;
  last_seen_at_ms: number;
  stepped_up_at_ms: number | null;
  user_id: string;
  name: string;
  login: string;
  role: Role;
  is_active: boolean;
  must_change_password: boolean;
  has_second_factor: boolean;
  permissions: Permission[];
} & Record<string, unknown>;

/**
 * The session with this token hash, its user and the user's permissions, in one statement.
 * Nothing about identity or permission is taken from the browser: it is all read here, on every
 * request, so a deactivated user or a changed permission takes effect on the next request.
 */
export const loadSession = async (
  tx: Tx,
  tokenHash: Buffer,
  toDate: (ms: number) => Date,
): Promise<LoadedSession | undefined> => {
  // Times are asked for as milliseconds: a timestamp read through raw `execute` arrives as text.
  const result = await tx.execute<SessionRow>(sql`
    SELECT s.id AS session_id,
           (extract(epoch FROM s.expires_at) * 1000)::float8 AS expires_at_ms,
           (extract(epoch FROM s.last_seen_at) * 1000)::float8 AS last_seen_at_ms,
           (extract(epoch FROM s.stepped_up_at) * 1000)::float8 AS stepped_up_at_ms,
           u.id AS user_id, u.name, u.login::text AS login, u.role, u.is_active, u.must_change_password,
           EXISTS (SELECT 1 FROM user_totp t
                    WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL) AS has_second_factor,
           ARRAY(SELECT p.permission FROM user_permissions p
                  WHERE p.user_id = u.id ORDER BY p.permission) AS permissions
      FROM sessions s
      JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ${tokenHash}`);
  const row = result.rows[0];
  if (row === undefined) {
    return undefined;
  }
  return {
    sessionId: row.session_id,
    expiresAt: toDate(row.expires_at_ms),
    lastSeenAt: toDate(row.last_seen_at_ms),
    steppedUpAt: row.stepped_up_at_ms === null ? null : toDate(row.stepped_up_at_ms),
    userId: row.user_id,
    name: row.name,
    login: row.login,
    role: row.role,
    isActive: row.is_active,
    mustChangePassword: row.must_change_password,
    hasSecondFactor: row.has_second_factor,
    permissions: row.permissions,
  };
};

export const touchSession = async (tx: Tx, sessionId: string, now: Date): Promise<void> => {
  await tx.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, sessionId));
};

/** Deletes one session. Says whether it existed. */
export const deleteSession = async (tx: Tx, sessionId: string): Promise<boolean> => {
  const deleted = await tx
    .delete(sessions)
    .where(eq(sessions.id, sessionId))
    .returning({ id: sessions.id });
  return deleted.length === 1;
};

/** Records that the password was entered again in this session, and forgets earlier mistakes. */
export const recordReentry = async (tx: Tx, sessionId: string, now: Date): Promise<void> => {
  await tx
    .update(sessions)
    .set({ steppedUpAt: now, stepUpFailures: 0 })
    .where(eq(sessions.id, sessionId));
};

/**
 * Counts one more wrong password at re-entry. Returns the count it has reached, or `undefined`
 * when the session no longer exists.
 */
export const countReentryFailure = async (
  tx: Tx,
  sessionId: string,
): Promise<number | undefined> => {
  const [row] = await tx
    .update(sessions)
    .set({ stepUpFailures: sql`${sessions.stepUpFailures} + 1` })
    .where(eq(sessions.id, sessionId))
    .returning({ failures: sessions.stepUpFailures });
  return row?.failures;
};

export type StoredSession = {
  readonly id: string;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly ip: string | null;
  readonly userAgent: string | null;
};

/** Every stored session of a user, the most recently used first. */
export const listSessions = (tx: Tx, userId: string): Promise<StoredSession[]> =>
  tx
    .select({
      id: sessions.id,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
      ip: sql<string | null>`host(${sessions.ip})`,
      userAgent: sessions.userAgent,
    })
    .from(sessions)
    .where(eq(sessions.userId, userId))
    .orderBy(desc(sessions.lastSeenAt), desc(sessions.createdAt), desc(sessions.id));

/** Deletes every session of the user but one. Returns how many were deleted. */
export const deleteOtherSessions = async (
  tx: Tx,
  userId: string,
  keepSessionId: string,
): Promise<number> => {
  const deleted = await tx
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), ne(sessions.id, keepSessionId)))
    .returning({ id: sessions.id });
  return deleted.length;
};

/** Deletes every session of a user: they are signed out everywhere, at once (09 §2.4). */
export const deleteAllSessions = async (tx: Tx, userId: string): Promise<void> => {
  await tx.delete(sessions).where(eq(sessions.userId, userId));
};

/**
 * Gives a session a new token, and counts the password as just entered. Returns when the session
 * ends, or `undefined` when it no longer exists.
 */
export const rotateSession = async (
  tx: Tx,
  input: { readonly sessionId: string; readonly tokenHash: Buffer; readonly now: Date },
): Promise<Date | undefined> => {
  const [row] = await tx
    .update(sessions)
    .set({
      tokenHash: input.tokenHash,
      steppedUpAt: input.now,
      stepUpFailures: 0,
      lastSeenAt: input.now,
    })
    .where(eq(sessions.id, input.sessionId))
    .returning({ expiresAt: sessions.expiresAt });
  return row?.expiresAt;
};
