import {
  idSchema,
  variantCreateRequestSchema,
  variantListQuerySchema,
  variantUpdateRequestSchema,
} from "@bt/contracts";
import type { Variant, VariantListResponse } from "@bt/contracts";
import { Body, Controller, Get, Inject, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires } from "../../../platform/access/route-access.decorators.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { VariantsService } from "../services/variants.service.js";

/** Product variants (API-CAT-08 to 10). Reading is for those who may enter purchases. */
@Controller("variants")
export class VariantsController {
  constructor(
    @Inject(VariantsService) private readonly variants: VariantsService,
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Requires("purchase.create")
  list(@Query() query: unknown): Promise<VariantListResponse> {
    return this.variants.list(variantListQuerySchema.parse(query));
  }

  @Post()
  @Requires("catalog.manage")
  async create(
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const input = variantCreateRequestSchema.parse(body);
    const outcome = await this.idempotency.run(readIdempotentRequest(request), (tx) =>
      this.variants.create(tx, user, input),
    );
    response.status(outcome.status);
    return outcome.body;
  }

  /**
   * Not marked `@StepUp()`: the password is needed again only when the edit changes what the
   * variant is (SRS FR-CAT-008), which the service finds out and then asks for.
   */
  @Patch(":id")
  @Requires("catalog.manage")
  async edit(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Variant> {
    const edited = await this.variants.update(user, {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: variantUpdateRequestSchema.parse(body),
    });
    response.setHeader("ETag", `"${String(edited.version)}"`);
    return edited;
  }
}
