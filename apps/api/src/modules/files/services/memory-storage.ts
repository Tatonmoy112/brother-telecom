import type { StoragePort } from "./storage.port.js";

/** Storage that lives in memory, for the tests: nothing leaves the process. */
export const createMemoryStorage = (): StoragePort & { readonly size: () => number } => {
  const objects = new Map<string, Buffer>();
  return {
    put: (key, bytes) => {
      // A copy: what the caller does with its buffer afterwards does not change what is stored.
      objects.set(key, Buffer.from(bytes));
      return Promise.resolve();
    },
    get: (key) => {
      const stored = objects.get(key);
      return Promise.resolve(stored === undefined ? undefined : Buffer.from(stored));
    },
    delete: (key) => {
      objects.delete(key);
      return Promise.resolve();
    },
    size: () => objects.size,
  };
};
