import { ROLES } from "@bt/contracts";
import type { NoticeKind, Role, SecurityNoticeLine, SecurityNoticeResponse } from "@bt/contracts";

import type { FailedRun } from "../../../platform/jobs/job-history.js";
import type { EventGroup, NamedUser } from "../repositories/notice.repository.js";

// What becomes a line of the Owner's security notice, as plain functions (docs/09-security.md
// §2.7, docs/08-lld.md §6.2d). Nothing here reads or writes anything.

/** The audit actions the notice asks the audit history for. */
export const NOTICE_AUDIT_ACTIONS = [
  "user.create",
  "user.role_change",
  "user.permission_change",
  "user.password_reset",
  "user.totp_reset",
  "auth.owner_recovered",
] as const;

/** The kinds of security event the notice shows. A line has the name of its kind. */
export const NOTICE_EVENT_KINDS = [
  "new_address",
  "account_paused",
  "owner_delayed",
  "approval_failed",
  "clock_drift",
] as const satisfies readonly NoticeKind[];

/** The scheduled jobs whose failure the Owner is told about. */
export const NOTICE_JOBS = ["reconciliation", "audit_digest"] as const;

/** A line before the names of its account and its actor are looked up. */
export type NoticeDraft = {
  readonly kind: NoticeKind;
  readonly occurredAt: Date;
  readonly count: number;
  readonly accountId: string | null;
  readonly actorId: string | null;
  readonly role: Role | null;
  readonly operator: string | null;
  readonly job: string | null;
};

/** What the notice reads of an audit entry. */
type AuditedChange = {
  readonly occurredAt: Date;
  readonly actorId: string | null;
  readonly action: string;
  readonly entityId: string | null;
  readonly reason: string;
  readonly after: unknown;
};

const KIND_OF_ACTION: Readonly<Record<string, NoticeKind>> = {
  "user.create": "owner_created",
  "user.role_change": "role_changed",
  "user.permission_change": "permission_changed",
  "user.password_reset": "password_reset",
  "user.totp_reset": "authenticator_reset",
  "auth.owner_recovered": "owner_recovered",
};

/** The role an audit entry says the account has now, when it says one. */
const roleAfter = (after: unknown): Role | null => {
  const role =
    typeof after === "object" && after !== null && "role" in after ? after.role : undefined;
  return ROLES.find((known) => known === role) ?? null;
};

const blank = { count: 1, role: null, operator: null, job: null } as const;

/** The line of an audit entry; `undefined` when the entry is nothing an Owner is told about. */
export const lineOfAuditEntry = (entry: AuditedChange): NoticeDraft | undefined => {
  const kind = KIND_OF_ACTION[entry.action];
  if (kind === undefined) {
    return undefined;
  }
  const role = roleAfter(entry.after);
  if (kind === "owner_created" && role !== "owner") {
    // A new staff account is everyday business, not a notice.
    return undefined;
  }
  return {
    ...blank,
    kind,
    occurredAt: entry.occurredAt,
    accountId: entry.entityId,
    actorId: entry.actorId,
    role: kind === "owner_created" || kind === "role_changed" ? role : null,
    // The recovery tool has no signed-in user: its entry names the operator as the reason.
    operator: kind === "owner_recovered" ? entry.reason : null,
  };
};

/** The line of a group of security events; `undefined` for a kind the notice does not show. */
export const lineOfEventGroup = (group: EventGroup): NoticeDraft | undefined => {
  const kind = NOTICE_EVENT_KINDS.find((known) => known === group.kind);
  return kind === undefined
    ? undefined
    : {
        ...blank,
        kind,
        occurredAt: group.latest,
        count: group.count,
        accountId: group.userId,
        actorId: null,
      };
};

export const lineOfFailedRun = (run: FailedRun): NoticeDraft => ({
  ...blank,
  kind: "job_failed",
  occurredAt: run.at,
  accountId: null,
  actorId: null,
  job: run.job,
});

/** The time of the newest line; `undefined` when there is none. */
export const newestOf = (drafts: readonly NoticeDraft[]): Date | undefined =>
  drafts.reduce<Date | undefined>(
    (newest, draft) =>
      newest === undefined || draft.occurredAt.getTime() > newest.getTime()
        ? draft.occurredAt
        : newest,
    undefined,
  );

/** Every user a set of lines names, once. */
export const usersNamedIn = (drafts: readonly NoticeDraft[]): string[] => [
  ...new Set(
    drafts.flatMap((draft) => [draft.accountId, draft.actorId]).filter((id) => id !== null),
  ),
];

/** The notice as it is sent: the lines newest first, each with its names, and `through`. */
export const toNotice = (
  drafts: readonly NoticeDraft[],
  names: ReadonlyMap<string, NamedUser>,
): SecurityNoticeResponse => {
  const named = (id: string | null): NamedUser | null =>
    id === null ? null : (names.get(id) ?? null);
  const items = [...drafts]
    .sort((one, other) => other.occurredAt.getTime() - one.occurredAt.getTime())
    .map((draft): SecurityNoticeLine => ({
      kind: draft.kind,
      occurredAt: draft.occurredAt.toISOString(),
      count: draft.count,
      account: named(draft.accountId),
      actor: named(draft.actorId),
      role: draft.role,
      operator: draft.operator,
      job: draft.job,
    }));
  return { items, through: newestOf(drafts)?.toISOString() ?? null };
};
