/** Two values are one suggestion when they differ only in letter case or in the spaces around. */
const keyOf = (value: string): string => value.trim().toLowerCase();

/** As text and whatever the letter case; of two spellings of one value, capitals come first. */
const byText = (left: string, right: string): number => {
  const [a, b] = [left.toLowerCase(), right.toLowerCase()];
  if (a !== b) {
    return a < b ? -1 : 1;
  }
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

/**
 * One suggestion list of a form (FR-CAT-007): the values the Owner listed in settings, in the
 * Owner's order and spelling, then the values used on variants that are not among them, each
 * once and ordered as text. Empty used values are left out.
 */
export const mergeSuggestions = (listed: readonly string[], used: readonly string[]): string[] => {
  const seen = new Set(listed.map(keyOf));
  const added: string[] = [];
  for (const value of used.map((text) => text.trim()).toSorted(byText)) {
    const key = keyOf(value);
    if (key !== "" && !seen.has(key)) {
      seen.add(key);
      added.push(value);
    }
  }
  return [...listed, ...added];
};
