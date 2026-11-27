import { CUSTOMER_REVISION, migrateCustomers } from "../domain/customers";
import { validateWorkspace } from "../domain/seed-expansion";
import { createSeed } from "../domain/seed";
import { enrichSeed, SEED_REVISION } from "../domain/seed-expansion";
import type { DemoState } from "../domain/types";

export const WORKSPACE_STORAGE = "brother-telecom-demo-v1";
export interface WorkspaceSnapshot {
  data: DemoState;
  userId: string | null;
}
type StorageAccess = Pick<Storage, "getItem" | "setItem">;

function parseSnapshot(raw: string): WorkspaceSnapshot {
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
    parsed.data?.version !== 1 ||
    !parsed.data.settings ||
    !collections.every((key) => Array.isArray(parsed.data[key]))
  )
    throw new Error("Unrecognized workspace data.");
  return {
    ...parsed,
    userId: typeof parsed.userId === "string" ? parsed.userId : null,
  };
}

/** A failed enrichment must never fall through to replacing a valid workspace. */
export function loadWorkspace(
  storage: StorageAccess,
): WorkspaceSnapshot & { storageError: string } {
  let retained: WorkspaceSnapshot | undefined;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = storage.getItem(WORKSPACE_STORAGE);
      if (!raw) {
        const fresh: WorkspaceSnapshot = { data: createSeed(), userId: null };
        retained = fresh;
        if (storage.getItem(WORKSPACE_STORAGE) !== raw) continue;
        storage.setItem(WORKSPACE_STORAGE, JSON.stringify(fresh));
        return { ...fresh, storageError: "" };
      }
      retained = parseSnapshot(raw);
      if (
        (retained.data.seedRevision ?? 1) >= SEED_REVISION &&
        (retained.data.customerRevision ?? 0) >= CUSTOMER_REVISION
      )
        return { ...retained, storageError: "" };
      const expanded = {
        ...retained,
        data: migrateCustomers(enrichSeed(retained.data)),
      };
      validateWorkspace(expanded.data);
      // Retain changes committed by another tab while the activity pack was generated.
      if (storage.getItem(WORKSPACE_STORAGE) !== raw) continue;
      storage.setItem(WORKSPACE_STORAGE, JSON.stringify(expanded));
      return { ...expanded, storageError: "" };
    }
    const latest = storage.getItem(WORKSPACE_STORAGE);
    if (latest) retained = parseSnapshot(latest);
    throw new Error(
      "Workspace changed while additional records were being prepared.",
    );
  } catch {
    if (retained)
      return {
        ...retained,
        storageError:
          "Additional workspace records could not be saved. Your existing records are unchanged. Reload to try again, or free browser storage if it is full.",
      };
    return {
      data: createSeed(),
      userId: null,
      storageError:
        "Saved workspace data could not be read. Starting records are loaded. Changes can only be saved when browser storage is available.",
    };
  }
}
