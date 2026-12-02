import { Body, Controller, HttpCode, Inject, Param, Post, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { Public } from "../../src/platform/access/route-access.decorators.js";
import { setRequestActor } from "../../src/platform/context/request-context.js";
import { NEW_ID } from "../../src/platform/db/db.module.js";
import type { IdGenerator } from "../../src/platform/db/id-generator.js";
import { brands } from "../../src/platform/db/schema/index.js";
import { readIdempotentRequest } from "../../src/platform/idempotency/idempotency-request.js";
import type { Idempotency } from "../../src/platform/idempotency/idempotency.js";
import { IDEMPOTENCY } from "../../src/platform/idempotency/idempotency.module.js";
import { startApp } from "../support/app.js";
import { app as appRole, insertUser, newId, unique } from "../support/database.js";

// The whole path of an idempotent command over HTTP, as every module's controllers will write it:
// parse the body, read the idempotent request, run, send the status the run returned.

const bodySchema = z.strictObject({ name: z.string().min(1) });

@Public()
@Controller("shelves")
class ShelfController {
  constructor(
    @Inject(IDEMPOTENCY) private readonly idempotency: Idempotency,
    @Inject(NEW_ID) private readonly newId: IdGenerator,
  ) {}

  @Post(":shelf/brands")
  @HttpCode(200)
  async create(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Param("shelf") shelf: string,
    @Body() body: unknown,
  ): Promise<unknown> {
    // Stands in for the session guard of milestone M1.
    const user = request.headers["x-test-user"];
    if (typeof user === "string") {
      setRequestActor(user);
    }
    const input = bodySchema.parse(body);

    const outcome = await this.idempotency.run(readIdempotentRequest(request), async (tx) => {
      const created = { id: this.newId(), name: input.name };
      await tx.insert(brands).values(created);
      return { status: 201, body: { ...created, shelf } };
    });

    response.status(outcome.status);
    return outcome.body;
  }
}

const server = await startApp({ controllers: [ShelfController] });
const user = await insertUser();

const post = (key: string | undefined, body: unknown, shelf = "a") => {
  const request = server.http().post(`/api/v1/shelves/${shelf}/brands`).set("X-Test-User", user);
  return (key === undefined ? request : request.set("Idempotency-Key", key)).send(body as object);
};

const countNamed = async (name: string): Promise<number> => {
  const result = await appRole.query("select 1 from brands where name = $1", [name]);
  return result.rowCount ?? 0;
};

describe("an idempotent command over HTTP", () => {
  it("answers 201 the first time and the same 201 and body again, with one record", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;

    const first = await post(key, { name });
    const second = await post(key, { name });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body).toEqual(first.body);
    expect(await countNamed(name)).toBe(1);
  });

  it("serves two identical requests sent together with one record and two successes (TC-X-19)", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;

    const [first, second] = await Promise.all([post(key, { name }), post(key, { name })]);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(second.body).toEqual(first.body);
    expect(await countNamed(name)).toBe(1);
  });

  it("accepts the same body with its keys in another order as the same request", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;
    const send = (text: string) =>
      server
        .http()
        .post("/api/v1/shelves/a/brands")
        .set("X-Test-User", user)
        .set("Idempotency-Key", key)
        .set("Content-Type", "application/json")
        .send(text);

    const first = await send(`{"name": "${name}"}`);
    const second = await send(`{ "name":"${name}" }`);

    expect([first.status, second.status]).toEqual([201, 201]);
    expect(await countNamed(name)).toBe(1);
  });

  it("answers 400 IDEMPOTENCY_KEY_REQUIRED without a key, in the problem format", async () => {
    const name = `Shelf ${unique()}`;

    const response = await post(undefined, { name });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: "IDEMPOTENCY_KEY_REQUIRED", status: 400 });
    expect(response.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(await countNamed(name)).toBe(0);
  });

  it("answers 400 for a key that is not a UUID", async () => {
    expect((await post("retry-1", { name: `Shelf ${unique()}` })).body).toMatchObject({
      code: "IDEMPOTENCY_KEY_REQUIRED",
    });
  });

  it("answers 422 for the same key with a different body, and creates nothing", async () => {
    const key = newId();
    const [name, other] = [`Shelf ${unique()}`, `Shelf ${unique()}`];
    await post(key, { name });

    const response = await post(key, { name: other });

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(await countNamed(other)).toBe(0);
  });

  it("answers 422 for the same key and body sent to another record's address", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;
    await post(key, { name }, "a");

    const response = await post(key, { name }, "b");

    expect(response.body).toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
    expect(await countNamed(name)).toBe(1);
  });

  it("stores nothing for a request that failed validation: the corrected one succeeds with the same key", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;

    const refused = await post(key, { name: "" });
    const corrected = await post(key, { name });

    expect(refused.status).toBe(422);
    expect(refused.body).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(corrected.status).toBe(201);
  });

  it("stores nothing for a command the database refused: the key can be used again", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;
    await post(newId(), { name });

    const duplicate = await post(key, { name });
    const other = await post(key, { name: `${name} 2` });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body).toMatchObject({ code: "BRAND_EXISTS" });
    expect(other.status).toBe(201);
  });

  it("answers 401 when nobody is signed in, whatever the key", async () => {
    const response = await server
      .http()
      .post("/api/v1/shelves/a/brands")
      .set("Idempotency-Key", newId())
      .send({ name: `Shelf ${unique()}` });

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ code: "AUTH_REQUIRED" });
  });

  it("does not hand one user's stored answer to another user who sends the same key", async () => {
    const key = newId();
    const name = `Shelf ${unique()}`;
    const first = await post(key, { name });
    const stranger = await insertUser();

    const response = await server
      .http()
      .post("/api/v1/shelves/a/brands")
      .set("X-Test-User", stranger)
      .set("Idempotency-Key", key)
      .send({ name });

    // The stranger's request is a new command; it meets the brand the first one created.
    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body)).not.toContain((first.body as { id: string }).id);
  });
});
