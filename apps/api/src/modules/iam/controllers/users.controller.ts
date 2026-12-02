import {
  idSchema,
  passwordConfirmRequestSchema,
  resetPasswordRequestSchema,
  userCreateRequestSchema,
  userListQuerySchema,
  userUpdateRequestSchema,
} from "@bt/contracts";
import type { ManagedUser, UserListResponse } from "@bt/contracts";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires } from "../../../platform/access/route-access.decorators.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../guards/current-user.decorator.js";
import type { RequestUser } from "../guards/current-user.decorator.js";
import { UserCredentialsService } from "../services/user-credentials.service.js";
import { UsersService } from "../services/users.service.js";

/**
 * User management (API-AUTH-05 to 09 and 17). Every route needs `users.manage`, and every route
 * that changes something carries the acting user's password in its body (SRS FR-AUTH-023): the
 * ten-minute window of the password re-entry does not open these.
 */
@Controller("users")
@Requires("users.manage")
export class UsersController {
  constructor(
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(UserCredentialsService) private readonly credentials: UserCredentialsService,
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
  ) {}

  @Get()
  list(@Query() query: unknown): Promise<UserListResponse> {
    return this.users.list(userListQuerySchema.parse(query));
  }

  @Post()
  async create(
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const input = userCreateRequestSchema.parse(body);
    const idempotent = readIdempotentRequest(request);
    // The password is checked before the key is looked at, so even a repeat of a request that
    // was already answered needs it.
    const prepared = await this.users.prepareCreate(user, input);
    const outcome = await this.idempotency.run(idempotent, (tx) =>
      this.users.create(tx, user, prepared),
    );
    response.status(outcome.status);
    return outcome.body;
  }

  @Patch(":id")
  async edit(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ManagedUser> {
    const edited = await this.users.update(user, {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: userUpdateRequestSchema.parse(body),
    });
    response.setHeader("ETag", `"${String(edited.version)}"`);
    return edited;
  }

  @Post(":id/reset-password")
  @HttpCode(204)
  async resetPassword(
    @Param("id") id: unknown,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
  ): Promise<void> {
    await this.credentials.resetPassword(
      user,
      idSchema.parse(id),
      resetPasswordRequestSchema.parse(body),
    );
  }

  @Post(":id/release")
  @HttpCode(204)
  async release(
    @Param("id") id: unknown,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
  ): Promise<void> {
    await this.credentials.release(
      user,
      idSchema.parse(id),
      passwordConfirmRequestSchema.parse(body),
    );
  }

  @Post(":id/reset-totp")
  @HttpCode(204)
  async resetTotp(
    @Param("id") id: unknown,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
  ): Promise<void> {
    await this.credentials.resetTotp(
      user,
      idSchema.parse(id),
      passwordConfirmRequestSchema.parse(body),
    );
  }
}
