import { describe, expect, it } from "vitest";

import {
  currentRequest,
  findRequest,
  findRequestActor,
  runInRequest,
  setRequestActor,
} from "./request-context.js";

const first = { requestId: "first-request", ip: "203.0.113.1" };
const second = { requestId: "second-request", ip: "203.0.113.2" };

const tick = async (): Promise<void> => {
  await new Promise((resolve) => setImmediate(resolve));
};

describe("the request context", () => {
  it("is absent outside a request", () => {
    expect(findRequest()).toBeUndefined();
    expect(() => currentRequest()).toThrow(/outside a request/);
  });

  it("is what the request was started with, and gone afterwards", () => {
    const seen = runInRequest(first, () => currentRequest());

    expect(seen).toEqual(first);
    expect(findRequest()).toBeUndefined();
  });

  it("returns what the work returns and passes on what it throws", () => {
    const failure = new Error("the handler failed");

    expect(runInRequest(first, () => 42)).toBe(42);
    expect(() =>
      runInRequest(first, () => {
        throw failure;
      }),
    ).toThrow(failure);
    expect(findRequest()).toBeUndefined();
  });

  it("follows the work across waiting", async () => {
    const seen = await runInRequest(first, async () => {
      await tick();
      await new Promise((resolve) => setTimeout(resolve, 5));
      return currentRequest().requestId;
    });

    expect(seen).toBe("first-request");
  });

  it("keeps two requests that overlap apart", async () => {
    const order: string[] = [];
    const work = (context: typeof first) =>
      runInRequest(context, async () => {
        order.push(`start ${currentRequest().requestId}`);
        await tick();
        await tick();
        return currentRequest();
      });

    const [one, two] = await Promise.all([work(first), work(second)]);

    expect(order).toEqual(["start first-request", "start second-request"]);
    expect(one).toEqual(first);
    expect(two).toEqual(second);
  });

  it("gives the inner context to work started inside another request", () => {
    const seen = runInRequest(first, () => [
      runInRequest(second, () => currentRequest().requestId),
      currentRequest().requestId,
    ]);

    expect(seen).toEqual(["second-request", "first-request"]);
  });

  it("cannot be changed by the code that reads it", () => {
    runInRequest(first, () => {
      expect(Object.isFrozen(currentRequest())).toBe(true);
    });
  });

  describe("the signed-in user", () => {
    it("is unknown until the session guard names them", () => {
      runInRequest(first, () => {
        expect(findRequestActor()).toBeUndefined();
      });
      expect(findRequestActor()).toBeUndefined();
    });

    it("is known to everything that runs later in the same request", async () => {
      const seen = await runInRequest(first, async () => {
        setRequestActor("user-1");
        await tick();
        return findRequestActor();
      });

      expect(seen).toBe("user-1");
    });

    it("is not visible to another request running at the same time", async () => {
      const one = runInRequest(first, async () => {
        setRequestActor("user-1");
        await tick();
        await tick();
        return findRequestActor();
      });
      const two = runInRequest(second, async () => {
        await tick();
        return findRequestActor();
      });

      expect(await Promise.all([one, two])).toEqual(["user-1", undefined]);
    });

    it("cannot be named outside a request", () => {
      expect(() => {
        setRequestActor("user-1");
      }).toThrow(/outside a request/);
    });

    it("cannot be changed once named: one request serves one user", () => {
      runInRequest(first, () => {
        setRequestActor("user-1");

        expect(() => {
          setRequestActor("user-2");
        }).toThrow(/already/);
        expect(findRequestActor()).toBe("user-1");
      });
    });

    it("leaves the request's ID and address untouched", () => {
      runInRequest(first, () => {
        setRequestActor("user-1");

        expect(currentRequest()).toEqual(first);
      });
    });
  });
});
