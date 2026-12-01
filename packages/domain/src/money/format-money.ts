export type MoneyStyle = "screen" | "document";

/**
 * Inserts commas into a run of digits, counting from the right: first after `firstGroup` digits,
 * then after every `nextGroups` digits.
 */
const group = (digits: string, firstGroup: number, nextGroups: number): string => {
  const parts: string[] = [];
  let end = digits.length;
  let size = firstGroup;

  while (end > size) {
    parts.unshift(digits.slice(end - size, end));
    end -= size;
    size = nextGroups;
  }
  parts.unshift(digits.slice(0, end));
  return parts.join(",");
};

/**
 * Formats poisha for display (FR-GEN-002).
 *
 * Screens show `৳ 1,10,000.00`, grouped the Bangladeshi way (the last three digits, then pairs).
 * Invoices, PDFs and exports show `BDT 110,000.00`, grouped in thousands.
 */
export const formatMoney = (minor: bigint, style: MoneyStyle): string => {
  const absolute = minor < 0n ? -minor : minor;
  const taka = (absolute / 100n).toString();
  const poisha = (absolute % 100n).toString().padStart(2, "0");
  const sign = minor < 0n ? "-" : "";

  return style === "screen"
    ? `${sign}৳ ${group(taka, 3, 2)}.${poisha}`
    : `${sign}BDT ${group(taka, 3, 3)}.${poisha}`;
};
