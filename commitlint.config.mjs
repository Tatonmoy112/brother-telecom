// Conventional commits (docs/16-engineering-standards.md, section 12).
export default {
  extends: ["@commitlint/config-conventional"],
  rules: {
    "type-enum": [
      2,
      "always",
      ["feat", "fix", "docs", "refactor", "perf", "test", "build", "ci", "chore", "revert"],
    ],
    "scope-enum": [
      1,
      "always",
      [
        "api",
        "web",
        "domain",
        "contracts",
        "config",
        "infra",
        "docs",
        "deps",
        "iam",
        "settings",
        "catalog",
        "parties",
        "inventory",
        "purchasing",
        "sales",
        "payments",
        "reporting",
        "imports",
        "audit",
        "files",
      ],
    ],
    "subject-case": [2, "never", ["start-case", "pascal-case", "upper-case"]],
    "header-max-length": [2, "always", 100],
  },
};
