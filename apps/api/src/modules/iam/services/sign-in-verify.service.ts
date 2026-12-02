import type { LoginVerifyRequest } from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { subtractMs } from "../../../platform/clock/shop-time.js";
import type { Config } from "../../../platform/config/config.js";
import { CONFIG } from "../../../platform/config/config.module.js";
import { currentRequest } from "../../../platform/context/request-context.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { THROTTLE } from "../iam.constants.js";
import { SIGN_IN_DELAY } from "../iam.tokens.js";
import {
  claimBackupCode,
  claimStep,
  consumeChallenge,
  findChallenge,
} from "../repositories/second-factor.repository.js";
import type { Challenge } from "../repositories/second-factor.repository.js";
import {
  countFailures,
  insertAttempt,
  insertSecurityEvent,
} from "../repositories/sign-in.repository.js";

import { hashBackupCode, normaliseBackupCode } from "./backup-codes.js";
import { openSecret, requireKey } from "./secret-box.js";
import { SessionIssuer } from "./session-issuer.service.js";
import type { IssuedSession } from "./session-issuer.service.js";
import { isTokenShaped } from "./session-token.js";
import { matchingStep } from "./totp.js";

// The second step of an Owner's sign-in (docs/08-lld.md §6.1 step 9, docs/09-security.md §2.3).
// The password was right; a session is created only when the code is right too. Every refusal is
// the `AUTH_INVALID` of the first step, and why goes to the security events (SRS FR-AUTH-002).

/** Why the second step was refused. Stored in the security event; never sent to the client. */
type Reason = "challenge_invalid" | "wrong_code" | "too_many_failures" | "secret_unreadable";

/** What the Owner gave, checked as far as it can be without writing anything. */
type Proof =
  | { readonly kind: "authenticator"; readonly step: bigint }
  | { readonly kind: "backup_code"; readonly codeHash: Buffer };

/** Whom a failure is recorded against, and from where. */
type Origin = { readonly ip: string; readonly now: Date; readonly userId: string | undefined };

/** Thrown inside the transaction, so that everything it claimed is undone before the refusal. */
class Refusal extends Error {
  constructor(readonly reason: Reason) {
    super(reason);
  }
}

const AUTHENTICATOR_CODE = /^\d{6}$/;

/** A challenge counts only while unused, in time, from the same address, for an Owner still active. */
const isUsable = (
  challenge: Challenge,
  now: Date,
): challenge is Challenge & { secretEncrypted: Buffer } =>
  challenge.consumedAt === null &&
  challenge.expiresAt.getTime() > now.getTime() &&
  challenge.isFromSameAddress &&
  challenge.user.isActive &&
  challenge.user.role === "owner" &&
  challenge.secretEncrypted !== null;

