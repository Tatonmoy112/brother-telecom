import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

// One runner for the whole repository. Each project is a test level from docs/10-test-strategy.md.
export default defineConfig({
  test: {
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**/*.ts", "apps/api/src/**/*.ts"],
      exclude: ["**/*.test.ts"],
      // The pure rules are where a mistake costs money: they stay almost fully covered (docs/16, section 11).
      thresholds: {
        "packages/domain/src/**": { statements: 90, branches: 90, functions: 90, lines: 90 },
        "packages/contracts/src/**": { statements: 90, branches: 90, functions: 90, lines: 90 },
      },
    },
    projects: [
      {
        test: {
          name: "domain",
          root: "packages/domain",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "contracts",
          root: "packages/contracts",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "api-unit",
          root: "apps/api",
          include: ["src/**/*.test.ts"],
          environment: "node",
        },
      },
      {
        test: {
          name: "api-integration",
          root: "apps/api",
          include: ["test/**/*.test.ts"],
          environment: "node",
          // Creates a throwaway database on a real PostgreSQL, migrates it, and drops it afterwards.
          globalSetup: [
            fileURLToPath(new URL("./apps/api/test/support/global-setup.ts", import.meta.url)),
          ],
          testTimeout: 30_000,
          hookTimeout: 120_000,
        },
      },
      {
        test: {
          name: "web-unit",
          root: "apps/web",
          include: ["src/**/*.test.{ts,tsx}"],
          environment: "node",
        },
      },
    ],
  },
});
