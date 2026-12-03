import {
  brandCatalogQuerySchema,
  brandCreateRequestSchema,
  brandNamesQuerySchema,
  brandUpdateRequestSchema,
  idSchema,
} from "@bt/contracts";
import type { Brand, BrandCatalogResponse, BrandNamesResponse } from "@bt/contracts";
import { Body, Controller, Get, Inject, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires } from "../../../platform/access/route-access.decorators.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { BrandsService } from "../services/brands.service.js";

/** The Products screen is for those who may enter purchases; an Owner may do everything. */
const seesCatalog = (user: RequestUser): boolean =>
  user.role === "owner" || user.permissions.includes("purchase.create");

/** Brands (API-CAT-01 to 03). */
@Controller("brands")
export class BrandsController {
  constructor(
    @Inject(BrandsService) private readonly brands: BrandsService,
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
  ) {}

  /**
   * The list has one view for each kind of caller (SRS FR-GEN-019), and each view has its own
   * query: `includeInactive` does not exist for a caller who sees only the names.
   */
  @Get()
  @Requires("sales.create")
  list(
    @Query() query: unknown,
    @CurrentUser() user: RequestUser,
  ): Promise<BrandCatalogResponse | BrandNamesResponse> {
    return seesCatalog(user)
      ? this.brands.listCatalog(brandCatalogQuerySchema.parse(query))
      : this.brands.listNames(brandNamesQuerySchema.parse(query));
  }

  @Post()
  @Requires("catalog.manage")
  async create(
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const input = brandCreateRequestSchema.parse(body);
    const outcome = await this.idempotency.run(readIdempotentRequest(request), (tx) =>
      this.brands.create(tx, user, input),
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
  ): Promise<Brand> {
    const edited = await this.brands.update(user, {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: brandUpdateRequestSchema.parse(body),
    });
    response.setHeader("ETag", `"${String(edited.version)}"`);
    return edited;
  }
}
