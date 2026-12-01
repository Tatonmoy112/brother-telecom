// Cross-reference check for docs/: every referenced ID must be defined somewhere, links must resolve.
import fs from "node:fs";
import path from "node:path";

const root = process.argv[2] ?? "docs";
let failed = false;
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) {
      if (f !== "legacy") walk(p);
    } else if (f.endsWith(".md")) files.push(p);
  }
})(root);

const idRe =
  /\b(?:BG-\d{2}|BR-[A-Z]+-\d{2}|UC-\d{2}|SCR-[A-Z]+-\d{2}|FR-[A-Z]+-\d{3}|NFR-[A-Z]+-\d{2}|API-[A-Z]+-\d{2}|TC-[A-Z]+-\d{2}|Q-\d{2}|C-\d{2}|ADR-\d{4}|R-\d{2}|D-\d{2})\b/g;
const defined = new Map();
const refs = [];
const texts = {};
for (const f of files) {
  const rel = path.relative(root, f).replace(/\\/g, "/");
  const text = fs.readFileSync(f, "utf8");
  texts[rel] = text;
  const adr = rel.match(/^adr\/(\d{4})-/);
  if (adr) defined.set(`ADR-${adr[1]}`, rel);
  text.split(/\r?\n/).forEach((line, i) => {
    const first = line.match(/^\|\s*\*{0,2}([A-Z]+-[A-Z0-9-]*\d+)\*{0,2}\s*\|/);
    if (first && first[1].match(idRe)) {
      if (
        defined.has(first[1]) &&
        defined.get(first[1]) !== rel &&
        !/^(15-|14a-|reviews\/|adr\/README)/.test(rel)
      ) {
        // The same ID in the first column of two documents is a duplicate definition,
        // except contradiction IDs (C-nn), which other documents list in their own tables.
        if (!first[1].startsWith("C-")) {
          failed = true;
          console.log(`DUPLICATE DEF ${first[1]}: ${defined.get(first[1])} and ${rel}`);
        }
      }
      if (!defined.has(first[1])) defined.set(first[1], rel);
    }
    // expand ranges like FR-SAL-001 to 018 and lists like ", 012"
    const expanded = line.replace(/\b((?:[A-Z]+-)+)(\d+) to (\d+)\b/g, (m, pre, a, b) => {
      const out = [];
      for (let n = +a; n <= +b; n++) out.push(pre + String(n).padStart(a.length, "0"));
      return out.join(" ");
    });
    for (const m of expanded.matchAll(idRe)) refs.push({ id: m[0], rel, line: i + 1 });
  });
}
const missing = {};
for (const r of refs)
  if (!defined.has(r.id)) (missing[r.id] ||= new Set()).add(`${r.rel}:${r.line}`);
const keys = Object.keys(missing).sort();
console.log("defined:", defined.size, "references:", refs.length, "undefined IDs:", keys.length);
for (const k of keys) console.log("  ", k, [...missing[k]].slice(0, 3).join(", "));

// markdown links
let badLinks = 0;
for (const [rel, text] of Object.entries(texts)) {
  for (const m of text.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g)) {
    if (/^https?:/.test(m[1])) continue;
    const target = path.join(root, path.dirname(rel), m[1]);
    if (!fs.existsSync(target)) {
      badLinks++;
      console.log("BROKEN LINK", rel, "->", m[1]);
    }
  }
}
console.log("broken links:", badLinks);
if (keys.length > 0 || badLinks > 0) failed = true;

// Orphans: every requirement, endpoint and test case must appear in the traceability matrix (document 15),
// and every table of document 06 in the delivery plan (document 13). "FR-X-001 to 004, 007" counts for all five.
const expandIds = (text) =>
  text.replace(
    /\b((?:FR|API|TC)-[A-Z]+-)(\d+)((?:(?: to |, )\d+\b(?!-))*)/g,
    (m, pre, first, rest) => {
      const ids = [first];
      let last = +first;
      for (const [, sep, num] of rest.matchAll(/( to |, )(\d+)/g)) {
        if (sep === " to ") for (let n = last + 1; n <= +num; n++) ids.push(String(n));
        else ids.push(num);
        last = +num;
      }
      return ids.map((n) => pre + n.padStart(first.length, "0")).join(" ");
    },
  );
