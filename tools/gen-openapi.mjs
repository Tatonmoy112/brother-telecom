// Generates docs/api/openapi.yaml from the endpoint table in docs/07-api-specification.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// With --check nothing is written: the script exits 1 when the file on disk differs from what it would generate.
const checkOnly = process.argv.includes("--check");
const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const specPath = args[0] ?? "docs/07-api-specification.md";
const outPath = args[1] ?? "docs/api/openapi.yaml";
const md = fs.readFileSync(specPath, "utf8");

const tagNames = {
  AUTH: "Access",
  SET: "Settings and files",
  SUP: "Suppliers",
  CUS: "Customers",
  CAT: "Catalog",
  INV: "Inventory",
  PUR: "Purchases",
  SAL: "Sales",
  RET: "Returns and cancellation",
  PAY: "Payments",
  RPT: "Reports",
  DSH: "Dashboard",
  AUD: "Audit",
  MIG: "Import",
};
const bodies = {
  "API-AUTH-01": "LoginRequest",
  "API-AUTH-04": "ChangePasswordRequest",
  "API-AUTH-06": "UserCreate",
  "API-AUTH-07": "UserUpdate",
  "API-AUTH-08": "ResetPasswordRequest",
  "API-AUTH-09": "PasswordConfirmRequest",
  "API-AUTH-10": "LoginVerifyRequest",
  "API-AUTH-11": "StepUpRequest",
  "API-AUTH-14": "TotpEnrolRequest",
  "API-AUTH-15": "TotpConfirmRequest",
  "API-AUTH-17": "PasswordConfirmRequest",
  "API-AUTH-19": "AcknowledgeNoticesRequest",
  "API-SET-02": "BusinessSettingsUpdate",
  "API-SET-03": "InvoicingSettingsUpdate",
  "API-SET-04": "InventorySettingsUpdate",
  "API-SET-08": "PolicyViolationReports",
  "API-SUP-02": "SupplierCreate",
  "API-SUP-04": "SupplierUpdate",
  "API-CUS-02": "CustomerCreate",
  "API-CUS-04": "CustomerUpdate",
  "API-CUS-08": "CustomerRedact",
  "API-CAT-02": "BrandCreate",
  "API-CAT-03": "BrandUpdate",
  "API-CAT-05": "ModelCreate",
  "API-CAT-07": "ModelUpdate",
  "API-CAT-09": "VariantCreate",
  "API-CAT-10": "VariantUpdate",
  "API-INV-09": "AdjustmentRequest",
  "API-INV-14": "VerificationScans",
  "API-PUR-02": "PurchaseRequest",
  "API-PUR-05": "SupplierReturnRequest",
  "API-SAL-02": "SaleRequest",
  "API-SAL-03": "SaleRequest",
  "API-RET-01": "CustomerReturnRequest",
  "API-RET-02": "CancelSaleRequest",
  "API-RET-03": "ExchangeRequest",
  "API-RET-04": "ExchangeRequest",
  "API-RET-05": "VoidRequest",
  "API-PUR-06": "VoidRequest",
  "API-PUR-07": "VoidRequest",
  "API-INV-17": "DeviceCorrectionRequest",
  "API-MIG-04": "VoidRequest",
  "API-INV-18": "TargetPriceRequest",
  "API-INV-19": "TargetPriceRequest",
  "API-MIG-05": "OpeningStockCorrectionRequest",
};
const responses = {
  "API-AUTH-01": "CurrentUser",
  "API-AUTH-03": "CurrentUser",
  "API-AUTH-06": "ManagedUser",
  "API-AUTH-07": "ManagedUser",
  "API-AUTH-18": "SecurityNotice",
  "API-SET-01": "Settings",
  "API-SET-02": "Settings",
  "API-SET-03": "Settings",
  "API-SET-04": "Settings",
  "API-SET-05": "Lookups",
  "API-SET-06": "UploadedFile",
  "API-AUD-01": "AuditList",
  "API-SUP-01": "SupplierList",
  "API-SUP-02": "SupplierSaved",
  "API-SUP-03": "Supplier",
  "API-SUP-04": "SupplierSaved",
  "API-SUP-08": "SupplierLookup",
  "API-CUS-01": "CustomerList",
  "API-CUS-02": "Customer",
  "API-CUS-03": "Customer",
  "API-CUS-04": "Customer",
  "API-CUS-08": "Customer",
  "API-CAT-01": "BrandList",
  "API-CAT-02": "Brand",
  "API-CAT-03": "Brand",
  "API-CAT-04": "ModelList",
  "API-CAT-05": "Model",
  "API-CAT-06": "ModelDetail",
  "API-CAT-07": "Model",
  "API-CAT-08": "VariantList",
  "API-CAT-09": "Variant",
  "API-CAT-10": "Variant",
  "API-AUD-02": "AuditEntryDetail",
  "API-SAL-02": "SalePreview",
  "API-RET-03": "ExchangeSettlement",
  "API-RET-04": "ExchangeSettlement",
  "API-SAL-03": "SaleConfirmed",
  "API-SAL-05": "InvoiceDocument",
};
// Commands that change one record and create none: they name its version in If-Match and answer 200.
const versionedCommands = new Set(["API-CUS-08"]);
const multipart = new Set(["API-SET-06", "API-MIG-01"]);
const binary = new Set([
  "API-SET-07",
  "API-SUP-09",
  "API-CUS-07",
  "API-INV-04",
  "API-PUR-04",
  "API-SAL-06",
  "API-RPT-02",
  "API-AUD-03",
]);

