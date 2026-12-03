import type {
  Customer,
  CustomerCreateRequest,
  CustomerExportQuery,
  CustomerListQuery,
  CustomerListResponse,
  CustomerRedactRequest,
  CustomerUpdateRequest,
} from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { CsvExporter } from "../../../platform/http/csv-export.js";
import type { ExportSink } from "../../../platform/http/csv-export.js";
import type { CommandResult } from "../../../platform/idempotency/idempotency.js";
import { nextCode } from "../../../platform/numbering/numbering.js";
import { AuditService } from "../../audit/services/audit.service.js";
import {
  countCustomers,
  findCustomer,
  findCustomers,
  insertCustomer,
  listCustomers,
  redactCustomer,
  updateCustomer,
} from "../repositories/customer.repository.js";
import type { CustomerRecord } from "../repositories/customer.repository.js";

import { describedFilters } from "./described-filters.js";

/** Who is making a change. The role decides who may switch a customer off or on. */
type Actor = { readonly id: string; readonly role: "owner" | "staff" };

type Edit = {
  readonly id: string;
  /** The version the edit was made against (`If-Match`). */
  readonly version: number;
  readonly request: CustomerUpdateRequest;
};

type Redaction = {
  readonly id: string;
  /** The version the redaction was asked against (`If-Match`). */
  readonly version: number;
  readonly request: CustomerRedactRequest;
};

/** What a redaction clears (SRS FR-CUS-005). Its audit entry names these and holds no value. */
const REDACTED_FIELDS = ["address", "email", "notes"] as const;

/** The fields of a customer an edit can change. */
type CustomerFields = {
  readonly name: string;
  readonly phone: string;
  readonly email: string | null;
  readonly address: string;
  readonly notes: string;
  readonly isActive: boolean;
};

const FIELDS = ["name", "phone", "email", "address", "notes", "isActive"] as const;

/**
 * The columns of the export: those of the list on the screen and no more (SRS FR-CUS-002;
 * docs/09-security.md §3). The code, the email and the notes are not exported.
 */
const EXPORT_HEADER = ["Customer", "Mobile", "Address", "Status"];

/** The status as the file says it. A redacted customer has no address, and this says why. */
const statusOf = (record: CustomerRecord): string => {
  if (record.redactedAt !== null) {
    return "Redacted";
  }
  return record.isActive ? "Active" : "Inactive";
};

const toExportRow = (record: CustomerRecord): string[] => [
  record.name,
  // As stored, `01XXXXXXXXX` (SRS FR-RPT-003).
  record.phone,
  record.address,
  statusOf(record),
];

/** A customer as the API answers it. */
const toCustomer = (record: CustomerRecord): Customer => ({
  ...record,
  redactedAt: record.redactedAt?.toISOString() ?? null,
});

/** The refusal of an edit that names no address for a customer that has none. */
const addressRequired = (): AppError =>
  new AppError("VALIDATION_FAILED", [{ path: "address", code: "VALIDATION_FAILED" }]);

const fieldsOf = (record: CustomerRecord): CustomerFields => ({
  name: record.name,
  phone: record.phone,
  email: record.email,
  address: record.address,
  notes: record.notes,
  isActive: record.isActive,
});

type Change = {
  readonly action: "customer.update" | "customer.restore";
  readonly after: CustomerFields;
};

const withChanges = (before: CustomerFields, request: CustomerUpdateRequest): CustomerFields => ({
  name: request.name ?? before.name,
  phone: request.phone ?? before.phone,
  // `null` is a value here: it removes the email. Only a field left out keeps what was there.
  email: request.email === undefined ? before.email : request.email,
  address: request.address ?? before.address,
  notes: request.notes ?? before.notes,
  isActive: request.isActive ?? before.isActive,
});

/**
 * What an edit asks for. For a redacted customer the edit is the restoring (SRS FR-CUS-006): only
 * an Owner may do it, it must give the address again, and it switches the customer on unless it
 * says otherwise.
 */
const changeOf = (
  actor: Actor,
  current: CustomerRecord,
  request: CustomerUpdateRequest,
): Change => {
  const before = fieldsOf(current);
  if (current.redactedAt === null) {
    return { action: "customer.update", after: withChanges(before, request) };
  }
  if (actor.role !== "owner") {
    throw new AppError("FORBIDDEN");
  }
  if (request.address === undefined) {
    throw addressRequired();
  }
  return {
    action: "customer.restore",
    after: { ...withChanges(before, request), isActive: request.isActive ?? true },
  };
};

const only = (
  fields: CustomerFields,
  changed: readonly (keyof CustomerFields)[],
): Record<string, string | boolean | null> =>
  Object.fromEntries(changed.map((field) => [field, fields[field]]));

