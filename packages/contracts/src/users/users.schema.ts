import { z } from "zod";

import { ROLES } from "../auth/auth.schema.js";
import { listQuerySchema } from "../lists/list-query.schema.js";
import { listResponseSchema, noSummarySchema } from "../lists/list-response.schema.js";
import { loginSchema } from "../primitives/formats.schema.js";
import { idSchema } from "../primitives/id.schema.js";
import { trimmedText } from "../primitives/text.schema.js";

// User management (document 07, API-AUTH-05 to 09 and 17; SRS FR-AUTH-005, 006, 023).

/** A user's display name: 1 to 80 characters (SRS §3, user fields). */
const userNameSchema = trimmedText(1, 80);

/**
 * The acting user's own password, which every user-management request carries (SRS FR-AUTH-023).
 * The schema asks only that it is there; whether it is right is the re-entry check's business.
 */
const currentPasswordSchema = z.string().min(1);

/**
 * A temporary password typed by the Owner. It is judged by the password rule (SRS FR-AUTH-020),
 * which answers with its own codes; the schema only asks for a value.
 */
const temporaryPasswordSchema = z.string().min(1);

/** A user as the Users screen shows them. Nothing here can be used to sign in. */
export const managedUserSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  login: z.string(),
  role: z.enum(ROLES),
  isActive: z.boolean(),
  /** Staff only: may record purchases. Always false for an Owner, who may do everything. */
  allowPurchaseEntry: z.boolean(),
  /** True while the password is one somebody else set. */
  mustChangePassword: z.boolean(),
  /** True while sign-in throttling holds a staff account. */
  isPaused: z.boolean(),
  /** True when an authenticator has been set up and confirmed. */
  hasSecondFactor: z.boolean(),
  lastLoginAt: z.iso.datetime().nullable(),
  /** The version an edit must name in `If-Match` (document 07 §1.3). */
  version: z.int().min(1),
});

export type ManagedUser = z.infer<typeof managedUserSchema>;

/** The query of `GET /users` (API-AUTH-05). `q` searches the name and the login name. */
export const userListQuerySchema = listQuerySchema({ sortKeys: ["name", "login"], filters: {} });

export type UserListQuery = z.infer<typeof userListQuerySchema>;

export const userListResponseSchema = listResponseSchema(managedUserSchema, noSummarySchema);

export type UserListResponse = z.infer<typeof userListResponseSchema>;

/** The body of `POST /users` (API-AUTH-06). */
export const userCreateRequestSchema = z.strictObject({
  name: userNameSchema,
  login: loginSchema,
  role: z.enum(ROLES),
  temporaryPassword: temporaryPasswordSchema,
  allowPurchaseEntry: z.boolean().default(false),
  isActive: z.boolean().default(true),
  currentPassword: currentPasswordSchema,
});

export type UserCreateRequest = z.infer<typeof userCreateRequestSchema>;

/**
 * The body of `PATCH /users/{id}` (API-AUTH-07): only the fields to change, and at least one.
 * The login name is not among them: it cannot be changed.
 */
export const userUpdateRequestSchema = z
  .strictObject({
    name: userNameSchema.optional(),
    role: z.enum(ROLES).optional(),
    isActive: z.boolean().optional(),
    allowPurchaseEntry: z.boolean().optional(),
    currentPassword: currentPasswordSchema,
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.role !== undefined ||
      body.isActive !== undefined ||
      body.allowPurchaseEntry !== undefined,
    { message: "Nothing to change." },
  );

export type UserUpdateRequest = z.infer<typeof userUpdateRequestSchema>;

/** The body of `POST /users/{id}/reset-password` (API-AUTH-08). */
export const resetPasswordRequestSchema = z.strictObject({
  temporaryPassword: temporaryPasswordSchema,
  currentPassword: currentPasswordSchema,
});

export type ResetPasswordRequest = z.infer<typeof resetPasswordRequestSchema>;

/** The body of a request that carries nothing but the acting user's password (API-AUTH-09, 17). */
export const passwordConfirmRequestSchema = z.strictObject({
  currentPassword: currentPasswordSchema,
});

export type PasswordConfirmRequest = z.infer<typeof passwordConfirmRequestSchema>;
