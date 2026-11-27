export const UI_PREFERENCES_STORAGE = "brother-telecom-ui-preferences-v1";
export interface UiPreferences {
  version: 1;
  accounts: Record<string, Record<string, string[]>>;
  defaultsApplied?: Record<string, Record<string, number>>;
}
export const emptyUiPreferences = (): UiPreferences => ({
  version: 1,
  accounts: {},
});
export function readUiPreferences(raw: string | null): UiPreferences {
  try {
    const parsed = JSON.parse(raw ?? "null");
    if (
      parsed?.version !== 1 ||
      !parsed.accounts ||
      typeof parsed.accounts !== "object" ||
      Array.isArray(parsed.accounts)
    )
      return emptyUiPreferences();
    const accounts: UiPreferences["accounts"] = {};
    for (const [account, groups] of Object.entries(parsed.accounts)) {
      if (!groups || typeof groups !== "object" || Array.isArray(groups))
        continue;
      const clean = Object.fromEntries(
        Object.entries(groups)
          .filter(
            ([, ids]) =>
              Array.isArray(ids) && ids.every((id) => typeof id === "string"),
          )
          .map(([group, ids]) => [group, [...new Set(ids as string[])]]),
      );
      Object.defineProperty(accounts, account, {
        value: clean,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    const defaultsApplied = Object.fromEntries(
      Object.entries(parsed.defaultsApplied ?? {}).flatMap(
        ([account, groups]) =>
          groups && typeof groups === "object" && !Array.isArray(groups)
            ? [
                [
                  account,
                  Object.fromEntries(
                    Object.entries(groups).filter(
                      ([, revision]) =>
                        typeof revision === "number" &&
                        Number.isSafeInteger(revision) &&
                        revision > 0,
                    ),
                  ),
                ],
              ]
            : [],
      ),
    );
    return {
      version: 1,
      accounts,
      ...(Object.keys(defaultsApplied).length ? { defaultsApplied } : {}),
    };
  } catch {
    return emptyUiPreferences();
  }
}
export function hiddenSections(
  preferences: UiPreferences,
  account: string,
  group: string,
): string[] {
  return Object.hasOwn(preferences.accounts, account) &&
    Object.hasOwn(preferences.accounts[account], group)
    ? preferences.accounts[account][group]
    : [];
}
export function updateHiddenSections(
  preferences: UiPreferences,
  account: string,
  group: string,
  hidden: string[],
): UiPreferences {
  return {
    ...preferences,
    accounts: {
      ...preferences.accounts,
      [account]: {
        ...(Object.hasOwn(preferences.accounts, account)
          ? preferences.accounts[account]
          : {}),
        [group]: [...new Set(hidden)],
      },
    },
  };
}
export interface SectionDefaults {
  revision: number;
  hiddenIds: string[];
}
export const inventoryDefaults: SectionDefaults = {
  revision: 1,
  hiddenIds: ["stock-overview", "stock-verification", "adjustments"],
};
export function applySectionDefaults(
  preferences: UiPreferences,
  account: string,
  group: string,
  defaults: SectionDefaults,
): UiPreferences {
  if (
    !account ||
    (preferences.defaultsApplied?.[account]?.[group] ?? 0) >= defaults.revision
  )
    return preferences;
  const next = updateHiddenSections(
    preferences,
    account,
    group,
    defaults.hiddenIds,
  );
  return {
    ...next,
    defaultsApplied: {
      ...preferences.defaultsApplied,
      [account]: {
        ...preferences.defaultsApplied?.[account],
        [group]: defaults.revision,
      },
    },
  };
}
export interface SectionItem {
  id: string;
  label: string;
  href?: string;
}
export const sectionKey = (label: string) =>
  label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
export const sectionItems = (labels: string[]): SectionItem[] =>
  labels.map((label) => ({ id: sectionKey(label), label }));
export function visibleSections(
  items: SectionItem[],
  hidden: string[],
  active: string,
) {
  return items.filter(
    (item) =>
      item.id === active || item.label === active || !hidden.includes(item.id),
  );
}

/** IDs remain stable when display labels change. */
export const sectionGroups = {
  products: [
    { id: "product-models", label: "Product models" },
    { id: "brands", label: "Brands" },
    { id: "variants", label: "Variants" },
  ],
  inventory: [
    { id: "stock-overview", label: "Stock overview" },
    { id: "all-devices", label: "All devices" },
    { id: "stock-verification", label: "Stock verification" },
    { id: "adjustments", label: "Adjustments" },
  ],
  suppliers: [
    { id: "overview", label: "Overview" },
    { id: "purchases", label: "Purchases" },
    { id: "ledger", label: "Ledger" },
    { id: "payments", label: "Payments" },
    { id: "devices", label: "Devices" },
  ],
  customers: [
    { id: "overview", label: "Overview" },
    { id: "sales", label: "Sales" },
    { id: "ledger", label: "Ledger" },
    { id: "payments", label: "Payments" },
  ],
  settings: [
    { id: "business-details", label: "Business details" },
    { id: "invoice-payments", label: "Invoice & payments" },
    { id: "inventory-attributes", label: "Inventory & attributes" },
    { id: "users-permissions", label: "Users & permissions" },
    { id: "audit-history", label: "Audit history" },
    { id: "workspace-data", label: "Workspace data" },
  ],
} satisfies Record<string, SectionItem[]>;
