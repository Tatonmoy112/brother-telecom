import {
  customerCreateRequestSchema,
  customerListQuerySchema,
  customerUpdateRequestSchema,
  idSchema,
} from "@bt/contracts";
import type { Customer, CustomerListResponse } from "@bt/contracts";
import { Body, Controller, Get, Inject, Param, Patch, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Requires } from "../../../platform/access/route-access.decorators.js";
import { readIdempotentRequest } from "../../../platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../../platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../../platform/idempotency/idempotency.module.js";
import { readIfMatch } from "../../../platform/versioning/if-match.js";
import { CurrentUser } from "../../iam/guards/current-user.decorator.js";
import type { RequestUser } from "../../iam/guards/current-user.decorator.js";
import { CustomersService } from "../services/customers.service.js";

const etagOf = (customer: { readonly version: number }): string => `"${String(customer.version)}"`;

/**
 * Customers (API-CUS-01 to 04). Everyone who sells sees every customer and may create and edit
 * one (SRS FR-CUS-001; docs/09-security.md §3). Switching a customer off or on is for an Owner:
 * the service decides that, for it needs the customer's present state.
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
}
