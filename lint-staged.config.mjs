// Runs on staged files before every commit (.husky/pre-commit).
export default {
  "*.{ts,tsx,mjs,js}": ["eslint --fix --max-warnings 0 --no-warn-ignored", "prettier --write"],
  "*.{json,yml,yaml,css}": ["prettier --write"],
  "!(docs)/**/*.md": ["prettier --write"],
};
