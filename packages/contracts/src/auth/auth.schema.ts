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