/**
 * Customers (docs/08-lld.md §5, `Parties.saveCustomer`; SRS §9, FR-CUS-001, 002). A mobile is one
 * customer: the unique index decides, and its refusal is answered `CUSTOMER_MOBILE_EXISTS`. Names
 * may repeat. Everyone who sells may create and edit a customer; switching one off or on is for
 * an Owner alone. A customer is switched off, never deleted.
 */
@Injectable()
export class CustomersService {
  // eslint-disable-next-line max-params -- NestJS injects each dependency as its own parameter.
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(CsvExporter) private readonly exporter: CsvExporter,
  ) {}

  async list(query: CustomerListQuery): Promise<CustomerListResponse> {
    const page = await this.database.snapshot((tx) => listCustomers(tx, query));
    return {
      items: page.rows.map(toCustomer),
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  find(id: string): Promise<Customer> {
    return this.database.snapshot(async (tx) => toCustomer(await this.record(tx, id)));
  }

  /**
   * Writes every customer the list would show for this query to the sink as a CSV file, in the
   * list's order, by the rules of every export (`CsvExporter`; API-CUS-07).
   */
  export(query: CustomerExportQuery, sink: ExportSink): Promise<void> {
    return this.exporter.run(
      {
        fileName: `customers-${this.clock.today()}.csv`,
        header: EXPORT_HEADER,
        count: (tx) => countCustomers(tx, query),
        rows: async (tx, slice) => (await findCustomers(tx, query, slice)).map(toExportRow),
        record: (tx, rows) =>
          this.audit.record(tx, {
            action: "customer.export",
            entityType: "customer",
            reference: "",
            after: { filters: describedFilters(query), rows },
          }),
      },
      sink,
    );
  }

  /** Writes a new customer, inside the transaction of the idempotent request. */
  async create(tx: Tx, actor: Actor, request: CustomerCreateRequest): Promise<CommandResult> {
    const id = this.newId();
    const code = await nextCode(tx, "customer");
    await insertCustomer(tx, { id, code, ...request, actorId: actor.id });
    await this.audit.record(tx, {
      action: "customer.create",
      entityType: "customer",
      entityId: id,
      reference: code,
      after: { ...request },
    });
    return { status: 201, body: toCustomer(await this.record(tx, id)) };
  }

  /** Edits a customer. Changes and writes nothing when every value is what it already was. */
  async update(actor: Actor, edit: Edit): Promise<Customer> {
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await this.record(tx, edit.id);
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      const before = fieldsOf(current);
      const { action, after } = changeOf(actor, current, edit.request);
      const changed = FIELDS.filter((field) => before[field] !== after[field]);
      if (changed.length === 0) {
        return toCustomer(current);
      }
      if (changed.includes("isActive") && actor.role !== "owner") {
        // A role-only action (docs/09-security.md §3.1): no permission stands in for the role.
        throw new AppError("FORBIDDEN");
      }
      const isWritten = await updateCustomer(tx, {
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
        action,
        entityType: "customer",
        entityId: edit.id,
        reference: current.code,
        before: only(before, changed),
        after: only(after, changed),
      });
      return toCustomer(await this.record(tx, edit.id));
    });
  }

  /**
   * Redacts a customer on that person's request (SRS FR-CUS-005 to 007), inside the transaction
   * of the idempotent request. The audit entry names the fields that were cleared and the reason,
   * and holds none of the values. A customer that is redacted already is answered as it is.
   */
  async redact(tx: Tx, actor: Actor, redaction: Redaction): Promise<CommandResult> {
    const current = await this.record(tx, redaction.id);
    if (current.version !== redaction.version) {
      throw new AppError("STALE_VERSION");
    }
    if (current.redactedAt !== null) {
      return { status: 200, body: toCustomer(current) };
    }
    const { reason } = redaction.request;
    const isWritten = await redactCustomer(tx, {
      id: redaction.id,
      version: redaction.version,
      reason,
      actorId: actor.id,
      now: this.clock.now(),
    });
    if (!isWritten) {
      // Changed by another request between the read and the write.
      throw new AppError("STALE_VERSION");
    }
    await this.audit.record(tx, {
      action: "customer.redact",
      entityType: "customer",
      entityId: redaction.id,
      reference: current.code,
      reason,
      after: { fields: [...REDACTED_FIELDS], reason },
    });
    return { status: 200, body: toCustomer(await this.record(tx, redaction.id)) };
  }

  private async record(tx: Tx, id: string): Promise<CustomerRecord> {
    const record = await findCustomer(tx, id);
    if (record === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return record;
  }
}
