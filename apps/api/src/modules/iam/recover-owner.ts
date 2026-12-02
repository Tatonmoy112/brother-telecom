import { loginSchema } from "@bt/contracts";

import type { Clock } from "../../platform/clock/clock.js";
import { addMs } from "../../platform/clock/shop-time.js";
import type { Database } from "../../platform/db/database.js";
import type { IdGenerator } from "../../platform/db/id-generator.js";
import type { AuditService } from "../audit/services/audit.service.js";

import { TEMPORARY_PASSWORD_MS } from "./iam.constants.js";
import { deleteChallenges, deleteSecondFactor } from "./repositories/second-factor.repository.js";
import { deleteAllSessions } from "./repositories/session.repository.js";
import { findAccountByLogin } from "./repositories/sign-in.repository.js";
import { findUser, setTemporaryPassword } from "./repositories/user.repository.js";
import { newReadableText } from "./services/backup-codes.js";
import type { PasswordHasher } from "./services/password-hasher.js";

// The Owner recovery tool (docs/09-security.md §2.1, SEC-11; docs/08-lld.md §6.2c; SRS
// FR-AUTH-013). For the day no Owner can sign in: an operator runs it on the server, after
// confirming by a call back and the recovery phrase that the request comes from the Owner. That
// check is a human procedure; the tool cannot make it. It has no route in the web application.

type Refusal = "not_an_active_owner" | "operator_required";

const MESSAGES: Readonly<Record<Refusal, string>> = {
  not_an_active_owner: "No active Owner has that login name. Nothing was changed.",
  operator_required: "Give the name of the operator who runs this: 1 to 80 characters.",
};

/** The tool changed nothing, for a reason the operator can act on. */
export class RecoveryRefused extends Error {
  override readonly name = "RecoveryRefused";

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

type Input = {
  /** The login name of the Owner to recover. */
  readonly login: string;
  /** Who runs the tool. Written into the audit entry as its reason. */
  readonly operator: string;
};

type Recovered = {
  readonly userId: string;
  /** Shown once to the operator, who reads it to the Owner. Stored only as a hash. */
  readonly temporaryPassword: string;
};

const OPERATOR_MAX_LENGTH = 80;
/** Twenty characters of the backup-code alphabet: about 99 bits, and nothing to misread. */
const PASSWORD_LENGTH = 20;

const isActiveOwner = (account: { role: string; isActive: boolean } | undefined): boolean =>
  account?.role === "owner" && account.isActive;

/**
 * Gives one Owner a temporary password, clears their authenticator and backup codes and signs
 * them out everywhere. Throws `RecoveryRefused` when the account is not an active Owner.
 */
export const recoverOwner = async (parts: Parts, input: Input): Promise<Recovered> => {
  const operator = input.operator.trim();
  if (operator.length === 0 || operator.length > OPERATOR_MAX_LENGTH) {
    throw new RecoveryRefused("operator_required");
  }
  const login = loginSchema.safeParse(input.login);
  const account = login.success
    ? await parts.database.transaction((tx) => findAccountByLogin(tx, login.data))
    : undefined;
  if (account === undefined || !isActiveOwner(account)) {
    throw new RecoveryRefused("not_an_active_owner");
  }

  const temporaryPassword = newReadableText(PASSWORD_LENGTH);
  // Hashed before the transaction begins: nothing slow runs inside one.
  const passwordHash = await parts.hasher.hash(temporaryPassword);
  const now = parts.clock.now();

  await parts.database.transaction(async (tx) => {
    // Read again inside the transaction: the account may have been changed while hashing.
    if (!isActiveOwner(await findUser(tx, account.id))) {
      throw new RecoveryRefused("not_an_active_owner");
    }
    await setTemporaryPassword(tx, {
      userId: account.id,
      passwordHash,
      expiresAt: addMs(now, TEMPORARY_PASSWORD_MS),
      actorId: null,
      now,
    });
    await deleteSecondFactor(tx, account.id);
    await deleteChallenges(tx, account.id);
    await deleteAllSessions(tx, account.id);
    await parts.audit.record(
      tx,
      {
        action: "auth.owner_recovered",
        entityType: "user",
        entityId: account.id,
        reference: account.login,
        reason: operator,
      },
      { requestId: `recover-${parts.newId()}` },
    );
  });
  return { userId: account.id, temporaryPassword };
};
