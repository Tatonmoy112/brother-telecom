/**
 * The `LIKE` pattern for "contains this text", or `undefined` when there is nothing to search for.
 * In a search, `%`, `_` and `\` are what the user typed, not wildcards (SRS FR-GEN-018).
 */
export const searchPattern = (text: string | undefined): string | undefined =>
  text === undefined || text === "" ? undefined : `%${text.replace(/[\\%_]/g, "\\$&")}%`;