const rows = [];
for (const line of md.split(/\r?\n/)) {
  // Only rows of the endpoint catalogue: an API ID followed by a method and path. Other tables may mention API IDs.
  if (!/^\| API-[A-Z]+-\d+ \| `(GET|POST|PATCH|PUT|DELETE) /.test(line)) continue;
  const cells = line
    .split(/(?<!\\)\|/)
    .slice(1, -1)
    .map((c) => c.trim());
  if (cells.length !== 6) throw new Error(`Bad row: ${line}`);
  const mp = cells[1].match(/^`(GET|POST|PATCH|PUT|DELETE) ([^`]+)`$/);
  if (!mp) throw new Error(`Bad method/path: ${line}`);
  const [id, , purpose, perm, idem, reqs] = cells;
  const mod = id.split("-")[1],
    method = mp[1],
    rawPath = mp[2];
  const [pathOnly, query] = rawPath.replace(/\\\|/g, "|").split("?");
  rows.push({
    id,
    mod,
    method: method.toLowerCase(),
    path: pathOnly,
    query,
    purpose,
    perm: perm.replace(/`/g, ""),
    idem: idem.includes("✔"),
    reqs,
  });
}
if (rows.length < 80) throw new Error(`Too few endpoints parsed: ${rows.length}`);

const q = (s) => JSON.stringify(s);
const opId = (r) => r.id.toLowerCase().replace(/-/g, "_");
const paths = new Map();
for (const r of rows) {
  if (!paths.has(r.path)) paths.set(r.path, []);
  paths.get(r.path).push(r);
}

let out = `# Generated from docs/07-api-specification.md by the endpoint table. In the production repository this file
# is generated from the Zod schemas in packages/contracts; until then, edit document 07 and regenerate.
openapi: 3.1.0
info:
  title: Brother Telecom API
  version: 1.0.0
  description: Shop management API. Conventions, idempotency, errors and field visibility are described in docs/07-api-specification.md.
servers:
  - url: /api/v1
security:
  - sessionCookie: []
tags:
${Object.values(tagNames)
  .map((t) => `  - name: ${q(t)}`)
  .join("\n")}
paths:
`;

for (const [p, ops] of paths) {
  out += `  ${q(p)}:\n`;
  const params = [...p.matchAll(/\{(\w+)\}/g)].map((x) => x[1]);
  if (params.length) {
    out += `    parameters:\n`;
    for (const name of params) {
      const isEnum = name === "report" || name === "kind";
      out += `      - name: ${name}\n        in: path\n        required: true\n        schema: ${isEnum ? "{ type: string }" : "{ type: string, format: uuid }"}\n`;
    }
  }
  for (const r of ops) {
    const isList =
      r.method === "get" &&
      !/\}$/.test(r.path) &&
      !binary.has(r.id) &&
      ![
        "API-AUTH-03",
        "API-AUTH-18",
        "API-SET-01",
        "API-SET-05",
        "API-INV-05",
        "API-DSH-01",
        "API-INV-08",
        "API-INV-02",
        "API-INV-20",
      ].includes(r.id);
    out += `    ${r.method}:\n`;
    out += `      operationId: ${opId(r)}\n`;
    out += `      summary: ${q(r.purpose.replace(/`/g, "").replace(/ [◆⚿]/g, ""))}\n`;
    out += `      tags: [${q(tagNames[r.mod])}]\n`;
    out += `      x-api-id: ${r.id}\n`;
    out += `      x-permission: ${q(r.perm)}\n`;
    if (r.purpose.includes("⚿")) {
      out += "      x-step-up: true\n";
    }
    if (r.reqs.trim()) out += `      x-requirements: ${q(r.reqs.trim())}\n`;
    if (r.perm === "public") out += `      security: []\n`;
    const ps = [];
    if (r.idem) ps.push(`        - $ref: "#/components/parameters/IdempotencyKey"`);
    if (r.method === "patch" || versionedCommands.has(r.id))
      ps.push(`        - $ref: "#/components/parameters/IfMatch"`);
    // A user's own sessions are a handful of rows: that list is not paged.
    if (isList && r.id !== "API-AUTH-12")
      ps.push(
        ...["Page", "PageSize", "Sort", "Search"].map(
          (n) => `        - $ref: "#/components/parameters/${n}"`,
        ),
      );
    if (r.query) {
      for (const part of r.query.split("&")) {
        const [name, vals] = part.split("=");
        const en =
          vals && vals.includes("|") ? `, enum: [${vals.split("|").map(q).join(", ")}]` : "";
        ps.push(
          `        - name: ${name}\n          in: query\n          schema: { type: string${en} }`,
        );
      }
    }
    if (ps.length) out += `      parameters:\n${ps.join("\n")}\n`;
    if (multipart.has(r.id)) {
      out += `      requestBody:\n        required: true\n        content:\n          multipart/form-data:\n            schema:\n              type: object\n              required: [file]\n              properties:\n                file: { type: string, format: binary }\n`;
    } else if (bodies[r.id]) {
      out += `      requestBody:\n        required: true\n        content:\n          application/json:\n            schema: { $ref: "#/components/schemas/${bodies[r.id]}" }\n`;
    }
    const ok = r.method === "post" && r.idem && !versionedCommands.has(r.id) ? "201" : "200";
    out += `      responses:\n        ${q(ok)}:\n          description: Success\n`;
    if (binary.has(r.id)) {
      out += `          content:\n            application/octet-stream:\n              schema: { type: string, format: binary }\n`;
    } else {
      const ref = responses[r.id] ?? (isList ? "ListResponse" : "Resource");
      out += `          content:\n            application/json:\n              schema: { $ref: "#/components/schemas/${ref}" }\n`;
    }
    out += `        default:\n          $ref: "#/components/responses/Problem"\n`;
  }
}

out += fs.readFileSync(path.join(here, "openapi-components.yaml"), "utf8");
if (checkOnly) {
  const current = fs.existsSync(outPath) ? fs.readFileSync(outPath, "utf8") : "";
  if (current !== out) {
    console.error(`${outPath} is out of date. Run: pnpm docs:openapi`);
    process.exit(1);
  }
  console.log(`${outPath} is up to date (${rows.length} endpoints).`);
} else {
  fs.writeFileSync(outPath, out);
  console.log("endpoints:", rows.length, "paths:", paths.size);
}
