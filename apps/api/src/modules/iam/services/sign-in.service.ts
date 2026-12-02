import { PERMISSIONS } from "@bt/contracts";
import type { LoginRequest, SessionUser } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { addMs, subtractMs } from "../../../platform/clock/shop-time.js";
import type { Config } from "../../../platform/config/config.js";
import { CONFIG } from "../../../platform/config/config.module.js";
import { currentRequest, setRequestActor } from "../../../platform/context/request-context.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { AuditService } from "../../audit/services/audit.service.js";
import { CHALLENGE_LIFETIME_MS, THROTTLE } from "../iam.constants.js";
import { PASSWORD_HASHER, SIGN_IN_DELAY } from "../iam.tokens.js";
import {
  countFailures,
  findAccountByLogin,
  findPermissions,
  hasSignedInBefore,
  hasSignedInFrom,
  insertAttempt,
  insertChallenge,
  insertSecurityEvent,
  insertSession,
  pauseStaff,
  recordSignIn,
  updatePasswordHash,
} from "../repositories/sign-in.repository.js";
import type { Account, FailureCounts, SecurityEvent } from "../repositories/sign-in.repository.js";

import type { PasswordHasher } from "./password-hasher.js";
import { hashToken, newSessionToken, sessionExpiresAt } from "./session-token.js";

// Sign-in (docs/08-lld.md §6.1, docs/09-security.md §2.5). The steps run in the order of that
// table. Every refusal ends in the same `AUTH_INVALID`; why it was refused goes to the security
// events, for the Owner, and never to the person signing in (SRS FR-AUTH-002).

/** Why an attempt was refused. Stored in the security event; never sent to the client. */
type Reason =
  | "unknown_login"
  | "wrong_password"
  | "inactive"
  | "temp_password_expired"
  | "paused"
  | "too_many_failures";

export type SignInResult =
  /** A session was created: `token` goes into the cookie, and nowhere else. */
  | {
      readonly kind: "signed_in";
      readonly user: SessionUser;
      readonly token: string;
      readonly expiresAt: Date;
    }
  /** An Owner with an authenticator: the code is asked for in a second request. */
  | { readonly kind: "code_required"; readonly pendingToken: string };

type Client = { readonly userAgent: string | undefined };

/** What is known about one attempt before the password is looked at. */
type Attempt = {
  readonly ip: string;
  readonly now: Date;
  readonly account: Account | undefined;
  readonly counts: FailureCounts;
};

/** What the last step needs once the password has been found right. */
type Admission = {
  readonly ip: string;
  readonly now: Date;
  readonly newPasswordHash: string | undefined;
};

type SessionInput = Admission & { readonly userAgent: string | undefined };

const REFUSED_WITHOUT_CHECK: ReadonlySet<Reason> = new Set(["paused", "too_many_failures"]);

/** Step 4: the reasons to refuse before the password is even looked at. */
const refusalBeforeCheck = (account: Account, { counts, now }: Attempt): Reason | undefined => {
  if (counts.forAccountFromAddress >= THROTTLE.perAccountAndAddress) {
    return "too_many_failures";
  }
  const isPaused =
    account.role === "staff" &&
    account.pausedUntil !== null &&
    account.pausedUntil.getTime() > now.getTime();
  return isPaused ? "paused" : undefined;
};

/** Steps 6 and 7: the reasons to refuse once the password has been checked. */
const reasonAfterCheck = (
  account: Account | undefined,
  isPasswordRight: boolean,
  now: Date,
): Reason | undefined => {
  if (account === undefined) {
    return "unknown_login";
  }
  if (!isPasswordRight) {
    return "wrong_password";
  }
  if (!account.isActive) {
    return "inactive";
  }
  const expiry = account.tempPasswordExpiresAt;
  return expiry !== null && expiry.getTime() <= now.getTime() ? "temp_password_expired" : undefined;
};

const toSessionUser = (account: Account, permissions: SessionUser["permissions"]): SessionUser => ({
  id: account.id,
  name: account.name,
  login: account.login,
  role: account.role,
  permissions,
  mustChangePassword: account.mustChangePassword,
});

