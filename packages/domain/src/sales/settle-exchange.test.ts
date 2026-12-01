import { describe, expect, it } from "vitest";

import { DomainError } from "../errors.js";

import { settleExchange } from "./settle-exchange.js";

describe("settleExchange (FR-RET-007)", () => {
  // The three worked examples of SRS §11.2: the customer returns a phone at a value of 9,000.
  it.each([
    {
      name: "a dearer replacement",
      total: 1_200_000n,
      expected: { creditMinor: 900_000n, customerPaysMinor: 300_000n, shopPaysMinor: 0n },
    },
    {
      name: "a cheaper replacement",
      total: 700_000n,
      expected: { creditMinor: 700_000n, customerPaysMinor: 0n, shopPaysMinor: 200_000n },
    },
    {
      name: "an equal replacement",
      total: 900_000n,
      expected: { creditMinor: 900_000n, customerPaysMinor: 0n, shopPaysMinor: 0n },
    },
  ])("$name", ({ total, expected }) => {
    expect(settleExchange(900_000n, total)).toEqual(expected);
  });

  it("gives no credit for a return value of zero", () => {
    expect(settleExchange(0n, 500n)).toEqual({
      creditMinor: 0n,
      customerPaysMinor: 500n,
      shopPaysMinor: 0n,
    });
  });

  it("balances for every pair of amounts, and never moves money both ways", () => {
    let state = 7n;
    const next = (): bigint => {
      state = (state * 1_103_515_245n + 12_345n) % 2_147_483_648n;
      return state;
    };

    for (let round = 0; round < 500; round++) {
      const value = next() % 20_000_000n;
      const total = (next() % 20_000_000n) + 1n;
      const { creditMinor, customerPaysMinor, shopPaysMinor } = settleExchange(value, total);

      expect(creditMinor + customerPaysMinor).toBe(total);
      expect(creditMinor + shopPaysMinor).toBe(value);
      expect(customerPaysMinor === 0n || shopPaysMinor === 0n).toBe(true);
      expect(creditMinor).toBeGreaterThanOrEqual(0n);
    }
  });

  it.each([
    ["a negative return value", -1n, 100n],
    ["a replacement total of zero", 100n, 0n],
    ["a negative replacement total", 100n, -5n],
  ])("refuses %s", (_name, value, total) => {
    expect(() => settleExchange(value, total)).toThrow(DomainError);
  });
});
