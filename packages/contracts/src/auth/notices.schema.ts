import { z } from "zod";

import { idSchema } from "../primitives/id.schema.js";

import { ROLES } from "./auth.schema.js";

// Security notices to the Owner (document 07, API-AUTH-18 and 19; docs/09-security.md §2.7). The
// system has no email or SMS: what an Owner must know about is shown inside the application.

/** What a line of the notice can be about. */
export const NOTICE_KINDS = [
  "owner_created",
  "role_changed",
  "permission_changed",
  "password_reset",
  "authenticator_reset",
  "owner_recovered",
  "new_address",
  "account_paused",
  "owner_delayed",
  "approval_failed",
  "clock_drift",
  "job_failed",
] as const;

export type NoticeKind = (typeof NOTICE_KINDS)[number];

/** A user as a notice names them. Nothing more than the screen needs to say who. */
const noticePersonSchema = z.strictObject({
  id: idSchema,
  name: z.string(),
  login: z.string(),
});

/**
 * One line of the notice. It says what happened, to which account and by whom; it never carries a
 * network address, a password, a code or anything of a request.
 */
export const securityNoticeLineSchema = z.strictObject({
  kind: z.enum(NOTICE_KINDS),
  /** When it happened. For a line that stands for several events, the latest of them. */
  occurredAt: z.iso.datetime(),
  /** How many events the line stands for: events of one kind, account and shop day are one line. */
  count: z.int().min(1),
  /** The account concerned; null when the line is about no account (a failed job, the clock). */
  account: noticePersonSchema.nullable(),
  /** Who did it; null for the recovery tool and for what no signed-in person did. */
  actor: noticePersonSchema.nullable(),
  /** The role the account has now, for a new Owner and a role change. */
  role: z.enum(ROLES).nullable(),
  /** The operator who ran the recovery tool. */
  operator: z.string().nullable(),
  /** The scheduled job that failed. */
  job: z.string().nullable(),
});

export type SecurityNoticeLine = z.infer<typeof securityNoticeLineSchema>;

/**
 * The answer of `GET /auth/notices`: the lines, newest first, and the time of the newest one.
 * `through` is what the screen sends back to acknowledge what was shown; null when there is
 * nothing to acknowledge.
 */
export const securityNoticeResponseSchema = z.strictObject({
  items: z.array(securityNoticeLineSchema),
  through: z.iso.datetime().nullable(),
});

export type SecurityNoticeResponse = z.infer<typeof securityNoticeResponseSchema>;

/** The body of `POST /auth/notices/acknowledge`: the `through` of the notice that was shown. */
export const acknowledgeNoticesRequestSchema = z.strictObject({
  through: z.iso.datetime().pipe(z.coerce.date()),
});

export type AcknowledgeNoticesRequest = z.infer<typeof acknowledgeNoticesRequestSchema>;
