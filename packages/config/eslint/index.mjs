// Shared ESLint rules for the whole repository.
// Every rule here is explained in docs/16-engineering-standards.md. Change the document and the rule together.
import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import prettier from "eslint-config-prettier";
import boundaries from "eslint-plugin-boundaries";
import checkFile from "eslint-plugin-check-file";
import { importX } from "eslint-plugin-import-x";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import security from "eslint-plugin-security";
import globals from "globals";
import tseslint from "typescript-eslint";

import { boundaryElements, boundaryPolicies } from "./boundaries.mjs";

const TS_FILES = ["**/*.ts", "**/*.tsx"];
const API_AND_DOMAIN = ["apps/api/src/**/*.ts", "packages/domain/src/**/*.ts"];
const TEST_FILES = ["**/*.test.ts", "**/*.test.tsx", "apps/api/test/**", "apps/web/e2e/**"];

/** Syntax banned everywhere. */
const bannedSyntax = [
  {
    selector: "TSEnumDeclaration",
    message: "Do not use enums. Use a union type or an `as const` object (docs/16, section 2).",
  },
  {
    selector: "TSModuleDeclaration[kind='namespace']",
    message: "Do not use namespaces. Use ES modules (docs/16, section 2).",
  },
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: "Never inject raw HTML. Render text; React escapes it (docs/16, section 7).",
  },
  {
    selector: "Property[key.name='dangerouslySetInnerHTML']",
    message: "Never inject raw HTML. Render text; React escapes it (docs/16, section 7).",
  },
];

