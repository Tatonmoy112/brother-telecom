import { defineConfig } from "vitest/config";

// One runner for the whole repository. Each project is a test level from docs/10-test-strategy.md.
export default defineConfig({
  test: {
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      include: ["packages/*/src/**", "apps/api/src/**"],
      // Raised to 90% for packages/domain when its first rules land (docs/16, section 11).
      thresholds: {},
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