const definedIn = (rel, re) => [...new Set([...(texts[rel] ?? "").matchAll(re)].map((m) => m[1]))];
const matrix = expandIds(texts["15-traceability-matrix.md"] ?? "");
const orphans = [
  ...definedIn("03-srs.md", /^\| (FR-[A-Z]+-\d{3}) \|/gm),
  ...definedIn("07-api-specification.md", /^\| (API-[A-Z]+-\d{2}) \| `/gm),
  ...definedIn("10-test-strategy.md", /^\| (TC-[A-Z]+-\d{2}) \|/gm),
].filter((id) => !new RegExp(`\\b${id}\\b`).test(matrix));
const plan = texts["13-delivery-plan.md"] ?? "";
const homeless = definedIn("06-database-design.md", /\*\*TBL-([a-z_]+)\*\*/g).filter(
  (t) => !plan.includes(`\`${t}\``),
);
console.log("not in the traceability matrix:", orphans.length, orphans.join(" "));
console.log("tables in no milestone:", homeless.length, homeless.join(" "));
if (orphans.length > 0 || homeless.length > 0) failed = true;

// The error catalogue in code and the table in SRS §15 must be the same list: code, status and message.
const cataloguePath = "packages/contracts/src/errors/error-catalogue.ts";
if (fs.existsSync(cataloguePath)) {
  const srsText = texts["03-srs.md"] ?? "";
  const section = srsText.slice(
    srsText.indexOf("## 15. Error catalogue"),
    srsText.indexOf("## 16."),
  );
  const inSrs = new Map(
    [...section.matchAll(/^\| `([A-Z_]+)` \| (\d{3}) \| (.*) \|$/gm)].map(
      ([, code, status, message]) => [code, `${status} ${message}`],
    ),
  );
  // Prettier writes a message in single quotes when it contains double quotes; read both forms.
  const unquote = (literal) =>
    literal.startsWith('"') ? JSON.parse(literal) : literal.slice(1, -1).replaceAll("\\'", "'");
  const entry =
    /^\s*([A-Z_]+):\s*\{\s*status:\s*(\d{3}),\s*message:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'),?\s*\},/gm;
  const inCode = new Map(
    [...fs.readFileSync(cataloguePath, "utf8").matchAll(entry)].map(([, code, status, message]) => [
      code,
      `${status} ${unquote(message)}`,
    ]),
  );
  const differences = [...new Set([...inSrs.keys(), ...inCode.keys()])].filter(
    (code) => inSrs.get(code) !== inCode.get(code),
  );
  console.log(
    "error codes in SRS:",
    inSrs.size,
    "in code:",
    inCode.size,
    "different:",
    differences.join(" ") || "none",
  );
  if (differences.length > 0 || inCode.size === 0) failed = true;
}

// assumption markers must reference open questions; contradictions referenced in SRS
const srs = texts["03-srs.md"];
const cMissing = [];
for (let n = 1; n <= 17; n++) {
  const c = `C-${String(n).padStart(2, "0")}`;
  if (!srs.includes(c)) cMissing.push(c);
}
console.log("contradictions not cited in SRS:", cMissing.join(", ") || "none");
const qUsed = new Set();
for (const t of Object.values(texts))
  for (const m of t.matchAll(/\[ASSUMED (Q-\d{2})\]/g)) qUsed.add(m[1]);
console.log("questions with assumption markers:", qUsed.size);
// mermaid block count and fence balance
for (const [rel, text] of Object.entries(texts)) {
  const fences = (text.match(/^```/gm) || []).length;
  if (fences % 2) {
    failed = true;
    console.log("UNBALANCED FENCES", rel);
  }
}
console.log(
  "files:",
  files.length,
  "mermaid blocks:",
  Object.values(texts).reduce((n, t) => n + (t.match(/^```mermaid/gm) || []).length, 0),
);
process.exit(failed ? 1 : 0);