/** Additional bans where business rules run: the clock and randomness must be injected. */
const bannedInBusinessCode = [
  ...bannedSyntax,
  {
    selector:
      "CallExpression[callee.property.name=/^(query|execute|unsafe)$/] > TemplateLiteral.arguments:first-child[expressions.length>0]",
    message: "Do not put values into SQL text. Pass them as parameters (docs/16, section 7).",
  },
  {
    selector:
      "CallExpression[callee.property.name=/^(query|execute|unsafe)$/] > BinaryExpression.arguments:first-child[operator='+']",
    message: "Do not build SQL by joining strings. Pass values as parameters (docs/16, section 7).",
  },
  {
    selector: "NewExpression[callee.name='Date']",
    message: "Do not read the system clock here. Use the clock module (docs/16, section 6).",
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: "Do not read the system clock here. Use the clock module (docs/16, section 6).",
  },
  {
    selector: "CallExpression[callee.object.name='Math'][callee.property.name='random']",
    message: "Do not use Math.random. Use node:crypto for tokens and IDs (docs/16, section 7).",
  },
  {
    selector: "CallExpression[callee.name=/^parse(Float|Int)$/]",
    message:
      "Money is bigint poisha. Convert with the domain helpers, not parseFloat/parseInt (docs/16, section 6).",
  },
];

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/coverage/**",
      "**/playwright-report/**",
      "**/test-results/**",
      "apps/api/drizzle/**",
      "apps/web/next-env.d.ts",
      "docs/**",
    ],
  },

  // ---- Base: all JavaScript and TypeScript ---------------------------------
  js.configs.recommended,
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
    languageOptions: { ecmaVersion: 2023, sourceType: "module", globals: { ...globals.node } },
    plugins: { "import-x": importX, security, "check-file": checkFile },
    rules: {
      // Modern syntax
      "no-var": "error",
      "prefer-const": "error",
      "object-shorthand": "error",
      "prefer-template": "error",
      "prefer-arrow-callback": "error",
      "prefer-object-spread": "error",
      "prefer-rest-params": "error",
      "prefer-spread": "error",
      eqeqeq: ["error", "always"],
      curly: ["error", "all"],

      // Simple code (warnings fail CI through --max-warnings 0)
      complexity: ["warn", 10],
      "max-depth": ["warn", 3],
      "max-params": ["warn", 4],
      "max-lines": ["warn", { max: 300, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["warn", { max: 60, skipBlankLines: true, skipComments: true }],
      "no-else-return": "error",
      "no-nested-ternary": "error",
      "no-param-reassign": "error",

      // Errors and logging
      "no-console": "error",
      "no-empty": ["error", { allowEmptyCatch: false }],

      // Secure coding
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
      "security/detect-eval-with-expression": "error",
      "security/detect-child-process": "error",
      "security/detect-non-literal-require": "error",
      "security/detect-unsafe-regex": "error",
      "security/detect-buffer-noassert": "error",
      "security/detect-new-buffer": "error",
      "security/detect-pseudoRandomBytes": "error",
      "security/detect-bidi-characters": "error",

      // Imports
      "import-x/no-duplicates": "error",
      "import-x/no-self-import": "error",
      "import-x/no-mutable-exports": "error",
      "import-x/first": "error",
      "import-x/newline-after-import": "error",
      "import-x/no-default-export": "error",
      "import-x/order": [
        "error",
        {
          groups: ["builtin", "external", "internal", "parent", "sibling", "index"],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],

      // Naming: kebab-case files
      "check-file/filename-naming-convention": [
        "error",
        { "**/*.{ts,tsx,mjs,js}": "KEBAB_CASE" },
        { ignoreMiddleExtensions: true },
      ],

      "no-restricted-syntax": ["error", ...bannedSyntax],
    },
  },

  // ---- TypeScript: type-aware strict rules ---------------------------------
  {
    files: TS_FILES,
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/require-await": "error",
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { fixStyle: "separate-type-imports" },
      ],
      "@typescript-eslint/consistent-type-definitions": ["error", "type"],
      "@typescript-eslint/explicit-module-boundary-types": "error",
      "@typescript-eslint/prefer-readonly": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": "allow-with-description", "ts-ignore": true, "ts-nocheck": true },
      ],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      "@typescript-eslint/naming-convention": [
        "error",
        { selector: "typeLike", format: ["PascalCase"] },
        {
          selector: "variable",
          format: ["camelCase", "UPPER_CASE", "PascalCase"],
          leadingUnderscore: "allow",
        },
        { selector: "function", format: ["camelCase", "PascalCase"] },
        { selector: "parameter", format: ["camelCase"], leadingUnderscore: "allow" },
        {
          selector: "variable",
          types: ["boolean"],
          format: ["PascalCase"],
          prefix: ["is", "has", "can", "should", "must", "did", "will"],
        },
      ],
    },
  },

  // ---- Architecture: module boundaries (ADR-0002) --------------------------
  {
    files: ["apps/*/src/**/*.{ts,tsx}", "packages/*/src/**/*.ts"],
    plugins: { boundaries },
    settings: {
      "boundaries/elements": boundaryElements,
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
          noWarnOnMultipleProjects: true,
          project: ["apps/*/tsconfig.json", "packages/*/tsconfig.json"],
        },
      },
    },
    rules: {
      "boundaries/dependencies": ["error", { default: "disallow", policies: boundaryPolicies }],
    },
  },

  // ---- Business code: clock, randomness and money conversions are injected --
  {
    files: API_AND_DOMAIN,
    ignores: ["apps/api/src/platform/clock/**"],
    rules: { "no-restricted-syntax": ["error", ...bannedInBusinessCode] },
  },

  // ---- Pure domain: no I/O of any kind --------------------------------------
  {
    files: ["packages/domain/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*", "fs", "path", "http", "https", "crypto", "os", "child_process"],
              message: "@bt/domain is pure: no Node.js APIs.",
            },
            {
              group: [
                "@nestjs/*",
                "drizzle-orm",
                "drizzle-orm/*",
                "pg",
                "next",
                "next/*",
                "react",
                "react-dom",
              ],
              message: "@bt/domain is pure: no frameworks, no database.",
            },
          ],
        },
      ],
      "no-restricted-globals": ["error", "fetch", "process", "setTimeout", "setInterval"],
    },
  },

  // ---- API: NestJS modules are classes that exist only to carry a decorator ----
  // A class with a decorator may be empty. An empty class without one is still refused.
  {
    files: ["apps/api/**/*.ts"],
    rules: {
      "@typescript-eslint/no-extraneous-class": ["error", { allowWithDecorator: true }],
    },
  },

  // ---- API: SQL must be parameterised ---------------------------------------
  {
    files: ["apps/api/src/**/*.ts"],
    rules: {
      "no-restricted-properties": [
        "error",
        {
          object: "sql",
          property: "raw",
          message: "Do not build SQL from strings. Use parameterised queries (docs/16, section 7).",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@bt/web", "@bt/web/*", "next", "next/*", "react", "react-dom"],
              message: "The API must not import web code.",
            },
          ],
        },
      ],
    },
  },

  // ---- Web: React, accessibility, Next.js -----------------------------------
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks, "jsx-a11y": jsxA11y, "@next/next": nextPlugin },
    settings: { next: { rootDir: "apps/web" } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@bt/api", "@bt/api/*", "@nestjs/*", "drizzle-orm", "drizzle-orm/*", "pg"],
              message: "The web app must not import API or database code.",
            },
          ],
        },
      ],
    },
  },

  // ---- Files where a framework requires a default export --------------------
  {
    files: [
      "**/*.config.{ts,mjs,js}",
      "apps/web/src/app/**/{page,layout,loading,error,not-found,template,default,global-error}.tsx",
      "apps/web/src/app/**/route.ts",
      "packages/config/eslint/**",
    ],
    rules: { "import-x/no-default-export": "off", "max-lines": "off" },
  },

  // ---- Tests: relax size limits ---------------------------------------------
  {
    files: TEST_FILES,
    rules: {
      "max-lines": "off",
      "max-lines-per-function": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
      "no-restricted-syntax": ["error", ...bannedSyntax],
    },
  },

  // ---- Plain JavaScript tooling: no type information -------------------------
  {
    files: ["**/*.{js,mjs,cjs}"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    files: ["tools/**/*.mjs"],
    rules: {
      "no-console": "off",
      complexity: "off",
      "max-lines-per-function": "off",
      "max-depth": "off",
      "security/detect-unsafe-regex": "off",
    },
  },

  // Formatting belongs to Prettier; this must stay last.
  prettier,
);
