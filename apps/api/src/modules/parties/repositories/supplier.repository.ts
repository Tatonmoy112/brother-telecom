import type { SupplierExportQuery, SupplierListQuery, SupplierLookupQuery } from "@bt/contracts";
import { normalizeMobile } from "@bt/domain";
import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { suppliers } from "../../../platform/db/schema/index.js";
import { searchPattern } from "../../../platform/db/search-pattern.js";

// What the parties module reads and writes of suppliers (docs/08-lld.md §5). Every function takes
// the transaction it runs in.

const RECORD = {
  id: suppliers.id,
  code: suppliers.code,
  name: suppliers.name,
  contactPerson: suppliers.contactPerson,
  phone: suppliers.phone,
  address: suppliers.address,
  notes: suppliers.notes,
  isActive: suppliers.isActive,
  version: suppliers.version,
};

export type SupplierRecord = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly contactPerson: string;
  readonly phone: string;
  readonly address: string;
  readonly notes: string;
  readonly isActive: boolean;
  readonly version: number;
};

/** Names in the order a person expects, whatever their letter case. */
const NAME_ORDER = sql`lower(btrim(${suppliers.name}))`;

/** The fewest digits of a typed mobile worth searching for in its stored form. */
const MOBILE_SEARCH_MIN_DIGITS = 3;

/**
 * The search text as part of a stored mobile, when it is one: `+880 1712-34` is searched as
 * `0171234`. `undefined` for text that is not digits once the separators are gone, or too short.
 */
const mobilePatternOf = (text: string | undefined): string | undefined => {
  const digits = normalizeMobile(text ?? "");
  return /^\d+$/.test(digits) && digits.length >= MOBILE_SEARCH_MIN_DIGITS
    ? searchPattern(digits)
    : undefined;
};

/** Suppliers whose name, mobile or address holds the search text (SRS FR-SUP-002). */
const matchingText = (text: string | undefined): SQL | undefined => {
  const pattern = searchPattern(text);
  if (pattern === undefined) {
    return undefined;
  }
  const asMobile = mobilePatternOf(text);
  return or(
    ilike(suppliers.name, pattern),
    ilike(suppliers.phone, pattern),
    ilike(suppliers.address, pattern),
    asMobile === undefined ? undefined : ilike(suppliers.phone, asMobile),
  );
};

/** Which suppliers, and in which order. */
type Selection = { readonly matching: SQL | undefined; readonly order: readonly SQL[] };

/** Which rows of a selection: a page of a list, or a batch of an export. */
type Slice = { readonly offset: number; readonly limit: number };

type Paging = { readonly page: number; readonly pageSize: number };

export type SupplierPage = { readonly rows: SupplierRecord[]; readonly total: number };

// The ID ends every order, so two suppliers never change places between two reads.
const sliceOf = (tx: Tx, { matching, order }: Selection, slice: Slice): Promise<SupplierRecord[]> =>
  tx
    .select(RECORD)
    .from(suppliers)
    .where(matching)
    .orderBy(...order, asc(suppliers.id))
    .limit(slice.limit)
    .offset(slice.offset);

const countOf = async (tx: Tx, { matching }: Selection): Promise<number> => {
  const [count] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(suppliers)
    .where(matching);
  return count?.total ?? 0;
};

const pageOf = async (tx: Tx, selection: Selection, paging: Paging): Promise<SupplierPage> => ({
  rows: await sliceOf(tx, selection, {
    offset: (paging.page - 1) * paging.pageSize,
    limit: paging.pageSize,
  }),
  total: await countOf(tx, selection),
});

/** The suppliers a list or an export asks for: its search, its status and its sort. */
const selectionOf = (query: SupplierExportQuery): Selection => {
  const direction = query.sort?.descending === true ? desc : asc;
  return {
    matching: and(
      query.status === undefined ? undefined : eq(suppliers.isActive, query.status === "active"),
      matchingText(query.q),
    ),
    // A code is `SUP-` and a number of six digits or more: the shorter code is the earlier one.
    order:
      query.sort?.key === "code"
        ? [direction(sql`length(${suppliers.code})`), direction(suppliers.code)]
        : [direction(NAME_ORDER)],
  };
};

/** One page of suppliers of the status asked for, and how many match in all. */
export const listSuppliers = (tx: Tx, query: SupplierListQuery): Promise<SupplierPage> =>
  pageOf(tx, selectionOf(query), query);

/** How many suppliers an export of the list would hold. */
export const countSuppliers = (tx: Tx, query: SupplierExportQuery): Promise<number> =>
  countOf(tx, selectionOf(query));

/** One batch of the list for an export: the list's own filter and order, so the two agree. */
export const findSuppliers = (
  tx: Tx,
  query: SupplierExportQuery,
  slice: Slice,
): Promise<SupplierRecord[]> => sliceOf(tx, selectionOf(query), slice);

/** One page of the active suppliers, for the purchase form. */
export const listActiveSuppliers = (tx: Tx, query: SupplierLookupQuery): Promise<SupplierPage> =>
  pageOf(
    tx,
    {
      matching: and(eq(suppliers.isActive, true), matchingText(query.q)),
      order: [(query.sort?.descending === true ? desc : asc)(NAME_ORDER)],
    },
    query,
  );

export const findSupplier = async (tx: Tx, id: string): Promise<SupplierRecord | undefined> => {
  const [row] = await tx.select(RECORD).from(suppliers).where(eq(suppliers.id, id));
  return row;
};

/** The fields of a supplier that a create sets and an edit can change. */
type SupplierValues = {
  readonly name: string;
  readonly contactPerson: string;
  readonly phone: string;
  readonly address: string;
  readonly notes: string;
};

type NewSupplier = SupplierValues & {
  readonly id: string;
  readonly code: string;
  readonly actorId: string;
};

/**
 * A new, active supplier. A mobile another supplier has is refused by `suppliers_phone_uq`, and
 * a name another has by `suppliers_name_uq`.
 */
export const insertSupplier = async (tx: Tx, supplier: NewSupplier): Promise<void> => {
  await tx.insert(suppliers).values({
    id: supplier.id,
    code: supplier.code,
    name: supplier.name,
    contactPerson: supplier.contactPerson,
    phone: supplier.phone,
    address: supplier.address,
    notes: supplier.notes,
    createdBy: supplier.actorId,
    updatedBy: supplier.actorId,
  });
};

type SupplierEdit = SupplierValues & {
  readonly id: string;
  /** The version the edit was made against. */
  readonly version: number;
  readonly isActive: boolean;
  readonly actorId: string;
  readonly now: Date;
};

/** Writes an edit, if the supplier still has the version it was made against. */
export const updateSupplier = async (tx: Tx, edit: SupplierEdit): Promise<boolean> => {
  const updated = await tx
    .update(suppliers)
    .set({
      name: edit.name,
      contactPerson: edit.contactPerson,
      phone: edit.phone,
      address: edit.address,
      notes: edit.notes,
      isActive: edit.isActive,
      version: sql`${suppliers.version} + 1`,
      updatedAt: edit.now,
      updatedBy: edit.actorId,
    })
    .where(and(eq(suppliers.id, edit.id), eq(suppliers.version, edit.version)))
    .returning({ id: suppliers.id });
  return updated.length === 1;
};
