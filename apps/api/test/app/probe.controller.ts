import { DomainError } from "@bt/domain";
import { Body, Controller, Get, Inject, Param, Post, Res } from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { Response } from "express";
import { z } from "zod";

import { Public } from "../../src/platform/access/route-access.decorators.js";
import { currentRequest } from "../../src/platform/context/request-context.js";
import type { RequestContext } from "../../src/platform/context/request-context.js";
import type { Database } from "../../src/platform/db/database.js";
import { DATABASE } from "../../src/platform/db/db.module.js";
import { brands } from "../../src/platform/db/schema/index.js";
import { AppError } from "../../src/platform/errors/app-error.js";
import { newId } from "../support/database.js";

// Routes that exist only in tests, each provoking one behaviour of the application's frame.

const bodySchema = z.strictObject({
  name: z.string().min(1),
  lines: z.array(z.strictObject({ imei1: z.string().refine(() => false, "IMEI_INVALID") })),
});

/** Opened by a test to let the slow route finish. */
export const slowRoute = { release: (): void => undefined };

@Public()
@Controller("probe")
export class ProbeController {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  @Get("context")
  context(): RequestContext {
    return currentRequest();
  }

  @Get("context/later")
  async contextLater(): Promise<RequestContext> {
    // After real waiting, on other turns of the event loop, the context is still this request's.
    await new Promise((resolve) => setTimeout(resolve, 20));
    await this.database.snapshot((tx) => tx.execute(sql`select 1`));
    return currentRequest();
  }

  @Get("things/:id")
  thing(@Param("id") id: string): { id: string } {
    return { id };
  }

  @Post("echo")
  echo(@Body() body: unknown): { bytes: number } {
    return { bytes: JSON.stringify(body).length };
  }

  @Get("slow")
  async slow(): Promise<string> {
    await new Promise<void>((resolve) => {
      slowRoute.release = resolve;
    });
    await this.database.snapshot((tx) => tx.execute(sql`select 1`));
    return "finished";
  }

  @Get("throw/app")
  throwApp(): never {
    throw new AppError("DEVICE_NOT_AVAILABLE", [
      { path: "lines[1].deviceId", code: "DEVICE_NOT_AVAILABLE" },
    ]);
  }

  @Get("throw/domain")
  throwDomain(): never {
    throw new DomainError("MONEY_INVALID", "lines[0].price");
  }

  @Post("throw/zod")
  throwZod(@Body() body: unknown): unknown {
    return bodySchema.parse(body);
  }

  @Get("throw/string")
  throwString(): never {
    const thrown: unknown = "select secret from vault";
    throw thrown;
  }

  @Get("throw/type-error")
  throwTypeError(): never {
    throw new TypeError("cannot read properties of undefined (reading 'passwordHash')");
  }

  @Get("throw/duplicate")
  async throwDuplicate(): Promise<void> {
    const name = `Probe 01711111111 ${newId()}`;
    await this.database.transaction(async (tx) => {
      await tx.insert(brands).values({ id: newId(), name });
      await tx.insert(brands).values({ id: newId(), name });
    });
  }

  @Get("throw/check")
  async throwCheck(): Promise<void> {
    // A row the database refuses by a constraint the service should have applied first.
    await this.database.transaction((tx) =>
      tx.execute(
        sql`insert into customers (id, code, name, phone, address) values (${newId()}, ${"X"}, ${"Private Person"}, ${"not-a-mobile"}, ${"Secret Street 5"})`,
      ),
    );
  }

  @Get("throw/sql")
  async throwSql(): Promise<void> {
    await this.database.transaction((tx) => tx.execute(sql`select ${"hunter2secret"}::int / 0`));
  }

  @Get("throw/late")
  throwLate(@Res() response: Response): never {
    response.status(200).write("partial");
    throw new Error("failed after the response had started");
  }
}
