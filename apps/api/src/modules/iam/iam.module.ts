import { setTimeout as sleep } from "node:timers/promises";

import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";

import { AuditModule } from "../audit/audit.module.js";

import { AuthController } from "./controllers/auth.controller.js";
import { TotpController } from "./controllers/totp.controller.js";
import { SessionGuard } from "./guards/session.guard.js";
import { PASSWORD_HASHER, SIGN_IN_DELAY } from "./iam.tokens.js";
import { createPasswordHasher } from "./services/password-hasher.js";
import { SecondFactorService } from "./services/second-factor.service.js";
import { SessionIssuer } from "./services/session-issuer.service.js";
import { SessionService } from "./services/session.service.js";
import { SignInVerifyService } from "./services/sign-in-verify.service.js";
import { SignInService } from "./services/sign-in.service.js";

/**
 * Access: sign-in, sessions and the guard every request passes (docs/08-lld.md §6). Importing this
 * module closes every route of the application to anyone without a session, unless the route is
 * marked `@Public()`.
 */
@Module({
  imports: [AuditModule],
  controllers: [AuthController, TotpController],
  providers: [
    { provide: PASSWORD_HASHER, useFactory: () => createPasswordHasher() },
    { provide: SIGN_IN_DELAY, useValue: (ms: number): Promise<void> => sleep(ms) },
    SessionService,
    SessionIssuer,
    SignInService,
    SignInVerifyService,
    SecondFactorService,
    { provide: APP_GUARD, useClass: SessionGuard },
  ],
  exports: [SessionService, PASSWORD_HASHER],
})
export class IamModule {}
