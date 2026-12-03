import { setTimeout as sleep } from "node:timers/promises";

import { Module } from "@nestjs/common";
import { APP_GUARD, DiscoveryModule } from "@nestjs/core";
import { ThrottlerModule } from "@nestjs/throttler";

import { AuditModule } from "../audit/audit.module.js";

import { AuthController } from "./controllers/auth.controller.js";
import { NoticesController } from "./controllers/notices.controller.js";
import { PolicyReportsController } from "./controllers/policy-reports.controller.js";
import { SessionsController } from "./controllers/sessions.controller.js";
import { TotpController } from "./controllers/totp.controller.js";
import { UsersController } from "./controllers/users.controller.js";
import { PermissionGuard } from "./guards/permission.guard.js";
import { SessionGuard } from "./guards/session.guard.js";
import { StepUpGuard } from "./guards/step-up.guard.js";
import { POLICY_REPORTS } from "./iam.constants.js";
import { PASSWORD_HASHER, SIGN_IN_DELAY } from "./iam.tokens.js";
import { RouteDeclarationsCheck } from "./route-declarations.check.js";
import { NoticesService } from "./services/notices.service.js";
import { OwnSessionsService } from "./services/own-sessions.service.js";
import { createPasswordHasher } from "./services/password-hasher.js";
import { PasswordReentry } from "./services/password-reentry.service.js";
import { PasswordService } from "./services/password.service.js";
import { PolicyReportsService } from "./services/policy-reports.service.js";
import { SecondFactorService } from "./services/second-factor.service.js";
import { SessionIssuer } from "./services/session-issuer.service.js";
import { SessionService } from "./services/session.service.js";
import { SignInVerifyService } from "./services/sign-in-verify.service.js";
import { SignInService } from "./services/sign-in.service.js";
import { UserCredentialsService } from "./services/user-credentials.service.js";
import { UsersService } from "./services/users.service.js";

/**
 * Access: sign-in, sessions and the guard every request passes (docs/08-lld.md §6). Importing this
 * module closes every route of the application to anyone without a session, unless the route is
 * marked `@Public()`.
 */
@Module({
  imports: [
    AuditModule,
    DiscoveryModule,
    // The one limit counted for each address: policy-violation reports, which need no session
    // (docs/09-security.md §4). It is counted in this process and applies only where a route
    // names the throttler guard; sign-in has its own throttling, kept in the database.
    ThrottlerModule.forRoot({
      throttlers: [{ limit: POLICY_REPORTS.perMinute, ttl: POLICY_REPORTS.windowMs }],
      setHeaders: false,
    }),
  ],
  controllers: [
    AuthController,
    TotpController,
    SessionsController,
    UsersController,
    NoticesController,
    PolicyReportsController,
  ],
  providers: [
    { provide: PASSWORD_HASHER, useFactory: () => createPasswordHasher() },
    { provide: SIGN_IN_DELAY, useValue: (ms: number): Promise<void> => sleep(ms) },
    SessionService,
    SessionIssuer,
    SignInService,
    SignInVerifyService,
    SecondFactorService,
    PasswordReentry,
    PasswordService,
    OwnSessionsService,
    UsersService,
    UserCredentialsService,
    NoticesService,
    PolicyReportsService,
    RouteDeclarationsCheck,
    // The three guards run in this order for every request: who is it, may they, and was the
    // password entered recently enough (docs/09-security.md §3.5).
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: PermissionGuard },
    { provide: APP_GUARD, useClass: StepUpGuard },
  ],
  exports: [SessionService, PasswordReentry, PASSWORD_HASHER],
})
export class IamModule {}
