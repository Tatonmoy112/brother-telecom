import type {
  Model,
  ModelCreateRequest,
  ModelDetail,
  ModelListQuery,
  ModelListResponse,
  ModelUpdateRequest,
} from "@bt/contracts";
import { Inject, Injectable } from "@nestjs/common";

import type { Clock } from "../../../platform/clock/clock.js";
import { CLOCK } from "../../../platform/clock/clock.module.js";
import type { Database, Tx } from "../../../platform/db/database.js";
import { DATABASE, NEW_ID } from "../../../platform/db/db.module.js";
import type { IdGenerator } from "../../../platform/db/id-generator.js";
import { AppError } from "../../../platform/errors/app-error.js";
import type { CommandResult } from "../../../platform/idempotency/idempotency.js";
import { AuditService } from "../../audit/services/audit.service.js";
import { FilesService } from "../../files/services/files.service.js";
import { findModelBrand } from "../repositories/brand.repository.js";
import {
  findModel,
  insertModel,
  listModels,
  updateModel,
} from "../repositories/model.repository.js";
import { listVariantsOfModel } from "../repositories/variant.repository.js";

import { toVariantRow } from "./variants.service.js";

/** Who is making a change. */
type Actor = { readonly id: string };

type Edit = {
  readonly id: string;
  /** The version the edit was made against (`If-Match`). */
  readonly version: number;
  readonly request: ModelUpdateRequest;
};

/** The fields of a model an edit can change. */
type ModelFields = {
  readonly brandId: string;
  readonly name: string;
  readonly notes: string;
  readonly imageFileId: string | null;
  readonly isActive: boolean;
};

const FIELDS = ["brandId", "name", "notes", "imageFileId", "isActive"] as const;

/** The request field at fault, answered `422` beside that field of the form. */
const refused = (path: "brandId" | "imageFileId"): AppError =>
  new AppError("VALIDATION_FAILED", [{ path, code: "VALIDATION_FAILED" }]);

/**
 * Product models (docs/08-lld.md §5, `Catalog.saveModel`; SRS FR-CAT-002, 004). A name is one
 * model within its brand, whatever its letter case: the unique index decides, and its refusal is
 * answered `MODEL_EXISTS`. A model is switched off, never deleted.
 */
@Injectable()
export class ModelsService {
  // eslint-disable-next-line max-params -- NestJS injects by constructor parameter, one for each thing the service needs
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(FilesService) private readonly files: FilesService,
  ) {}

  async list(query: ModelListQuery): Promise<ModelListResponse> {
    const page = await this.database.snapshot((tx) => listModels(tx, query));
    return {
      items: page.rows,
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  /** One model with its variant table: every variant, active or not. */
  find(id: string): Promise<ModelDetail> {
    return this.database.snapshot(async (tx) => ({
      ...(await this.view(tx, id)),
      variants: (await listVariantsOfModel(tx, id)).map(toVariantRow),
    }));
  }

  /** Writes a new model, inside the transaction of the idempotent request. */
  async create(tx: Tx, actor: Actor, request: ModelCreateRequest): Promise<CommandResult> {
    const brand = await this.usableBrand(tx, request.brandId);
    await this.assertIsProductImage(tx, request.imageFileId);
    const id = this.newId();
    await insertModel(tx, { id, ...request, actorId: actor.id });
    await this.audit.record(tx, {
      action: "model.create",
      entityType: "model",
      entityId: id,
      reference: request.name,
      after: {
        brand: brand.name,
        name: request.name,
        notes: request.notes,
        imageFileId: request.imageFileId,
      },
    });
    return { status: 201, body: await this.view(tx, id) };
  }

  /** Edits a model. Changes nothing and writes nothing when every value is what it already was. */
  async update(actor: Actor, edit: Edit): Promise<Model> {
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await findModel(tx, edit.id);
      if (current === undefined) {
        throw new AppError("NOT_FOUND");
      }
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      const before: ModelFields = {
        brandId: current.brand.id,
        name: current.name,
        notes: current.notes,
        imageFileId: current.imageFileId,
        isActive: current.isActive,
      };
      const after: ModelFields = this.withChanges(before, edit.request);
      const changed = FIELDS.filter((field) => before[field] !== after[field]);
      if (changed.length === 0) {
        return current;
      }
      // Only what changes is checked: a model keeps the brand and the image it has.
      const brandName = changed.includes("brandId")
        ? (await this.usableBrand(tx, after.brandId)).name
        : current.brand.name;
      if (changed.includes("imageFileId")) {
        await this.assertIsProductImage(tx, after.imageFileId);
      }
      const isWritten = await updateModel(tx, {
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
        action: "model.update",
        entityType: "model",
        entityId: edit.id,
        reference: after.name,
        before: this.auditOf({ ...before, brand: current.brand.name }, changed),
        after: this.auditOf({ ...after, brand: brandName }, changed),
      });
      return this.view(tx, edit.id);
    });
  }

  private withChanges(before: ModelFields, request: ModelUpdateRequest): ModelFields {
    return {
      brandId: request.brandId ?? before.brandId,
      name: request.name ?? before.name,
      notes: request.notes ?? before.notes,
      // `null` removes the image; only a field left out keeps it.
      imageFileId: request.imageFileId === undefined ? before.imageFileId : request.imageFileId,
      isActive: request.isActive ?? before.isActive,
    };
  }

  /** The changed fields for the audit entry; the brand by its name, which a person can read. */
  private auditOf(
    fields: ModelFields & { readonly brand: string },
    changed: readonly (keyof ModelFields)[],
  ): Record<string, string | boolean | null> {
    return Object.fromEntries(
      changed.map((field) =>
        field === "brandId" ? ["brand", fields.brand] : [field, fields[field]],
      ),
    );
  }

  /** The brand a model is put under: it must exist and be active. */
  private async usableBrand(tx: Tx, brandId: string): Promise<{ readonly name: string }> {
    const brand = await findModelBrand(tx, brandId);
    if (brand?.isActive !== true) {
      throw refused("brandId");
    }
    return brand;
  }

  /** The files module is asked; the catalog does not read `files` itself. */
  private async assertIsProductImage(tx: Tx, fileId: string | null): Promise<void> {
    if (fileId !== null && !(await this.files.isImage(tx, fileId, "product_image"))) {
      throw refused("imageFileId");
    }
  }

  private async view(tx: Tx, id: string): Promise<Model> {
    const model = await findModel(tx, id);
    if (model === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return model;
  }
}
