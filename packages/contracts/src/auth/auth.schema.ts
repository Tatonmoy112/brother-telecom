import { z } from "zod";

import { idSchema } from "../primitives/id.schema.js";

/** Every permission there is (docs/09-security.md §3.1). An Owner holds them all. */
export const PERMISSIONS = [
  "sales.create",
  "purchase.create",
  "catalog.manage",
  "inventory.adjust",
  "sales.refund",
  "cost.view",
  "reports.view",
  "settings.manage",
  "users.manage",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLES = ["owner", "staff"] as const;
export type Role = (typeof ROLES)[number];

/**
 * The body of `POST /auth/login` (API-AUTH-01).
 *
 * The schema checks only that both values are there. Whether the login name exists and the
 * password is right is decided by sign-in, which answers every refusal the same way
 * (SRS FR-AUTH-002); a schema that judged their shape would answer differently for some of them.
 */
export const loginRequestSchema = z.strictObject({
  login: z.string().trim().min(1).max(200),
  password: z.string().min(1),
});

export type LoginRequest = z.infer<typeof loginRequestSchema>;

/** The signed-in user as the web application sees them (API-AUTH-03). */
export const sessionUserSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  login: z.string(),
  role: z.enum(ROLES),
  permissions: z.array(z.enum(PERMISSIONS)),
  /** True when the password was set by someone else and must be changed before anything else. */
  mustChangePassword: z.boolean(),
});

export type SessionUser = z.infer<typeof sessionUserSchema>;

/**
 * The answer of `POST /auth/login`: the signed-in user, or, for an Owner with an authenticator,
 * a request for the second step with a token that is valid for five minutes.
 */
export const loginResponseSchema = z.union([
  z.strictObject({ user: sessionUserSchema }),
  z.strictObject({ codeRequired: z.literal(true), pendingToken: z.string().min(1) }),
]);

export type LoginResponse = z.infer<typeof loginResponseSchema>;

/**
 * The body of `POST /auth/login/verify` (API-AUTH-10): the pending token of the first step, and
 * the code from the authenticator app or a backup code. Like the first step, the schema checks
 * only that both are there; a wrong one gets the answer every refused sign-in gets.
 */
export const loginVerifyRequestSchema = z.strictObject({
  pendingToken: z.string().min(1).max(200),
  code: z.string().min(1).max(64),
});

export type LoginVerifyRequest = z.infer<typeof loginVerifyRequestSchema>;

/**
 * The body of `POST /auth/totp/enrol` (API-AUTH-14). Empty for a first enrolment. To replace a
 * confirmed authenticator both fields are required (SRS FR-AUTH-024).
 */
export const totpEnrolRequestSchema = z.strictObject({
  currentPassword: z.string().min(1).max(128).optional(),
  code: z.string().min(1).max(64).optional(),
});

export type TotpEnrolRequest = z.infer<typeof totpEnrolRequestSchema>;

/** What the Owner's authenticator app needs, shown once: the secret, and the same as a QR address. */
export const totpEnrolResponseSchema = z.strictObject({
  secret: z.string().min(1),
  otpauthUri: z.string().min(1),
});

export type TotpEnrolResponse = z.infer<typeof totpEnrolResponseSchema>;

/** The body of `POST /auth/totp/confirm` (API-AUTH-15): the six digits the app shows. */
export const totpConfirmRequestSchema = z.strictObject({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/),
});

export type TotpConfirmRequest = z.infer<typeof totpConfirmRequestSchema>;

/** The ten backup codes, shown once (SRS FR-AUTH-015). */
export const totpConfirmResponseSchema = z.strictObject({
  backupCodes: z.array(z.string().min(1)).length(10),
});

export type TotpConfirmResponse = z.infer<typeof totpConfirmResponseSchema>;

/**
 * The body of `POST /auth/step-up` (API-AUTH-11): the password, entered again. The schema checks
 * only that it is there; whether it is right is the check's own business.
 */
export const stepUpRequestSchema = z.strictObject({ password: z.string().min(1) });

export type StepUpRequest = z.infer<typeof stepUpRequestSchema>;

/**
 * The body of `POST /auth/password` (API-AUTH-04). The new password is judged by the password
 * rule (SRS FR-AUTH-020), which answers with its own codes; the schema only asks for both values.
 */
export const changePasswordRequestSchema = z.strictObject({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(1),
});

export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

/** The answer of a password change: the user, who no longer has to change it. */
export const changePasswordResponseSchema = z.strictObject({ user: sessionUserSchema });

export type ChangePasswordResponse = z.infer<typeof changePasswordResponseSchema>;

/** One of the user's own sessions, as they may see it (SRS FR-AUTH-018). Never a token. */
export const ownSessionSchema = z.strictObject({
  id: idSchema,
  createdAt: z.iso.datetime(),
  lastSeenAt: z.iso.datetime(),
  ip: z.string().nullable(),
  userAgent: z.string().nullable(),
  /** True for the session the request came in on. */
  isCurrent: z.boolean(),
});

export type OwnSession = z.infer<typeof ownSessionSchema>;

/** The answer of `GET /auth/sessions` (API-AUTH-12): a handful of rows, so not paged. */
export const ownSessionsResponseSchema = z.strictObject({ items: z.array(ownSessionSchema) });

export type OwnSessionsResponse = z.infer<typeof ownSessionsResponseSchema>;

/** The answer of `DELETE /auth/sessions` (API-AUTH-13): how many other sessions were ended. */
export const sessionsEndedResponseSchema = z.strictObject({ ended: z.int().min(0) });

export type SessionsEndedResponse = z.infer<typeof sessionsEndedResponseSchema>;