@Injectable()
export class SignInService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing sign-in needs
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SIGN_IN_DELAY) private readonly delay: (ms: number) => Promise<void>,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async signIn(request: LoginRequest, client: Client): Promise<SignInResult> {
    const attempt = await this.startAttempt(request.login);
    const { account } = attempt;

    // Step 4: refused without looking at the password, but with the same work done.
    const refusal = account === undefined ? undefined : refusalBeforeCheck(account, attempt);
    if (refusal !== undefined) {
      await this.hasher.verifyDummy(request.password);
      return this.fail(attempt, refusal);
    }

    // Steps 5 to 7.
    const isPasswordRight = await this.checkPassword(attempt, request.password);
    const reason = reasonAfterCheck(account, isPasswordRight, attempt.now);
    if (account === undefined || reason !== undefined) {
      return this.fail(attempt, reason ?? "unknown_login");
    }
    return this.admit(account, attempt, { password: request.password, client });
  }

  /** Steps 2 and 3: the address limit, the account, and how often it has failed lately. */
  private async startAttempt(login: string): Promise<Attempt> {
    const { ip } = currentRequest();
    const now = this.clock.now();
    const since = subtractMs(now, THROTTLE.windowMs);

    const address = await this.read((tx) => countFailures(tx, { ip, userId: undefined, since }));
    if (address.fromAddress >= THROTTLE.perAddress) {
      throw new AppError("RATE_LIMITED");
    }
    const account = await this.read((tx) => findAccountByLogin(tx, login));
    const counts =
      account === undefined
        ? address
        : await this.read((tx) => countFailures(tx, { ip, userId: account.id, since }));
    return { ip, now, account, counts };
  }

  /** Step 5: the verification, real or dummy, after the delay an Owner under attack gets. */
  private async checkPassword(attempt: Attempt, password: string): Promise<boolean> {
    const { account, counts, ip, now } = attempt;
    if (account === undefined) {
      return this.hasher.verifyDummy(password);
    }
    if (account.role === "owner" && counts.forAccount >= THROTTLE.perAccount) {
      // An Owner is never refused: each attempt is slowed instead, so nobody can shut them out.
      await this.recordEvent({ kind: "owner_delayed", userId: account.id, ip, at: now });
      await this.delay(THROTTLE.ownerDelayMs);
    }
    return this.hasher.verify(account.passwordHash, password);
  }

  /** Step 8: a session, or for an Owner with an authenticator the request for the code. */
  private async admit(
    account: Account,
    attempt: Attempt,
    given: { readonly password: string; readonly client: Client },
  ): Promise<SignInResult> {
    // Hashed again here, before any transaction, when the stored hash is of an older strength.
    const newPasswordHash = this.hasher.needsRehash(account.passwordHash)
      ? await this.hasher.hash(given.password)
      : undefined;
    const admission = { ip: attempt.ip, now: attempt.now, newPasswordHash };
    return account.role === "owner" && account.hasSecondFactor
      ? this.askForCode(account, admission)
      : this.createSession(account, { ...admission, userAgent: given.client.userAgent });
  }

  private read<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.database.transaction(work);
  }

  private async recordEvent(event: Omit<SecurityEvent, "id">): Promise<void> {
    await this.database.transaction(
      (tx) => insertSecurityEvent(tx, { ...event, id: this.newId() }),
      { relaxedDurability: true },
    );
  }

  /** Step 6: records the failed attempt and why, pauses a staff account at the limit, and refuses. */
  private async fail(attempt: Attempt, reason: Reason): Promise<never> {
    const { account, counts, ip, now } = attempt;
    await this.database.transaction(
      async (tx) => {
        await insertAttempt(tx, {
          id: this.newId(),
          userId: account?.id,
          ip,
          at: now,
          succeeded: false,
        });
        await insertSecurityEvent(tx, {
          id: this.newId(),
          kind: REFUSED_WITHOUT_CHECK.has(reason) ? "login_refused" : "login_failed",
          // The user is named only when the login matched one. What was typed is never stored:
          // people sometimes type their password into the login box.
          userId: account?.id,
          ip,
          at: now,
          detail: { reason },
        });
        if (account?.role === "staff" && counts.forAccount + 1 >= THROTTLE.perAccount) {
          await this.pause(tx, account, attempt);
        }
      },
      // These rows cost nothing to lose, and a slow standby must not slow every sign-in.
      { relaxedDurability: true },
    );
    throw new AppError("AUTH_INVALID");
  }

  /** Pauses a staff account that has reached the limit, and says so once. */
  private async pause(tx: Tx, account: Account, { ip, now }: Attempt): Promise<void> {
    if (await pauseStaff(tx, account.id, addMs(now, THROTTLE.pauseMs), now)) {
      await insertSecurityEvent(tx, {
        id: this.newId(),
        kind: "account_paused",
        userId: account.id,
        ip,
        at: now,
      });
    }
  }

  /** Step 8, Owner with an authenticator: a pending token, stored only as a keyed hash. */
  private async askForCode(account: Account, admission: Admission): Promise<SignInResult> {
    const pendingToken = newSessionToken();
    const { now, newPasswordHash } = admission;
    await this.database.transaction(async (tx) => {
      if (newPasswordHash !== undefined) {
        await updatePasswordHash(tx, account.id, newPasswordHash);
      }
      await insertChallenge(tx, {
        id: this.newId(),
        tokenHash: this.hash(pendingToken),
        userId: account.id,
        ip: admission.ip,
        createdAt: now,
        expiresAt: addMs(now, CHALLENGE_LIFETIME_MS),
      });
    });
    return { kind: "code_required", pendingToken };
  }

  /** Step 10: the session, the successful attempt and the audit entry, together. */
  private async createSession(account: Account, input: SessionInput): Promise<SignInResult> {
    const token = newSessionToken();
    const expiresAt = sessionExpiresAt(account.role, input.now);
    // From here on the request is this user's: the audit entry and the log line carry them.
    setRequestActor(account.id);

    const permissions = await this.database.transaction(async (tx) => {
      await this.writeSession(tx, account, { ...input, tokenHash: this.hash(token), expiresAt });
      return account.role === "owner" ? [...PERMISSIONS].sort() : findPermissions(tx, account.id);
    });
    return { kind: "signed_in", token, expiresAt, user: toSessionUser(account, permissions) };
  }

  private async writeSession(
    tx: Tx,
    account: Account,
    input: SessionInput & { readonly tokenHash: Buffer; readonly expiresAt: Date },
  ): Promise<void> {
    const { ip, now } = input;
    // An Owner signing in from an address they never used before is worth telling the Owners.
    const isNewAddress =
      account.role === "owner" &&
      (await hasSignedInBefore(tx, account.id)) &&
      !(await hasSignedInFrom(tx, account.id, ip));
    await insertSession(tx, {
      id: this.newId(),
      tokenHash: input.tokenHash,
      userId: account.id,
      createdAt: now,
      expiresAt: input.expiresAt,
      ip,
      userAgent: input.userAgent,
    });
    await insertAttempt(tx, { id: this.newId(), userId: account.id, ip, at: now, succeeded: true });
    await recordSignIn(tx, { userId: account.id, at: now, newPasswordHash: input.newPasswordHash });
    if (isNewAddress) {
      await insertSecurityEvent(tx, {
        id: this.newId(),
        kind: "new_address",
        userId: account.id,
        ip,
        at: now,
      });
    }
    await this.audit.record(tx, {
      action: "auth.login",
      entityType: "user",
      entityId: account.id,
      reference: account.login,
    });
  }

  private hash(token: string): Buffer {
    const pepper = this.config.sessionTokenPepper;
    if (pepper === undefined) {
      throw new Error("SESSION_TOKEN_PEPPER is not configured: sign-in runs only in api mode.");
    }
    return hashToken(pepper, token);
  }
}
