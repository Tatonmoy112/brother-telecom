import type { Role } from "@bt/contracts";
import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import {
  loginChallenges,
  userBackupCodes,
  users,
  userTotp,
} from "../../../platform/db/schema/index.js";

// What the second factor reads and writes (docs/08-lld.md §6.1 step 9 and §6.2b). Every function
// takes the transaction it runs in. Whatever may be used only once is claimed by a conditional
// UPDATE, and the function says whether this call was the one that claimed it (docs/06 §7).

export type StoredTotp = {
  readonly secretEncrypted: Buffer;
  readonly confirmedAt: Date | null;
  /** The secret of a replacement that is under way; sign-in never uses it. */
  readonly pendingSecretEncrypted: Buffer | null;
};

export const findTotp = async (tx: Tx, userId: string): Promise<StoredTotp | undefined> => {
  const [row] = await tx
    .select({
      secretEncrypted: userTotp.secretEncrypted,
      confirmedAt: userTotp.confirmedAt,
      pendingSecretEncrypted: userTotp.pendingSecretEncrypted,
    })
    .from(userTotp)
    .where(eq(userTotp.userId, userId));
  return row;
};

/** Locks the user's confirmed authenticator until the transaction ends. `false` when there is none. */
export const lockConfirmedTotp = async (tx: Tx, userId: string): Promise<boolean> => {
  const rows = await tx
    .select({ userId: userTotp.userId })
    .from(userTotp)
    .where(and(eq(userTotp.userId, userId), isNotNull(userTotp.confirmedAt)))
    .for("update");
  return rows.length === 1;
};

type NewSecret = {
  readonly userId: string;
  readonly secretEncrypted: Buffer;
  readonly now: Date;
};

/**
 * Stores a secret that is not confirmed yet, in place of an earlier unconfirmed one. A confirmed
 * authenticator is never touched: the answer is then `false` and nothing was written.
 */
export const saveUnconfirmedSecret = async (tx: Tx, input: NewSecret): Promise<boolean> => {
  const written = await tx
    .insert(userTotp)
    .values({
      userId: input.userId,
      secretEncrypted: input.secretEncrypted,
      createdAt: input.now,
    })
    .onConflictDoUpdate({
      target: userTotp.userId,
      set: { secretEncrypted: input.secretEncrypted, createdAt: input.now, lastUsedStep: null },
      setWhere: isNull(userTotp.confirmedAt),
    })
    .returning({ userId: userTotp.userId });
  return written.length === 1;
};

type Confirmation = {
  readonly userId: string;
  /** The stored value the code was checked against: a secret replaced meanwhile is not confirmed. */
  readonly secretEncrypted: Buffer;
  readonly step: bigint;
  readonly now: Date;
};

/** Completes enrolment, and uses up the step of the code that completed it. */
export const confirmTotp = async (tx: Tx, input: Confirmation): Promise<boolean> => {
  const confirmed = await tx
    .update(userTotp)
    .set({ confirmedAt: input.now, lastUsedStep: input.step })
    .where(
      and(
        eq(userTotp.userId, input.userId),
        isNull(userTotp.confirmedAt),
        eq(userTotp.secretEncrypted, input.secretEncrypted),
      ),
    )
    .returning({ userId: userTotp.userId });
  return confirmed.length === 1;
};

/**
 * Stores the secret of a replacement beside the confirmed one, in place of an earlier pending
 * one. `false` when the user has no confirmed authenticator to replace.
 */
export const savePendingSecret = async (tx: Tx, input: NewSecret): Promise<boolean> => {
  const written = await tx
    .update(userTotp)
    .set({ pendingSecretEncrypted: input.secretEncrypted, pendingCreatedAt: input.now })
    .where(and(eq(userTotp.userId, input.userId), isNotNull(userTotp.confirmedAt)))
    .returning({ userId: userTotp.userId });
  return written.length === 1;
};

/**
 * Makes the pending secret the confirmed one, and uses up the step of the code that confirmed it.
 * The statement names the pending value the code was checked against: `false` when another
 * request confirmed or replaced it meanwhile (document 06 §7).
 */
export const promotePendingSecret = async (tx: Tx, input: Confirmation): Promise<boolean> => {
  const promoted = await tx
    .update(userTotp)
    .set({
      secretEncrypted: input.secretEncrypted,
      pendingSecretEncrypted: null,
      pendingCreatedAt: null,
      confirmedAt: input.now,
      lastUsedStep: input.step,
    })
    .where(
      and(
        eq(userTotp.userId, input.userId),
        isNotNull(userTotp.confirmedAt),
        eq(userTotp.pendingSecretEncrypted, input.secretEncrypted),
      ),
    )
    .returning({ userId: userTotp.userId });
  return promoted.length === 1;
};

