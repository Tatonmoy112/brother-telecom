import { idSchema, uploadFileFieldsSchema } from "@bt/contracts";
import type { UploadFileResponse } from "@bt/contracts";
import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Req,
  Res,
  UploadedFiles,
  UseInterceptors,
} from "@nestjs/common";
import { FilesInterceptor } from "@nestjs/platform-express";
import type { Request, Response } from "express";

import { RequiresAny, SignedIn } from "../../../platform/access/route-access.decorators.js";
import { AppError } from "../../../platform/errors/app-error.js";
import { assertSameOriginFetch } from "../../../platform/http/same-origin-fetch.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { FilesService } from "../services/files.service.js";

/** An image may be 2 MB at most (docs/09-security.md §5). Beyond it the upload is cut off. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/** Images are named by their content and never change, so a browser may keep them for a year. */
const IMAGE_CACHE = "private, max-age=31536000, immutable";

/** What the upload parser hands over of one file: its bytes, and nothing of its name is used. */
type UploadedPart = { readonly buffer: Buffer };

/** File upload and serving (API-SET-06, 07). */
@Controller("files")
export class FilesController {
  constructor(@Inject(FilesService) private readonly files: FilesService) {}

  /**
   * Uploads one image: the part `file`, and the field `purpose`. Open to a user who may manage
   * settings or the catalog; which of the two is needed depends on the purpose.
   */
  @Post()
  @RequiresAny("settings.manage", "catalog.manage")
  @HttpCode(201)
  // Two parts are let through so that a request with two files can be refused by name, as a
  // mistake in the field `file`, and not as a request the server could not read.
  @UseInterceptors(
    FilesInterceptor("file", 2, { limits: { fileSize: MAX_IMAGE_BYTES, files: 2, fields: 4 } }),
  )
  upload(
    @UploadedFiles() parts: readonly UploadedPart[] | undefined,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
  ): Promise<UploadFileResponse> {
    const { purpose } = uploadFileFieldsSchema.parse(body);
    const [file, ...more] = parts ?? [];
    if (file === undefined || more.length > 0) {
      throw new AppError("VALIDATION_FAILED", [{ path: "file", code: "VALIDATION_FAILED" }]);
    }
    return this.files.uploadImage(user, { purpose, bytes: file.buffer });
  }

  /** Serves a logo or a product image to any signed-in user, for the application's own pages. */
  @Get(":id")
  @SignedIn()
  async serve(
    @Param("id") id: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    assertSameOriginFetch(request);
    const file = await this.files.openImage(idSchema.parse(id));
    response
      .status(200)
      // The type that was found and stored at upload, never one a browser may guess.
      .setHeader("Content-Type", file.mime)
      .setHeader("X-Content-Type-Options", "nosniff")
      .setHeader("Cache-Control", IMAGE_CACHE)
      .setHeader("Content-Length", String(file.bytes.length))
      .end(file.bytes);
  }
}
