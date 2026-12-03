import {
  customerCreateRequestSchema,
  customerExportQuerySchema,
  customerListQuerySchema,
  customerRedactRequestSchema,
  customerUpdateRequestSchema,
  idSchema,
} from "@bt/contracts";
import type { Customer, CustomerListResponse } from "@bt/contracts";
import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { OwnerOnly, Requires, StepUp } from "../../../platform/access/route-access.decorators.js";
import { csvSinkOf } from "../../../platform/http/csv-export.js";
import { ExportLimit } from "../../../platform/http/export-limit.js";
import { assertSameOriginFetch } from "../../../platform/http/same-origin-fetch.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { CustomersService } from "../services/customers.service.js";

const etagOf = (customer: { readonly version: number }): string => `"${String(customer.version)}"`;

/**
 * Customers (API-CUS-01 to 04, 07, 08). Everyone who sells sees every customer and may create and edit
 * one (SRS FR-CUS-001; docs/09-security.md §3). Switching a customer off or on and restoring a
 * redacted one are for an Owner: the service decides that, for it needs the customer's present
 * state. Redacting has a route of its own, which only an Owner reaches, and so has the export,
 * which selling does not open (SRS FR-CUS-002, C-29).
 */
@Controller("customers")
@Requires("sales.create")
export class CustomersController {
  constructor(
    @Inject(CustomersService) private readonly customers: CustomersService,
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
  ) {}

  @Get()
  list(@Query() query: unknown): Promise<CustomerListResponse> {
    return this.customers.list(customerListQuerySchema.parse(query));
  }

  /**
   * The list as a CSV file. Its declaration replaces the controller's: the list is for everyone
   * who sells, the file only for a holder of `cost.view`. Before this code runs, the guards have
   * also asked for the password entered again in the last ten minutes and counted the export
   * against the user's ten in ten minutes. Declared before `:id`, so that `export` is not read as
   * a customer's ID.
   */
  @Get("export")
  @Requires("cost.view")
  @StepUp()
  @ExportLimit()
  async export(
    @Query() query: unknown,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    assertSameOriginFetch(request);
    await this.customers.export(customerExportQuerySchema.parse(query), csvSinkOf(response));
    response.end();
  }

  @Get(":id")
  async read(
    @Param("id") id: unknown,
    @Res({ passthrough: true }) response: Response,
  ): Promise<Customer> {
    const customer = await this.customers.find(idSchema.parse(id));
    response.setHeader("ETag", etagOf(customer));
    return customer;
  }

  @Post()
  async create(
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const input = customerCreateRequestSchema.parse(body);
    const outcome = await this.idempotency.run(readIdempotentRequest(request), (tx) =>
      this.customers.create(tx, user, input),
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
  ): Promise<Customer> {
    const edited = await this.customers.update(user, {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: customerUpdateRequestSchema.parse(body),
    });
    response.setHeader("ETag", etagOf(edited));
    return edited;
  }

  /**
   * Redacts a customer on that person's request (API-CUS-08; SRS FR-CUS-005). A role-only action
   * (docs/09-security.md §3.1): the declaration here replaces the controller's, so no permission
   * opens it, and the password must have been entered again.
   */
  @Post(":id/redact")
  @OwnerOnly()
  @StepUp()
  async redact(
    @Req() request: Request,
    @Body() body: unknown,
    @CurrentUser() user: RequestUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<unknown> {
    const redaction = {
      id: idSchema.parse(request.params["id"]),
      version: readIfMatch(request.headers["if-match"]),
      request: customerRedactRequestSchema.parse(body),
    };
    const outcome = await this.idempotency.run(readIdempotentRequest(request), (tx) =>
      this.customers.redact(tx, user, redaction),
    );
    response.status(outcome.status);
    return outcome.body;
  }
}
