import {
  idSchema,
  modelCreateRequestSchema,
  modelListQuerySchema,
  modelUpdateRequestSchema,
} from "@bt/contracts";
import type { Model, ModelDetail, ModelListResponse } from "@bt/contracts";
import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires } from "../../../platform/access/route-access.decorators.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { ModelsService } from "../services/models.service.js";

const etagOf = (model: Model): string => `"${String(model.version)}"`;

/**
 * Product models (API-CAT-04 to 07). Reading is for those who may enter purchases; a model
 * carries no cost, so there is one view.
 */
@Controller("models")
export class ModelsController {
  constructor(
    @Inject(ModelsService) private readonly models: ModelsService,
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
  ) {}

  @Get()
  @Requires("purchase.create")
  list(@Query() query: unknown): Promise<ModelListResponse> {
    return this.models.list(modelListQuerySchema.parse(query));
  }

  @Get(":id")
  @Requires("purchase.create")
  async read(
    @Param("id") id: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ModelDetail> {
    const model = await this.models.find(idSchema.parse(id));
    response.setHeader("ETag", etagOf(model));
    return model;
  }

  @Post()
  @Requires("catalog.manage")
  async create(
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const input = modelCreateRequestSchema.parse(body);
    const outcome = await this.idempotency.run(readIdempotentRequest(request), (tx) =>
      this.models.create(tx, user, input),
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
  ): Promise<Model> {
    const edited = await this.models.update(user, {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: modelUpdateRequestSchema.parse(body),
    });
    response.setHeader("ETag", etagOf(edited));
    return edited;
  }
}
