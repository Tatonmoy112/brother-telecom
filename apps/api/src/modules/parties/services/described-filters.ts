/** What the list of suppliers and the list of customers can be narrowed and ordered by. */
type ExportQuery = {
  readonly q?: string | undefined;
  readonly status?: string | undefined;
  readonly sort?: { readonly key: string; readonly descending: boolean } | undefined;
};

/**
 * The filters of an export as its audit entry keeps them (docs/08-lld.md §7): only those that
 * were given, and the sort as it was written in the request. An empty search is no filter.
 */
export const describedFilters = (query: ExportQuery): Record<string, string> => {
  const sort =
    query.sort === undefined ? undefined : `${query.sort.descending ? "-" : ""}${query.sort.key}`;
  const given = { q: query.q === "" ? undefined : query.q, status: query.status, sort };
  return Object.fromEntries(
    Object.entries(given).filter((pair): pair is [string, string] => pair[1] !== undefined),
  );
};
