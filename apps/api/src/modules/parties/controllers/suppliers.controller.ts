import {
  idSchema,
  supplierCreateRequestSchema,
  supplierListQuerySchema,
  supplierLookupQuerySchema,
  supplierUpdateRequestSchema,
} from "@bt/contracts";
import type {
  Supplier,
  SupplierListResponse,
  SupplierLookupResponse,
  SupplierOutline,
} from "@bt/contracts";
import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires } from "../../../platform/access/route-access.decorators.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { SuppliersService } from "../services/suppliers.service.js";

const etagOf = (supplier: { readonly version: number }): string => `"${String(supplier.version)}"`;

/**
 * Suppliers (API-SUP-01 to 04, 08). Who a phone was bought from is for those who see costs;
 * staff with purchase entry get only the lookup of the purchase form.
 */
@Controller("suppliers")
export class SuppliersController {
  constructor(
    @Inject(SuppliersService) private readonly suppliers: SuppliersService,
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Requires("cost.view")
  list(@Query() query: unknown): Promise<SupplierListResponse> {
    return this.suppliers.list(supplierListQuerySchema.parse(query));
  }

  // Declared before `:id`, so that `lookup` is not read as a supplier's ID.
  @Get("lookup")
  @Requires("purchase.create")
  lookup(@Query() query: unknown): Promise<SupplierLookupResponse> {
    return this.suppliers.lookup(supplierLookupQuerySchema.parse(query));
  }

  @Get(":id")
  @Requires("cost.view")
  async read(
    @Param("id") id: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Supplier> {
    const supplier = await this.suppliers.find(idSchema.parse(id));
    response.setHeader("ETag", etagOf(supplier));
    return supplier;
  }

  @Post()
  @Requires("catalog.manage")
  async create(
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const input = supplierCreateRequestSchema.parse(body);
    const outcome = await this.idempotency.run(readIdempotentRequest(request), (tx) =>
      this.suppliers.create(tx, user, input),
    );
    response.status(outcome.status);
    return outcome.body;
  }

  @Patch(":id")
  @Requires("catalog.manage")
  async edit(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Supplier | SupplierOutline> {
    const edited = await this.suppliers.update(user, {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: supplierUpdateRequestSchema.parse(body),
    });
    response.setHeader("ETag", etagOf(edited));
    return edited;
  }
}
