import { toWireMoney } from "@bt/contracts";
import type {
  Variant,
  VariantCreateRequest,
  VariantListQuery,
  VariantListResponse,
  VariantRow,
  VariantUpdateRequest,
} from "@bt/contracts";
import { variantDescription } from "@bt/domain";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import type { CommandResult } from "../../../platform/idempotency/idempotency.js";
import { AuditService } from "../../audit/services/audit.service.js";
import { assertSteppedUp } from "../../iam/guards/step-up.guard.js";
import { findVariantModel } from "../repositories/model.repository.js";
import {
  findUsedAttributeValues,
  findVariant,
  insertVariant,
  listVariants,
  updateVariant,
} from "../repositories/variant.repository.js";
import type { UsedAttributeValues, VariantRecord } from "../repositories/variant.repository.js";

/** Who is making a change, and when they last entered their password again. */
type Actor = { readonly id: string; readonly steppedUpAt: Date | null };

type Edit = {
  readonly id: string;
  /** The version the edit was made against (`If-Match`). */
  readonly version: number;
  readonly request: VariantUpdateRequest;
};

/** The fields of a variant an edit can change. */
type VariantFields = {
  readonly modelId: string;
  readonly storage: string;
  readonly ram: string;
  readonly color: string;
  readonly region: string;
  readonly code: string | null;
  readonly suggestedPriceMinor: bigint;
  readonly isActive: boolean;
};

type Field = keyof VariantFields;

const FIELDS: readonly Field[] = [
  "modelId",
  "storage",
  "ram",
  "color",
  "region",
  "code",
  "suggestedPriceMinor",
  "isActive",
];

/**
 * What a variant is. A change of any of these renames every phone of the variant, sold or not
 * (SRS FR-CAT-008), so it needs the password entered again.
 */
const IDENTITY: readonly Field[] = ["modelId", "storage", "ram", "color", "region"];

/** A variant as a row of a variant table: without the names of its model and brand. */
export const toVariantRow = (record: VariantRecord): VariantRow => ({
  id: record.id,
  storage: record.storage,
  ram: record.ram,
  color: record.color,
  region: record.region,
  code: record.code,
  suggestedPriceMinor: toWireMoney(record.suggestedPriceMinor),
  isActive: record.isActive,
  version: record.version,
});

const toVariant = (record: VariantRecord): Variant => ({
  ...toVariantRow(record),
  model: { id: record.modelId, name: record.modelName },
  brand: { id: record.brandId, name: record.brandName },
});

const fieldsOf = (record: VariantRecord): VariantFields => ({
  modelId: record.modelId,
  storage: record.storage,
  ram: record.ram,
  color: record.color,
  region: record.region,
  code: record.code,
  suggestedPriceMinor: record.suggestedPriceMinor,
  isActive: record.isActive,
});

/** `null` removes the code; only a field left out keeps its value. */
const withChanges = (before: VariantFields, request: VariantUpdateRequest): VariantFields => ({
  modelId: request.modelId ?? before.modelId,
  storage: request.storage ?? before.storage,
  ram: request.ram ?? before.ram,
  color: request.color ?? before.color,
  region: request.region ?? before.region,
  code: request.code === undefined ? before.code : request.code,
  suggestedPriceMinor: request.suggestedPriceMinor ?? before.suggestedPriceMinor,
  isActive: request.isActive ?? before.isActive,
});

/** The changed fields for the audit entry; the model by its name, which a person can read. */
const auditOf = (
  fields: VariantFields & { readonly model: string },
  changed: readonly Field[],
): Record<string, unknown> =>
  Object.fromEntries(
    changed.map((field) =>
      field === "modelId" ? ["model", fields.model] : [field, fields[field]],
    ),
  );

/** What a person knows a variant by: its code, or its one-line description. */
const referenceOf = (fields: VariantFields & { readonly model: string }): string =>
  fields.code ?? variantDescription(fields);

const refusedModel = (): AppError =>
  new AppError("VALIDATION_FAILED", [{ path: "modelId", code: "VALIDATION_FAILED" }]);

/**
 * Product variants (docs/08-lld.md §5, `Catalog.saveVariant`; SRS FR-CAT-003, 008). A model has
 * a combination of ROM, RAM, colour and region once, and a code belongs to one variant: the two
 * unique indexes decide, and their refusals are answered `VARIANT_EXISTS` and
 * `VARIANT_CODE_EXISTS`. A variant is switched off, never deleted.
 */
@Injectable()
export class VariantsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  async list(query: VariantListQuery): Promise<VariantListResponse> {
    const page = await this.database.snapshot((tx) => listVariants(tx, query));
    return {
      items: page.rows.map(toVariant),
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  /**
   * The ROM, RAM, colour and region values of the active variants, for the suggestion lists of
   * the forms (SRS FR-CAT-007). The settings module asks for them here and joins them to its own
   * lists; it does not read `variants`.
   */
  usedAttributeValues(tx: Tx): Promise<UsedAttributeValues> {
    return findUsedAttributeValues(tx);
  }

  /** Writes a new variant, inside the transaction of the idempotent request. */
  async create(tx: Tx, actor: Actor, request: VariantCreateRequest): Promise<CommandResult> {
    const model = await this.usableModel(tx, request.modelId);
    const id = this.newId();
    await insertVariant(tx, { id, ...request, actorId: actor.id });
    const { modelId: _modelId, ...values } = request;
    await this.audit.record(tx, {
      action: "variant.create",
      entityType: "variant",
      entityId: id,
      reference: referenceOf({ ...request, isActive: true, model: model.name }),
      after: { model: model.name, ...values },
    });
    return { status: 201, body: await this.view(tx, id) };
  }

  /**
   * Edits a variant. Changes nothing and writes nothing when every value is what it already was.
   * Whether the password must have been entered again depends on what changes, so it is asked
   * for here and not by the route's declaration: after the version is known to be the present
   * one, and before anything is written.
   */
  async update(actor: Actor, edit: Edit): Promise<Variant> {
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await findVariant(tx, edit.id);
      if (current === undefined) {
        throw new AppError("NOT_FOUND");
      }
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      const before = fieldsOf(current);
      const after = withChanges(before, edit.request);
      const changed = FIELDS.filter((field) => before[field] !== after[field]);
      if (changed.length === 0) {
        return toVariant(current);
      }
      if (changed.some((field) => IDENTITY.includes(field))) {
        assertSteppedUp(actor, now);
      }
      // Only a model the variant is moved to is checked: a variant keeps the model it has.
      const modelName = changed.includes("modelId")
        ? (await this.usableModel(tx, after.modelId)).name
        : current.modelName;
      const isWritten = await updateVariant(tx, {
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
      const named = { ...after, model: modelName };
      await this.audit.record(tx, {
        action: "variant.update",
        entityType: "variant",
        entityId: edit.id,
        reference: referenceOf(named),
        before: auditOf({ ...before, model: current.modelName }, changed),
        after: auditOf(named, changed),
      });
      return toVariant(await this.record(tx, edit.id));
    });
  }

  /** The model a variant is put under: it must exist and be active. */
  private async usableModel(tx: Tx, modelId: string): Promise<{ readonly name: string }> {
    const model = await findVariantModel(tx, modelId);
    if (model?.isActive !== true) {
      throw refusedModel();
    }
    return model;
  }

  private async record(tx: Tx, id: string): Promise<VariantRecord> {
    const record = await findVariant(tx, id);
    if (record === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return record;
  }

  private async view(tx: Tx, id: string): Promise<Variant> {
    return toVariant(await this.record(tx, id));
  }
}
