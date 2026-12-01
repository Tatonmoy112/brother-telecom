import { DomainError } from "../errors.js";

export type ExchangeSettlement = {
  /** The part of the return value set against the replacement sale instead of paid out. */
  readonly creditMinor: bigint;
  /** Cash the customer pays when the replacement costs more than the return value. */
  readonly customerPaysMinor: bigint;
  /** Cash the shop pays when the replacement costs less than the return value. */
  readonly shopPaysMinor: bigint;
};

/**
 * Settles an exchange so that only the difference changes hands (FR-RET-007).
 *
 * Always true of the result: `credit + customerPays = replacement total`,
 * `credit + shopPays = return value`, and money never moves both ways.
 */
export const settleExchange = (
  returnValueMinor: bigint,
  replacementTotalMinor: bigint,
): ExchangeSettlement => {
  if (returnValueMinor < 0n || replacementTotalMinor <= 0n) {
    throw new DomainError("VALIDATION_FAILED");
  }

  const creditMinor =
    returnValueMinor < replacementTotalMinor ? returnValueMinor : replacementTotalMinor;
  return {
    creditMinor,
    customerPaysMinor: replacementTotalMinor - creditMinor,
    shopPaysMinor: returnValueMinor - creditMinor,
  };
};
