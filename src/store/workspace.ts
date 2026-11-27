import { migrateCustomers } from "../domain/customers";
import { validateWorkspace } from "../domain/validation";
import { createEmptyWorkspace } from "../domain/workspace";
import type { DemoState } from "../domain/types";

export const WORKSPACE_STORAGE = "brother-telecom-workspace-v1";
export interface WorkspaceSnapshot {
  data: DemoState;
  userId: string | null;
}
type StorageAccess = Pick<Storage, "getItem" | "setItem">;

/** Parse, upgrade schema only, and validate; never add sample business activity. */
export function readWorkspaceSnapshot(raw: string): WorkspaceSnapshot {
  const parsed = JSON.parse(raw);
  const collections = [
    "suppliers",
    "brands",
    "models",
    "variants",
    "devices",
    "purchases",
    "sales",
    "payments",
    "events",
    "ledger",
    "returns",
    "adjustments",
    "audit",
    "users",
    "processed",
  ];
  if (
    parsed?.data?.version !== 1 ||
    !parsed.data.settings ||
    !collections.every((key) => Array.isArray(parsed.data[key]))
  )
    throw new Error("Unrecognized workspace data.");
  const data = migrateCustomers(parsed.data);
  validateWorkspace(data);
  return {
    data,
    userId: typeof parsed.userId === "string" ? parsed.userId : null,
  };
}

export function loadWorkspace(
  storage: StorageAccess,
): WorkspaceSnapshot & { storageError: string } {
  let retained: WorkspaceSnapshot | undefined;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = storage.getItem(WORKSPACE_STORAGE);
      const next = raw
        ? readWorkspaceSnapshot(raw)
        : { data: createEmptyWorkspace(), userId: null };
      // If a schema update cannot be persisted, retain the original snapshot in memory too.
      retained = raw ? { ...next, data: JSON.parse(raw).data } : next;
      // A newer snapshot from another tab takes precedence, even during first load.
      if (storage.getItem(WORKSPACE_STORAGE) !== raw) continue;
      if (
        !raw ||
        JSON.parse(raw).data.customerRevision !== next.data.customerRevision
      )
        storage.setItem(WORKSPACE_STORAGE, JSON.stringify(next));
      return { ...next, storageError: "" };
    }
    const latest = storage.getItem(WORKSPACE_STORAGE);
    if (latest) retained = readWorkspaceSnapshot(latest);
    throw new Error("Workspace changed while opening.");
  } catch {
    return {
      ...(retained ?? { data: createEmptyWorkspace(), userId: null }),
      storageError: retained
        ? "Workspace data could not be saved or changed while opening. Your existing records are unchanged. Reload to try again, or check browser storage."
        : "Saved workspace data could not be read. An empty workspace is shown. Existing saved data has not been replaced. Reload after browser storage becomes available.",
    };
  }
}
