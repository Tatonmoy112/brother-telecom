import { ERROR_CATALOGUE, problemSchema } from "@bt/contracts";
import type { Problem } from "@bt/contracts";
import type { Response } from "supertest";
import { describe, expect, it } from "vitest";

import { startApp } from "../support/app.js";

import { ProbeController } from "./probe.controller.js";

// The one exception filter (document 08 §1.5): whatever goes wrong, the answer is the problem format
// of document 07 §1.4, and nothing of the failure's detail leaves the server.

const server = await startApp({ controllers: [ProbeController] });

const problemOf = (response: Response): Problem => {
  expect(response.headers["content-type"]).toMatch(/^application\/problem\+json/);
  return problemSchema.parse(response.body);
};

const expectProblem = (response: Response, code: Problem["code"]): Problem => {
  const problem = problemOf(response);
  expect(problem.code).toBe(code);
  expect(response.status).toBe(ERROR_CATALOGUE[code].status);
  expect(problem.status).toBe(response.status);
  expect(problem.title).toBe(ERROR_CATALOGUE[code].message);
  expect(problem.requestId).toBe(response.headers["x-request-id"]);
  return problem;
};

describe("errors a service raises", () => {
  it("answers an application error with its code and fields", async () => {
    const problem = expectProblem(
      await server.http().get("/api/v1/probe/throw/app"),
      "DEVICE_NOT_AVAILABLE",
    );

    expect(problem.errors).toEqual([
      {
        path: "lines[1].deviceId",
        code: "DEVICE_NOT_AVAILABLE",
        message: ERROR_CATALOGUE.DEVICE_NOT_AVAILABLE.message,
      },
    ]);
  });

  it("answers a broken business rule with its code", async () => {
    const problem = expectProblem(
      await server.http().get("/api/v1/probe/throw/domain"),
      "MONEY_INVALID",
    );

    expect(problem.errors?.[0]?.path).toBe("lines[0].price");
  });

  it("answers input a schema refused with 422 and one entry per field", async () => {
    const response = await server
      .http()
      .post("/api/v1/probe/throw/zod")
      .send({ name: "", lines: [{ imei1: "1" }] });

    const problem = expectProblem(response, "VALIDATION_FAILED");
    expect(problem.errors?.map((entry) => [entry.path, entry.code])).toEqual([
      ["name", "VALIDATION_FAILED"],
      ["lines[0].imei1", "IMEI_INVALID"],
    ]);
  });
});

describe("requests the API cannot serve", () => {
  it("answers an unknown route with 404 in the problem format", async () => {
    expectProblem(await server.http().get("/api/v1/no/such/route"), "NOT_FOUND");
    expectProblem(await server.http().get("/somewhere/else"), "NOT_FOUND");
  });

  it("answers a known address with the wrong method with 404", async () => {
    expectProblem(await server.http().delete("/api/v1/probe/things/42"), "NOT_FOUND");
  });

  it.each([
    ["cut off", '{"name": "x", '],
    ["not JSON at all", "name=x&lines=1"],
    ["a bare word", "undefined"],
    ["with a trailing comma", '{"name": "x",}'],
  ])("answers a JSON body that is %s with 400", async (_name, body) => {
    const response = await server
      .http()
      .post("/api/v1/probe/echo")
      .set("Content-Type", "application/json")
      .send(body);

    expectProblem(response, "BAD_REQUEST");
    expect(JSON.stringify(response.body)).not.toContain("JSON");
    expect(JSON.stringify(response.body)).not.toContain("position");
  });

  it("answers a body one byte over the limit with 413", async () => {
    const overhead = '{"text":""}'.length;
    const body = JSON.stringify({ text: "x".repeat(1_048_577 - overhead) });

    const response = await server
      .http()
      .post("/api/v1/probe/echo")
      .set("Content-Type", "application/json")
      .send(body);

    expectProblem(response, "PAYLOAD_TOO_LARGE");
  });

  it("answers a far larger body with 413 without reading it all", async () => {
    const response = await server
      .http()
      .post("/api/v1/probe/echo")
      .set("Content-Type", "application/json")
      .send(JSON.stringify({ text: "x".repeat(8_000_000) }));

    expectProblem(response, "PAYLOAD_TOO_LARGE");
  });
});

describe("failures of the system", () => {
  const secrets = [
    "select",
    "secret",
    "hunter2",
    "password",
    "01711111111",
    "Private Person",
    "Secret Street",
    "not-a-mobile",
    "_uq",
    "_ck",
    "customers",
    "brands",
    "node_modules",
    "Error",
    "    at ",
  ];

  it.each([
    ["a thrown string", "/throw/string", "INTERNAL_ERROR"],
    ["a programming error", "/throw/type-error", "INTERNAL_ERROR"],
    ["a check the database refused", "/throw/check", "INTERNAL_ERROR"],
    ["a failing statement", "/throw/sql", "INTERNAL_ERROR"],
    ["a duplicate the database refused", "/throw/duplicate", "BRAND_EXISTS"],
  ] as const)("says nothing of the cause for %s", async (_name, path, code) => {
    const response = await server.http().get(`/api/v1/probe${path}`);

    expectProblem(response, code);
    const sent = `${JSON.stringify(response.body)} ${JSON.stringify(response.headers)}`;
    for (const secret of secrets) {
      expect(sent).not.toContain(secret);
    }
  });

  it("records the cause in the log, once, under the request's ID", async () => {
    const response = await server.http().get("/api/v1/probe/throw/check");
    const id = response.headers["x-request-id"]!;

    const failures = server
      .logs()
      .filter((line) => line["requestId"] === id && line["msg"] === "request failed");

    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ level: 50, code: "INTERNAL_ERROR", alert: true });
    expect(JSON.stringify(failures[0])).toContain("customers_phone_ck");
  });

  it("does not write a failure line for what a user caused", async () => {
    const response = await server.http().get("/api/v1/probe/throw/app");
    const id = response.headers["x-request-id"]!;

    const lines = server.logs().filter((line) => line["requestId"] === id);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ msg: "request", status: 409, code: "DEVICE_NOT_AVAILABLE" });
  });

  it("keeps serving after a route failed when its response had already started", async () => {
    const broken = await server
      .http()
      .get("/api/v1/probe/throw/late")
      .then(
        (response) => response.status,
        () => "connection closed",
      );

    expect([200, "connection closed"]).toContain(broken);
    expect((await server.http().get("/api/v1/probe/things/1")).status).toBe(200);
  });

  it("keeps serving after many failures at once", async () => {
    const responses = await Promise.all(
      Array.from({ length: 30 }, (_unused, index) =>
        server.http().get(`/api/v1/probe/throw/${index % 2 === 0 ? "sql" : "duplicate"}`),
      ),
    );

    expect(new Set(responses.map((each) => each.status))).toEqual(new Set([500, 409]));
    const after = await server.http().get("/api/v1/probe/context/later");
    expect(after.status).toBe(200);
  });
});
