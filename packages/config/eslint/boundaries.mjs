// Module boundaries from docs/adr/0002-nestjs-module-boundaries.md and docs/05-architecture.md B.3.
// "from" may import "allow". Anything not listed is an error.

/** Which API modules each API module may import. Every module may also import `iam` and `audit`. */
const apiModuleGraph = {
  sales: ["inventory", "payments", "parties", "catalog", "settings"],
  purchasing: ["inventory", "payments", "parties", "catalog"],
  imports: ["inventory", "parties", "catalog", "files"],
  inventory: ["catalog"],
  payments: [],
  parties: [],
  catalog: ["files"],
  // `catalog`: the lookups join the values used on variants to the suggestion lists (FR-CAT-007).
  settings: ["files", "catalog"],
  reporting: [],
  files: [],
  audit: [],
  iam: [],
};
const everyModuleMayUse = ["iam", "audit"];

export const boundaryElements = [
  { type: "domain", pattern: "packages/domain/src" },
  { type: "contracts", pattern: "packages/contracts/src" },
  { type: "api-platform", pattern: "apps/api/src/platform/*", capture: ["name"] },
  { type: "api-module", pattern: "apps/api/src/modules/*", capture: ["name"] },
  { type: "api-worker", pattern: "apps/api/src/worker" },
  { type: "web-feature", pattern: "apps/web/src/features/*", capture: ["name"] },
  { type: "web-app", pattern: "apps/web/src/app" },
  { type: "web-shared", pattern: "apps/web/src/{components,lib,styles}" },
  // Entry files directly under apps/api/src (main.ts, app.module.ts). Listed last: more specific folders win.
  { type: "api-root", pattern: "apps/api/src" },
];

const shared = ["domain", "contracts"];
const to = (types) => ({ to: { element: { types } } });
const toModules = (names) => ({
  to: { element: { type: "api-module", captured: names.map((name) => ({ name })) } },
});
const sameName = (type) => ({
  to: { element: { type, captured: { name: "{{ from.element.captured.name }}" } } },
});

export const boundaryPolicies = [
  // Shared packages
  { from: { element: { type: "domain" } }, allow: to(["domain"]) },
  { from: { element: { type: "contracts" } }, allow: to(["domain", "contracts"]) },

  // API
  { from: { element: { type: "api-platform" } }, allow: to([...shared, "api-platform"]) },
  { from: { element: { type: "api-module" } }, allow: to([...shared, "api-platform"]) },
  {
    from: { element: { type: "api-worker" } },
    allow: to([...shared, "api-platform", "api-module", "api-worker"]),
  },
  {
    from: { element: { type: "api-root" } },
    allow: to([...shared, "api-platform", "api-module", "api-worker", "api-root"]),
  },
  // A module may import its own files
  { from: { element: { type: "api-module" } }, allow: sameName("api-module") },
  ...Object.entries(apiModuleGraph).map(([name, allowed]) => ({
    from: { element: { type: "api-module", captured: { name } } },
    allow: toModules(
      [...new Set([...allowed, ...everyModuleMayUse])].filter((other) => other !== name),
    ),
  })),

  // Web
  { from: { element: { type: "web-shared" } }, allow: to([...shared, "web-shared"]) },
  { from: { element: { type: "web-feature" } }, allow: to([...shared, "web-shared"]) },
  { from: { element: { type: "web-feature" } }, allow: sameName("web-feature") },
  {
    from: { element: { type: "web-app" } },
    allow: to([...shared, "web-shared", "web-feature", "web-app"]),
  },
];
