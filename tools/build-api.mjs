// Builds the API into apps/api/dist: main.js (the server and the worker), migrate.js (the release
// step that applies migrations) and reconcile.js (the integrity check, run by hand) and bootstrap-owner.js (creates the
// first Owner, once). Node.js runs each directly.
//
// Third-party packages stay outside the file and are loaded from node_modules at run time. The
// workspace's own packages (@bt/domain, @bt/contracts) are TypeScript sources, so they are compiled
// into the file. NestJS decorators are compiled as the tsconfig says; every dependency is injected
// by an explicit token, so no decorator metadata is needed (docs/17-tech-stack.md §3).
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const fromRoot = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const WORKSPACE_PACKAGES = {
  "@bt/domain": fromRoot("packages/domain/src/index.ts"),
  "@bt/contracts": fromRoot("packages/contracts/src/index.ts"),
};

/** Everything imported by a package name is external, except the workspace's own packages. */
const externalPackages = {
  name: "external-packages",
  setup(builder) {
    builder.onResolve({ filter: /^[^./]/ }, ({ path }) => {
      if (Object.hasOwn(WORKSPACE_PACKAGES, path)) {
        return { path: WORKSPACE_PACKAGES[path] };
      }
      // An absolute path on Windows starts with a drive letter, not with a package name.
      return /^[A-Za-z]:[\\/]/.test(path) ? undefined : { path, external: true };
    });
  },
};

await build({
  entryPoints: ["main", "migrate", "reconcile", "bootstrap-owner", "recover-owner"].map((entry) =>
    fromRoot(`apps/api/src/${entry}.ts`),
  ),
  outdir: fromRoot("apps/api/dist"),
  tsconfig: fromRoot("apps/api/tsconfig.json"),
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: true,
  // Class and function names appear in logged stacks; keep them readable.
  keepNames: true,
  plugins: [externalPackages],
  logLevel: "warning",
});
