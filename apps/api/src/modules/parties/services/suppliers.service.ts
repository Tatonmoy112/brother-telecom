import type {
  Permission,
  Supplier,
  SupplierCreateRequest,
  SupplierListQuery,
  SupplierListResponse,
  SupplierLookupQuery,
  SupplierLookupResponse,
  SupplierName,
  SupplierOutline,
  SupplierUpdateRequest,
} from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import type { CommandResult } from "../../../platform/idempotency/idempotency.js";
import { nextCode } from "../../../platform/numbering/numbering.js";
import { AuditService } from "../../audit/services/audit.service.js";
import {
  findSupplier,
  insertSupplier,
  listActiveSuppliers,
  listSuppliers,
  updateSupplier,
} from "../repositories/supplier.repository.js";
import type { SupplierRecord } from "../repositories/supplier.repository.js";

/** Who is making a change, and what they may see of its answer. */
type Actor = {
  readonly id: string;
  readonly role: "owner" | "staff";
  readonly permissions: readonly Permission[];
};

type Edit = {
  readonly id: string;
  /** The version the edit was made against (`If-Match`). */
  readonly version: number;
  readonly request: SupplierUpdateRequest;
};

/** The fields of a supplier an edit can change. */
type SupplierFields = {
  readonly name: string;
  readonly contactPerson: string;
  readonly phone: string;
  readonly address: string;
  readonly notes: string;
  readonly isActive: boolean;
};

const FIELDS = ["name", "contactPerson", "phone", "address", "notes", "isActive"] as const;

const toSupplier = (record: SupplierRecord): Supplier => ({ ...record });

const toName = (record: SupplierRecord): SupplierName => ({
  id: record.id,
  name: record.name,
  phone: record.phone,
  address: record.address,
});

/**
 * A saved supplier as its saver may see it. The contact person, the notes and the code go only
 * to one who holds `cost.view` (docs/09-security.md §3); anyone else who may save a supplier
 * gets back what the purchase form's lookup would show, with the switch and the version.
 */
const savedViewFor = (actor: Actor, record: SupplierRecord): Supplier | SupplierOutline =>
  actor.role === "owner" || actor.permissions.includes("cost.view")
    ? toSupplier(record)
    : { ...toName(record), isActive: record.isActive, version: record.version };

const fieldsOf = (record: SupplierRecord): SupplierFields => ({
  name: record.name,
  contactPerson: record.contactPerson,
  phone: record.phone,
  address: record.address,
  notes: record.notes,
  isActive: record.isActive,
});

const withChanges = (before: SupplierFields, request: SupplierUpdateRequest): SupplierFields => ({
  name: request.name ?? before.name,
  contactPerson: request.contactPerson ?? before.contactPerson,
  phone: request.phone ?? before.phone,
  address: request.address ?? before.address,
  notes: request.notes ?? before.notes,
  isActive: request.isActive ?? before.isActive,
});

const only = (
  fields: SupplierFields,
  changed: readonly (keyof SupplierFields)[],
): Record<string, string | boolean> =>
  Object.fromEntries(changed.map((field) => [field, fields[field]]));

/**
 * Suppliers (docs/08-lld.md §5, `Parties.saveSupplier`; SRS §5, FR-SUP-001, 002). A mobile is one
 * supplier and so is a name, whatever its letter case: the two unique indexes decide, and their
 * refusals are answered `SUPPLIER_MOBILE_EXISTS` and `SUPPLIER_NAME_EXISTS`. A supplier is
 * switched off, never deleted.
 */
@Injectable()
export class SuppliersService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(query: SupplierListQuery): Promise<SupplierListResponse> {
    const page = await this.database.snapshot((tx) => listSuppliers(tx, query));
    return {
      items: page.rows.map(toSupplier),
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  /** The active suppliers as the purchase form may show them: name, mobile and address. */
  async lookup(query: SupplierLookupQuery): Promise<SupplierLookupResponse> {
    const page = await this.database.snapshot((tx) => listActiveSuppliers(tx, query));
    return {
      items: page.rows.map(toName),
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  find(id: string): Promise<Supplier> {
    return this.database.snapshot(async (tx) => toSupplier(await this.record(tx, id)));
  }

  /** Writes a new supplier, inside the transaction of the idempotent request. */
  async create(tx: Tx, actor: Actor, request: SupplierCreateRequest): Promise<CommandResult> {
    const id = this.newId();
    const code = await nextCode(tx, "supplier");
    await insertSupplier(tx, { id, code, ...request, actorId: actor.id });
    await this.audit.record(tx, {
      action: "supplier.create",
      entityType: "supplier",
      entityId: id,
      reference: code,
      after: { ...request },
    });
    return { status: 201, body: savedViewFor(actor, await this.record(tx, id)) };
  }

  /** Edits a supplier. Changes and writes nothing when every value is what it already was. */
  async update(actor: Actor, edit: Edit): Promise<Supplier | SupplierOutline> {
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await this.record(tx, edit.id);
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      const before = fieldsOf(current);
      const after = withChanges(before, edit.request);
      const changed = FIELDS.filter((field) => before[field] !== after[field]);
      if (changed.length === 0) {
        return savedViewFor(actor, current);
      }
      const isWritten = await updateSupplier(tx, {
        id: edit.id,
        version: edit.version,
        ...after,
        actorId: actor.id,
        now,
      });
      if (!isWritten) {
        // Changed by another request between the read and the write.
        throw new AppError("STALE_VERSION");
      }
      await this.audit.record(tx, {
        action: "supplier.update",
        entityType: "supplier",
        entityId: edit.id,
        reference: current.code,
        before: only(before, changed),
        after: only(after, changed),
      });
      return savedViewFor(actor, await this.record(tx, edit.id));
    });
  }

  private async record(tx: Tx, id: string): Promise<SupplierRecord> {
    const record = await findSupplier(tx, id);
    if (record === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return record;
  }
}