/** Uses up a 30-second step. `false` when that step, or a later one, was used already. */
export const claimStep = async (tx: Tx, userId: string, step: bigint): Promise<boolean> => {
  const claimed = await tx
    .update(userTotp)
    .set({ lastUsedStep: step })
    .where(
      and(
        eq(userTotp.userId, userId),
        isNotNull(userTotp.confirmedAt),
        sql`coalesce(${userTotp.lastUsedStep}, 0) < ${step}`,
      ),
    )
    .returning({ userId: userTotp.userId });
  return claimed.length === 1;
};

/** Replaces the user's backup codes by a new set of hashes. */
export const replaceBackupCodes = async (
  tx: Tx,
  input: { readonly userId: string; readonly hashes: readonly Buffer[]; readonly now: Date },
): Promise<void> => {
  await tx.delete(userBackupCodes).where(eq(userBackupCodes.userId, input.userId));
  await tx
    .insert(userBackupCodes)
    .values(
      input.hashes.map((codeHash) => ({ userId: input.userId, codeHash, createdAt: input.now })),
    );
};

/** Uses up a backup code. `false` when the user has no such code, or it was used already. */
export const claimBackupCode = async (
  tx: Tx,
  input: { readonly userId: string; readonly codeHash: Buffer; readonly now: Date },
): Promise<boolean> => {
  const claimed = await tx
    .update(userBackupCodes)
    .set({ usedAt: input.now })
    .where(
      and(
        eq(userBackupCodes.userId, input.userId),
        eq(userBackupCodes.codeHash, input.codeHash),
        isNull(userBackupCodes.usedAt),
      ),
    )
    .returning({ userId: userBackupCodes.userId });
  return claimed.length === 1;
};

/** A sign-in waiting for its code, with the account it belongs to as it is now. */
export type Challenge = {
  readonly id: string;
  readonly expiresAt: Date;
  readonly consumedAt: Date | null;
  /** True when the first step came from this address. */
  readonly isFromSameAddress: boolean;
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly login: string;
    readonly role: Role;
    readonly isActive: boolean;
    readonly mustChangePassword: boolean;
  };
  /** The user's confirmed authenticator secret, still encrypted; `null` when there is none. */
  readonly secretEncrypted: Buffer | null;
};

export const findChallenge = async (
  tx: Tx,
  tokenHash: Buffer,
  ip: string,
): Promise<Challenge | undefined> => {
  const [row] = await tx
    .select({
      id: loginChallenges.id,
      expiresAt: loginChallenges.expiresAt,
      consumedAt: loginChallenges.consumedAt,
      isFromSameAddress: sql<boolean>`${loginChallenges.ip} = ${ip}::inet`,
      userId: users.id,
      name: users.name,
      login: users.login,
      role: users.role,
      isActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
      secretEncrypted: userTotp.secretEncrypted,
      confirmedAt: userTotp.confirmedAt,
    })
    .from(loginChallenges)
    .innerJoin(users, eq(users.id, loginChallenges.userId))
    .leftJoin(userTotp, eq(userTotp.userId, users.id))
    .where(eq(loginChallenges.tokenHash, tokenHash));
  if (row === undefined) {
    return undefined;
  }
  return {
    id: row.id,
    expiresAt: row.expiresAt,
    consumedAt: row.consumedAt,
    isFromSameAddress: row.isFromSameAddress,
    user: {
      id: row.userId,
      name: row.name,
      login: row.login,
      role: row.role as Role,
      isActive: row.isActive,
      mustChangePassword: row.mustChangePassword,
    },
    secretEncrypted: row.confirmedAt === null ? null : row.secretEncrypted,
  };
};

/** Uses the challenge up. `false` when it was used already. */
export const consumeChallenge = async (tx: Tx, id: string, now: Date): Promise<boolean> => {
  const consumed = await tx
    .update(loginChallenges)
    .set({ consumedAt: now })
    .where(and(eq(loginChallenges.id, id), isNull(loginChallenges.consumedAt)))
    .returning({ id: loginChallenges.id });
  return consumed.length === 1;
};

/** Removes a user's authenticator and backup codes: they must set one up again (FR-AUTH-016). */
export const deleteSecondFactor = async (tx: Tx, userId: string): Promise<void> => {
  await tx.delete(userBackupCodes).where(eq(userBackupCodes.userId, userId));
  await tx.delete(userTotp).where(eq(userTotp.userId, userId));
};

/** Removes a user's sign-ins that are waiting for their code, so none can be finished. */
export const deleteChallenges = async (tx: Tx, userId: string): Promise<void> => {
  await tx.delete(loginChallenges).where(eq(loginChallenges.userId, userId));
};
