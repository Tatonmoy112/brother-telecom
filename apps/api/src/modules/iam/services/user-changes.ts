import type { ManagedUser, Permission, Role, UserUpdateRequest } from "@bt/contracts";

import type { UserRecord } from "../repositories/user.repository.js";

// The rules of an edit to a user, as plain functions (docs/08-lld.md §5, `Iam.saveUser`;
// docs/09-security.md §2.4, §3.1). Nothing here reads or writes anything.

/** What an edit can change about a user. */
export type UserFields = {
  readonly name: string;
  readonly role: Role;
  readonly isActive: boolean;
  readonly allowPurchaseEntry: boolean;
};

const FIELD_NAMES = ["name", "role", "isActive", "allowPurchaseEntry"] as const;

type FieldName = (typeof FIELD_NAMES)[number];

/** Purchase entry is a staff matter: an Owner may do everything and holds no permission for it. */
const asStored = (fields: UserFields): UserFields => ({
  ...fields,
  allowPurchaseEntry: fields.role === "staff" && fields.allowPurchaseEntry,
});

export const fieldsOf = (record: UserRecord): UserFields =>
  asStored({
    name: record.name,
    role: record.role,
    isActive: record.isActive,
    allowPurchaseEntry: record.canEnterPurchases,
  });

/** The user as the edit would leave them: what the request names, and the rest as it is. */
export const withChanges = (current: UserFields, request: UserUpdateRequest): UserFields =>
  asStored({
    name: request.name ?? current.name,
    role: request.role ?? current.role,
    isActive: request.isActive ?? current.isActive,
    allowPurchaseEntry: request.allowPurchaseEntry ?? current.allowPurchaseEntry,
  });

/** The fields whose value differs, in a fixed order. */
export const changedFields = (before: UserFields, after: UserFields): FieldName[] =>
  FIELD_NAMES.filter((field) => before[field] !== after[field]);

/** Only the named fields, for the audit entry of an edit. */
export const only = (fields: UserFields, names: readonly FieldName[]): Partial<UserFields> =>
  Object.fromEntries(names.map((name) => [name, fields[name]]));

/** True when the edit would leave one active Owner fewer (SRS FR-AUTH-007). */
export const takesAnOwnerAway = (before: UserFields, after: UserFields): boolean =>
  before.role === "owner" && before.isActive && !(after.role === "owner" && after.isActive);

/**
 * True when the edit changes what the user may do. Their sessions then end at once
 * (docs/09-security.md §2.4): a change of name alone leaves them signed in.
 */
export const endsSessions = (changed: readonly FieldName[]): boolean =>
  changed.some((field) => field !== "name");

/** The name of the audit entry: an edit is called by its most important change. */
export const auditActionOf = (changed: readonly FieldName[], after: UserFields): string => {
  if (changed.includes("role")) {
    return "user.role_change";
  }
  if (changed.includes("isActive")) {
    return after.isActive ? "user.activate" : "user.deactivate";
  }
  return changed.includes("allowPurchaseEntry") ? "user.permission_change" : "user.update";
};

/**
 * What a staff account holds in version 1: the right to sell, and to record purchases when the
 * Owner allows it. Nothing else can be granted through the API (docs/09-security.md §3.1).
 */
export const staffPermissions = (allowPurchaseEntry: boolean): Permission[] =>
  allowPurchaseEntry ? ["sales.create", "purchase.create"] : ["sales.create"];

/** The user as the Users screen shows them. */
export const toManagedUser = (record: UserRecord, now: Date): ManagedUser => ({
  id: record.id,
  name: record.name,
  login: record.login,
  role: record.role,
  isActive: record.isActive,
  allowPurchaseEntry: record.role === "staff" && record.canEnterPurchases,
  mustChangePassword: record.mustChangePassword,
  isPaused: record.pausedUntil !== null && record.pausedUntil.getTime() > now.getTime(),
  hasSecondFactor: record.hasSecondFactor,
  lastLoginAt: record.lastLoginAt?.toISOString() ?? null,
  version: record.version,
});