@Injectable()
export class SignInVerifyService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing the second step needs
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(SIGN_IN_DELAY) private readonly delay: (ms: number) => Promise<void>,
    @Inject(SessionIssuer) private readonly issuer: SessionIssuer,
  ) {}

  async verify(
    request: LoginVerifyRequest,
    client: { readonly userAgent: string | undefined },
  ): Promise<IssuedSession> {
    const { ip } = currentRequest();
    const now = this.clock.now();
    const challenge = await this.findChallenge(request.pendingToken, ip, now);
    const origin = { ip, now, userId: challenge?.user.id };
    if (challenge === undefined || !isUsable(challenge, now)) {
      return this.fail(origin, "challenge_invalid");
    }
    await this.throttle(origin, challenge.user.id);

    const proof = this.readProof(challenge, request.code, now);
    if (typeof proof === "string") {
      return this.fail(origin, proof);
    }
    try {
      // The code, the challenge and the session stand or fall together.
      return await this.database.transaction(async (tx) => {
        await this.claim(tx, proof, origin);
        if (!(await consumeChallenge(tx, challenge.id, now))) {
          throw new Refusal("challenge_invalid");
        }
        return this.issuer.issue(tx, challenge.user, {
          ip,
          now,
          userAgent: client.userAgent,
          signedInWith: proof.kind,
        });
      });
    } catch (error) {
      if (error instanceof Refusal) {
        return this.fail(origin, error.reason);
      }
      throw error;
    }
  }

  /** The address limit first, as at the first step; then the challenge the token belongs to. */
  private async findChallenge(
    pendingToken: string,
    ip: string,
    now: Date,
  ): Promise<Challenge | undefined> {
    const since = subtractMs(now, THROTTLE.windowMs);
    const address = await this.database.transaction((tx) =>
      countFailures(tx, { ip, userId: undefined, since }),
    );
    if (address.fromAddress >= THROTTLE.perAddress) {
      throw new AppError("RATE_LIMITED");
    }
    if (!isTokenShaped(pendingToken)) {
      return undefined;
    }
    const tokenHash = this.issuer.hash(pendingToken);
    return this.database.transaction((tx) => findChallenge(tx, tokenHash, ip));
  }

  /** The limits of the first step apply to the second: codes cannot be guessed without end. */
  private async throttle(origin: Origin, userId: string): Promise<void> {
    const { ip, now } = origin;
    const since = subtractMs(now, THROTTLE.windowMs);
    const counts = await this.database.transaction((tx) =>
      countFailures(tx, { ip, userId, since }),
    );
    if (counts.forAccountFromAddress >= THROTTLE.perAccountAndAddress) {
      await this.fail(origin, "too_many_failures");
    }
    if (counts.forAccount >= THROTTLE.perAccount) {
      // An Owner is never refused: each attempt is slowed instead, so nobody can shut them out.
      await this.database.transaction(
        (tx) =>
          insertSecurityEvent(tx, {
            id: this.newId(),
            kind: "owner_delayed",
            userId,
            ip,
            at: now,
          }),
        { relaxedDurability: true },
      );
      await this.delay(THROTTLE.ownerDelayMs);
    }
  }

  /** Six digits are an authenticator code; anything else can only be a backup code. */
  private readProof(
    challenge: Challenge & { secretEncrypted: Buffer },
    typed: string,
    now: Date,
  ): Proof | Reason {
    const key = requireKey(this.config.totpEncryptionKey);
    const code = typed.trim();
    if (!AUTHENTICATOR_CODE.test(code)) {
      const backupCode = normaliseBackupCode(code);
      return backupCode === undefined
        ? "wrong_code"
        : { kind: "backup_code", codeHash: hashBackupCode(key, backupCode) };
    }
    let secret: Buffer;
    try {
      secret = openSecret(key, challenge.user.id, challenge.secretEncrypted);
    } catch {
      // Stored under another key, or changed in the database: no code can be right.
      return "secret_unreadable";
    }
    const step = matchingStep(secret, code, now);
    return step === undefined ? "wrong_code" : { kind: "authenticator", step };
  }

  /** Uses the code up. A code is accepted once (SRS FR-AUTH-016). */
  private async claim(tx: Tx, proof: Proof, { userId, now }: Origin): Promise<void> {
    if (userId === undefined) {
      throw new Refusal("challenge_invalid");
    }
    if (proof.kind === "backup_code") {
      if (!(await claimBackupCode(tx, { userId, codeHash: proof.codeHash, now }))) {
        throw new Refusal("wrong_code");
      }
      return;
    }
    if (!(await claimStep(tx, userId, proof.step))) {
      // The password and the code were both right; the Owner only has to wait for the next code.
      // So this is not a failed attempt, and it has an answer of its own.
      throw new AppError("CODE_ALREADY_USED");
    }
  }

  /** Records the failed attempt and why, and refuses with the one answer every refusal gets. */
  private async fail({ ip, now, userId }: Origin, reason: Reason): Promise<never> {
    await this.database.transaction(
      async (tx) => {
        await insertAttempt(tx, { id: this.newId(), userId, ip, at: now, succeeded: false });
        await insertSecurityEvent(tx, {
          id: this.newId(),
          kind: reason === "too_many_failures" ? "login_refused" : "login_failed",
          userId,
          ip,
          at: now,
          detail: { reason },
        });
      },
      // These rows cost nothing to lose, and a slow standby must not slow every sign-in.
      { relaxedDurability: true },
    );
    throw new AppError("AUTH_INVALID");
  }
}
