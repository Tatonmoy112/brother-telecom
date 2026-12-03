// What an edit of the settings changes, as plain functions. Nothing here reads or writes anything.

/** The fields that differ, as they were and as they are to be: what an audit entry records. */
export type Change<T> = { readonly before: Partial<T>; readonly after: Partial<T> };

/** What a request asks for: any of the fields, and a field it does not name may be undefined. */
type Wanted<T> = { readonly [Key in keyof T]?: T[Key] | undefined };

/** Two values of the settings are the same when they are written the same: numbers, texts, lists. */
const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/**
 * Compares what a request asks for with what is stored. A field the request does not name is
 * left alone; a field it names with the value already stored is no change.
 */
export const changeOf = <T extends object>(current: T, wanted: Wanted<T>): Change<T> => {
  const before: Partial<T> = {};
  const after: Partial<T> = {};
  for (const key of Object.keys(wanted) as (keyof T)[]) {
    const value = wanted[key];
    if (value !== undefined && !isSame(current[key], value)) {
      before[key] = current[key];
      after[key] = value;
    }
  }
  return { before, after };
};

/** True when nothing differs. */
export const isUnchanged = (change: Change<object>): boolean =>
  Object.keys(change.after).length === 0;
