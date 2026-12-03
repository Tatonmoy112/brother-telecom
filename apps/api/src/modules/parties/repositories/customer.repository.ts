import type { CustomerListQuery } from "@bt/contracts";
import { and, asc, desc, eq, sql } from "drizzle-orm";

import type { Tx } from "../../../platform/db/database.js";
import { customers } from "../../../platform/db/schema/index.js";

import { matchingParty } from "./party-search.js";

// What the parties module reads and writes of customers (docs/08-lld.md §5). Every function takes
// the transaction it runs in.

const RECORD = {
  id: customers.id,
  code: customers.code,
  name: customers.name,
  phone: customers.phone,
  email: customers.email,
  address: customers.address,
  notes: customers.notes,
  isActive: customers.isActive,
  version: customers.version,
  redactedAt: customers.redactedAt,
};

export type CustomerRecord = {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly phone: string;
  readonly email: string | null;
  /** Empty only when the customer is redacted. */
  readonly address: string;
  readonly notes: string;
  readonly isActive: boolean;
  readonly version: number;
  /** When the Owner redacted the record (SRS FR-CUS-005); `null` for every other customer. */
  readonly redactedAt: Date | null;
};

/** Names in the order a person expects, whatever their letter case. */
const NAME_ORDER = sql`lower(btrim(${customers.name}))`;

export type CustomerPage = { readonly rows: CustomerRecord[]; readonly total: number };

/** One page of customers of the status asked for, and how many match in all. */
export const listCustomers = async (tx: Tx, query: CustomerListQuery): Promise<CustomerPage> => {
  const direction = query.sort?.descending === true ? desc : asc;
  const matching = and(
    query.status === undefined ? undefined : eq(customers.isActive, query.status === "active"),
    matchingParty(customers, query.q),
  );
  const rows = await tx
    .select(RECORD)
    .from(customers)
    .where(matching)
    .orderBy(
      // A code is `CUS-` and a number of six digits or more: the shorter code is the earlier one.
      ...(query.sort?.key === "code"
        ? [direction(sql`length(${customers.code})`), direction(customers.code)]
        : [direction(NAME_ORDER)]),
      // Names repeat, so the ID ends the order: two customers never change places between pages.
      asc(customers.id),
    )
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [count] = await tx
    .select({ total: sql<number>`count(*)::int` })
    .from(customers)
    .where(matching);
  return { rows, total: count?.total ?? 0 };
};

export const findCustomer = async (tx: Tx, id: string): Promise<CustomerRecord | undefined> => {
  const [row] = await tx.select(RECORD).from(customers).where(eq(customers.id, id));
  return row;
};

/** The fields of a customer that a create sets and an edit can change. */
type CustomerValues = {
  readonly name: string;
  readonly phone: string;
  readonly email: string | null;
  readonly address: string;
  readonly notes: string;
};

type NewCustomer = CustomerValues & {
  readonly id: string;
  readonly code: string;
  readonly actorId: string;
};

/** A new, active customer. A mobile another customer has is refused by `customers_phone_uq`. */
export const insertCustomer = async (tx: Tx, customer: NewCustomer): Promise<void> => {
  await tx.insert(customers).values({
    id: customer.id,
    code: customer.code,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    address: customer.address,
    notes: customer.notes,
    createdBy: customer.actorId,
    updatedBy: customer.actorId,
  });
};

type CustomerEdit = CustomerValues & {
  readonly id: string;
  /** The version the edit was made against. */
  readonly version: number;
  readonly isActive: boolean;
  readonly actorId: string;
  readonly now: Date;
};

/**
 * Writes an edit, if the customer still has the version it was made against. An edited customer
 * is never redacted: for a redacted one the edit is the restoring (SRS FR-CUS-006), and the two
 * columns of the redaction are cleared with it.
 */
export const updateCustomer = async (tx: Tx, edit: CustomerEdit): Promise<boolean> => {
  const updated = await tx
    .update(customers)
    .set({
      name: edit.name,
      phone: edit.phone,
      email: edit.email,
      address: edit.address,
      notes: edit.notes,
      isActive: edit.isActive,
      redactedAt: null,
      redactionReason: null,
      version: sql`${customers.version} + 1`,
      updatedAt: edit.now,
      updatedBy: edit.actorId,
    })
    .where(and(eq(customers.id, edit.id), eq(customers.version, edit.version)))
    .returning({ id: customers.id });
  return updated.length === 1;
};

type Redaction = {
  readonly id: string;
  /** The version the redaction was asked against. */
  readonly version: number;
  readonly reason: string;
  readonly actorId: string;
  readonly now: Date;
};

/**
 * Redacts a customer in one statement (docs/08-lld.md §5; SRS FR-CUS-005), if it still has the
 * version the redaction was asked against: the address, the email and the notes are cleared and
 * the customer is switched off. The name, the mobile and the code stay.
 */
export const redactCustomer = async (tx: Tx, redaction: Redaction): Promise<boolean> => {
  const updated = await tx
    .update(customers)
    .set({
      address: "",
      email: null,
      notes: "",
      isActive: false,
      redactedAt: redaction.now,
      redactionReason: redaction.reason,
      version: sql`${customers.version} + 1`,
      updatedAt: redaction.now,
      updatedBy: redaction.actorId,
    })
    .where(and(eq(customers.id, redaction.id), eq(customers.version, redaction.version)))
    .returning({ id: customers.id });
  return updated.length === 1;
};
