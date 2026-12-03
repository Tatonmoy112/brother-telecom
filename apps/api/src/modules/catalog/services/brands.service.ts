import type {
  Brand,
  BrandCatalogQuery,
  BrandCatalogResponse,
  BrandCreateRequest,
  BrandNamesQuery,
  BrandNamesResponse,
  BrandUpdateRequest,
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
import {
  findBrand,
  insertBrand,
  listBrands,
  updateBrand,
} from "../repositories/brand.repository.js";

/** Who is making a change. */
type Actor = { readonly id: string };

type Edit = {
  readonly id: string;
  /** The version the edit was made against (`If-Match`). */
  readonly version: number;
  readonly request: BrandUpdateRequest;
};

/** The fields of a brand an edit can change. */
type BrandFields = { readonly name: string; readonly isActive: boolean };

const FIELDS = ["name", "isActive"] as const;

/** Only the named fields, for the audit entry of an edit. */
const only = (
  fields: BrandFields,
  names: readonly (keyof BrandFields)[],
): Partial<Record<keyof BrandFields, string | boolean>> =>
  Object.fromEntries(names.map((name) => [name, fields[name]]));

/**
 * Brands (docs/08-lld.md §5, `Catalog.saveBrand`; SRS FR-CAT-001, 004). A name is one brand,
 * whatever its letter case: the unique index decides, and its refusal is answered `BRAND_EXISTS`.
 * A brand is switched off, never deleted.
 */
@Injectable()
export class BrandsService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  /** The list for the sale form: the active brands, by ID and name. */
  async listNames(query: BrandNamesQuery): Promise<BrandNamesResponse> {
    const page = await this.database.snapshot((tx) =>
      listBrands(tx, { ...query, includeInactive: false }),
    );
    return {
      items: page.rows.map(({ id, name }) => ({ id, name })),
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  /** The list for the Products screen. */
  async listCatalog(query: BrandCatalogQuery): Promise<BrandCatalogResponse> {
    const page = await this.database.snapshot((tx) => listBrands(tx, query));
    return {
      items: page.rows,
      page: query.page,
      pageSize: query.pageSize,
      total: page.total,
      summary: {},
    };
  }

  /** Writes a new brand, inside the transaction of the idempotent request. */
  async create(tx: Tx, actor: Actor, request: BrandCreateRequest): Promise<CommandResult> {
    const id = this.newId();
    await insertBrand(tx, { id, name: request.name, actorId: actor.id });
    await this.audit.record(tx, {
      action: "brand.create",
      entityType: "brand",
      entityId: id,
      reference: request.name,
      after: { name: request.name },
    });
    return { status: 201, body: await this.view(tx, id) };
  }

  /** Edits a brand. Changes nothing and writes nothing when every value is what it already was. */
  async update(actor: Actor, edit: Edit): Promise<Brand> {
    const now = this.clock.now();
    return this.database.transaction(async (tx) => {
      const current = await findBrand(tx, edit.id);
      if (current === undefined) {
        throw new AppError("NOT_FOUND");
      }
      if (current.version !== edit.version) {
        throw new AppError("STALE_VERSION");
      }
      const before: BrandFields = { name: current.name, isActive: current.isActive };
      const after: BrandFields = {
        name: edit.request.name ?? before.name,
        isActive: edit.request.isActive ?? before.isActive,
      };
      const changed = FIELDS.filter((field) => before[field] !== after[field]);
      if (changed.length === 0) {
        return current;
      }
      const isWritten = await updateBrand(tx, {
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
        action: "brand.update",
        entityType: "brand",
        entityId: edit.id,
        reference: after.name,
        before: only(before, changed),
        after: only(after, changed),
      });
      return this.view(tx, edit.id);
    });
  }

  private async view(tx: Tx, id: string): Promise<Brand> {
    const brand = await findBrand(tx, id);
    if (brand === undefined) {
      throw new AppError("NOT_FOUND");
    }
    return brand;
  }
}
