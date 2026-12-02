import type {
  ManagedUser,
  UserCreateRequest,
  UserListQuery,
  UserListResponse,
  UserUpdateRequest,
} from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import { addMs } from "../../../platform/clock/shop-time.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import type { CommandResult } from "../../../platform/idempotency/idempotency.js";
import { AuditService } from "../../audit/services/audit.service.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { TEMPORARY_PASSWORD_MS } from "../iam.constants.js";
import { PASSWORD_HASHER } from "../iam.tokens.js";
import { deleteAllSessions } from "../repositories/session.repository.js";
import {
  deletePermissions,
  findUser,
  grantPermissions,
  insertUser,
  listUsers,
  lockActiveOwners,
  revokePermission,
  updateUser,
} from "../repositories/user.repository.js";

import type { PasswordHasher } from "./password-hasher.js";
import { PasswordReentry } from "./password-reentry.service.js";
import { assertPasswordRule } from "./password-rule.js";
import {
  auditActionOf,
  changedFields,
  endsSessions,
  fieldsOf,
  only,
  staffPermissions,
  takesAnOwnerAway,
  toManagedUser,
  withChanges,
} from "./user-changes.js";
import type { UserFields } from "./user-changes.js";

/** A new user whose password has been checked and hashed, ready to be written. */
export type PreparedUser = UserFields & {
  readonly id: string;
  readonly login: string;
  readonly passwordHash: string;
};

type Edit = {
  readonly id: string;
  /** The version the edit was made against (`If-Match`). */
  readonly version: number;
  readonly request: UserUpdateRequest;
};

/**
 * An Owner lists, creates and edits accounts (docs/08-lld.md §5, `Iam.saveUser`; SRS FR-AUTH-003,
 * 005, 006, 007, 023). Every change asks for the acting user's password in the request itself.
 */
@Injectable()
export class UsersService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing user management needs
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(PasswordReentry) private readonly reentry: PasswordReentry,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(query: UserListQuery): Promise<UserListResponse> {
    const now = this.clock.now();
    const page = await this.database.snapshot((tx) => listUsers(tx, query));
    return {
      items: page.rows.map((row) => toManagedUser(row, now)),
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  /**
   * Everything about a new user that must happen before the transaction: the acting user's
   * password, the password rule, and the hashing, which is slow.
   */
  async prepareCreate(actor: RequestUser, request: UserCreateRequest): Promise<PreparedUser> {
    await this.reentry.confirm(actor, request.currentPassword, "currentPassword");
    await assertPasswordRule(
      this.database,
      { password: request.temporaryPassword, login: request.login, name: request.name },
      "temporaryPassword",
    );
    return {
      id: this.newId(),
      name: request.name,
      login: request.login,
      role: request.role,
      isActive: request.isActive,
      allowPurchaseEntry: request.role === "staff" && request.allowPurchaseEntry,
      passwordHash: await this.hasher.hash(request.temporaryPassword),
    };
  }

  /** Writes the new user, inside the transaction of the idempotent request. */
  async create(tx: Tx, actor: RequestUser, user: PreparedUser): Promise<CommandResult> {
    const now = this.clock.now();
    await insertUser(tx, {
      ...user,
      tempPasswordExpiresAt: addMs(now, TEMPORARY_PASSWORD_MS),
      actorId: actor.id,
    });
    if (user.role === "staff") {
      await grantPermissions(tx, user.id, staffPermissions(user.allowPurchaseEntry));
    }
    await this.audit.record(tx, {
      action: "user.create",
      entityType: "user",
      entityId: user.id,
      reference: user.login,
      after: {
        name: user.name,
        login: user.login,
        role: user.role,
        isActive: user.isActive,
        allowPurchaseEntry: user.allowPurchaseEntry,
      },
    });
    return { status: 201, body: await this.view(tx, user.id, now) };
  }

  /** Edits a user. Changes nothing and writes nothing when every value is what it already was. */
  async update(actor: RequestUser, edit: Edit): Promise<ManagedUser> {
    await this.reentry.confirm(actor, edit.request.currentPassword, "currentPassword");
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await findUser(tx, edit.id);
      if (current === undefined) {
        throw new AppError("NOT_FOUND");
      }
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      const before = fieldsOf(current);
      const after = withChanges(before, edit.request);
      if (changedFields(before, after).length === 0) {
        return toManagedUser(current, now);
      }
      if (takesAnOwnerAway(before, after)) {
        await this.assertAnotherOwnerRemains(tx, edit.id);
      }
      await this.write(tx, { actor, edit, before, after, login: current.login, now });
      return this.view(tx, edit.id, now);
    });
  }

  /**
   * The last-Owner rule (SRS FR-AUTH-007; document 06 §7 step 1). The active Owner rows are
   * locked first, so of two requests that would each remove an Owner the second one counts what
   * the first has left.
   */
  private async assertAnotherOwnerRemains(tx: Tx, leavingId: string): Promise<void> {
    const owners = await lockActiveOwners(tx);
    // An Owner already removed by another request is not in the list: the version check of the
    // update then refuses this edit as stale.
    if (owners.includes(leavingId) && owners.length === 1) {
      throw new AppError("LAST_OWNER");
    }
  }

  private async write(
    tx: Tx,
    change: {
      readonly actor: RequestUser;
      readonly edit: Edit;
      readonly before: UserFields;
      readonly after: UserFields;
      readonly login: string;
      readonly now: Date;
    },
  ): Promise<void> {
    const { actor, edit, before, after, now } = change;
    const isWritten = await updateUser(tx, {
      id: edit.id,
      version: edit.version,
      name: after.name,
      role: after.role,
      isActive: after.isActive,
      actorId: actor.id,
      now,
    });
    if (!isWritten) {
      // Changed by another request between the read and the write.
      throw new AppError("STALE_VERSION");
    }
    const changed = changedFields(before, after);
    await this.writePermissions(tx, edit.id, before, after);
    if (endsSessions(changed)) {
      await deleteAllSessions(tx, edit.id);
    }
    await this.audit.record(tx, {
      action: auditActionOf(changed, after),
      entityType: "user",
      entityId: edit.id,
      reference: change.login,
      before: only(before, changed),
      after: only(after, changed),
    });
  }

  /** Brings the stored permissions in line with the role and the purchase switch. */
  private async writePermissions(
    tx: Tx,
    userId: string,
    before: UserFields,
    after: UserFields,
  ): Promise<void> {
    if (after.role === "owner") {
      if (before.role !== "owner") {
        await deletePermissions(tx, userId);
      }
      return;
    }
    if (before.role !== "staff") {
      await grantPermissions(tx, userId, staffPermissions(after.allowPurchaseEntry));
    } else if (after.allowPurchaseEntry && !before.allowPurchaseEntry) {
      await grantPermissions(tx, userId, ["purchase.create"]);
    } else if (!after.allowPurchaseEntry && before.allowPurchaseEntry) {
      await revokePermission(tx, userId, "purchase.create");
    }
  }

  private async view(tx: Tx, id: string, now: Date): Promise<ManagedUser> {
    const record = await findUser(tx, id);
    if (record === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return toManagedUser(record, now);
  }
}
