import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, Server, ServerResponse } from "node:http";
import { Writable } from "node:stream";

import { afterEach, describe, expect, it } from "vitest";

import { createLogger } from "../logging/logger.js";

import { createAlerter } from "./alert.js";
import type { Alert } from "./alert.js";

// Where job failures are posted (docs/11-deployment-operations.md §3, `ALERT_WEBHOOK_URL`).

type Received = { readonly method: string; readonly contentType: string; readonly body: unknown };

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

/** A local stand-in for the alert service. */
const listen = async (
  answer: (request: IncomingMessage, response: ServerResponse) => void,
): Promise<{ url: string; received: Received[] }> => {
  const received: Received[] = [];
  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      received.push({
        method: request.method ?? "",
        contentType: request.headers["content-type"] ?? "",
        body: JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown,
      });
      answer(request, response);
    });
  });
  servers.push(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  const port = address !== null && typeof address !== "string" ? address.port : 0;
  return { url: `http://127.0.0.1:${String(port)}/hooks/secret-path-token`, received };
};

const capture = (): { logger: ReturnType<typeof createLogger>; text: () => string } => {
  const chunks: string[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk.toString("utf8"));
      done();
    },
  });
  return {
    logger: createLogger({ level: "debug", release: "test" }, destination),
    text: () => chunks.join(""),
  };
};

const alert: Alert = {
  job: "clock_check",
  status: "failed",
  runId: "0190a1b2-0000-7000-8000-000000000001",
  detail: { driftMs: 11_000 },
};

describe("createAlerter", () => {
  it("posts the alert once, as JSON, with the release", async () => {
    const service = await listen((_request, response) => response.writeHead(204).end());
    const { logger } = capture();

    await createAlerter({ url: service.url, release: "abc123", logger })(alert);

    expect(service.received).toEqual([
      {
        method: "POST",
        contentType: "application/json",
        body: { ...alert, release: "abc123" },
      },
    ]);
  });

  it.each([500, 404, 302])("logs and carries on when the service answers %i", async (status) => {
    const service = await listen((_request, response) => response.writeHead(status).end());
    const { logger, text } = capture();

    await expect(
      createAlerter({ url: service.url, release: "r", logger })(alert),
    ).resolves.toBeUndefined();

    expect(text()).toContain("alert not delivered");
    expect(service.received).toHaveLength(1);
  });

  it("gives up after its time limit when the service does not answer", async () => {
    const service = await listen(() => undefined);
    const { logger, text } = capture();
    const started = performance.now();

    await createAlerter({ url: service.url, release: "r", logger, timeoutMs: 200 })(alert);

    expect(performance.now() - started).toBeLessThan(2000);
    expect(text()).toContain("alert not delivered");
  });

  it("logs and carries on when the service cannot be reached", async () => {
    const { logger, text } = capture();

    await expect(
      createAlerter({ url: "http://127.0.0.1:1/hooks/secret-path-token", release: "r", logger })(
        alert,
      ),
    ).resolves.toBeUndefined();

    expect(text()).toContain("alert not delivered");
  });

  it("never writes the address to the log: it holds the service's secret", async () => {
    const service = await listen((_request, response) => response.writeHead(500).end());
    const { logger, text } = capture();

    await createAlerter({ url: service.url, release: "r", logger })(alert);
    await createAlerter({
      url: "http://127.0.0.1:1/hooks/secret-path-token",
      release: "r",
      logger,
    })(alert);

    expect(text()).not.toContain("secret-path-token");
    expect(text()).not.toContain("127.0.0.1");
  });

  it("sends nothing, and says so in the log, when no address is configured", async () => {
    const { logger, text } = capture();

    await createAlerter({ url: undefined, release: "r", logger })(alert);

    expect(text()).toContain('"msg":"alert"');
    expect(text()).toContain("clock_check");
  });

  it("always writes the alert to the log as well, so it is never only in one place", async () => {
    const service = await listen((_request, response) => response.writeHead(204).end());
    const { logger, text } = capture();

    await createAlerter({ url: service.url, release: "r", logger })(alert);

    expect(text()).toContain('"msg":"alert"');
  });
});
