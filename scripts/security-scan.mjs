#!/usr/bin/env node
/**
 * Static security scan: `npm run security:scan` (fails with exit code 1 on any violation).
 * No dependencies. It reads the source and checks the things that must never regress:
 *   1. Route protection: nothing that changes data is public unless it is on the reviewed allowlist; every protected
 *      route names a permission; sensitive routes demand a recent sign-in; every route with an :id is validated.
 *   2. Unsafe code patterns (eval, shell, raw client input into the database, secrets in source, wildcard CORS...).
 *   3. Repository hygiene (.env ignored, no unpinned dependencies).
 * `npm run security:routes` also rewrites docs/ROUTES.md (the route inventory).
 */
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const walk = (dir) =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const src = walk(join(ROOT, "src")).filter((f) => f.endsWith(".ts"));
const read = (f) => readFileSync(f, "utf8");
const rel = (f) => relative(ROOT, f).replaceAll("\\", "/");

const violations = [];
const fail = (where, msg) => violations.push(`${where}: ${msg}`);

// ======================================================================= 1. routes
/** Reviewed public WRITE endpoints: each one is protected another way (rate limit, validation, gateway re-check...). */
const PUBLIC_WRITES = [
  ["src/modules/auth/auth.routes.ts", "POST", "/session", "verifies the Firebase token itself, rate-limited, audited"],
  ["src/modules/contact/contact.routes.ts", "POST", "/", "contact form: rate-limited, honeypot, strict validation"],
  ["src/modules/donations/donation.routes.ts", "POST", "/checkout", "starts a payment: rate-limited, strict validation, idempotent; confirms nothing"],
  ["src/modules/donations/donation.routes.ts", "POST", "/gateway/", "payment-gateway callbacks: believe nothing, re-ask the gateway"],
];
/** Authenticated but deliberately without a specific permission (any signed-in administrator). */
const AUTH_ONLY = [["src/modules/auth/auth.routes.ts", "GET", "/me"], ["src/modules/auth/auth.routes.ts", "POST", "/logout"]];
/** Routes with a path parameter that are validated inside the handler/service instead of validateRequest. */
const PARAM_NOT_VALIDATED = [];
/** Routes that change money, access or payment details must demand a recent sign-in. */
const MUST_REAUTH = [
  (f, m, p) => f.endsWith("user.routes.ts") && m !== "GET",
  (f, m, p) => f.endsWith("channel.routes.ts") && m !== "GET",
  (f, m, p) => f.endsWith("donation.routes.ts") && ((m === "PATCH" && p.endsWith("/verify")) || (m === "GET" && p === "/export")),
];
const SENSITIVE_PUBLIC_GET = /(manage|export|reports|audit|users|dashboard|payment-channels|contact-messages)/;
const ROUTE_RE = /^\s*(\w+)\.(get|post|put|patch|delete)\(\s*(["'`])(.+?)\3\s*(?:,([\s\S]*))?$/;

const inventory = [];
for (const file of src) {
  const lines = read(file).split("\n");
  const authAll = new Map(); // router variable -> true once `router.use(authenticate...)` has been seen
  for (let i = 0; i < lines.length; i++) {
    const use = /^\s*(\w+)\.use\((.*)\)/.exec(lines[i]);
    if (use && /\bauthenticate\b/.test(use[2])) authAll.set(use[1], true);
    const head = ROUTE_RE.exec(lines[i]);
    if (!head) continue;
    // join continuation lines until the parentheses balance
    let text = lines[i];
    let depth = [...text].filter((c) => c === "(").length - [...text].filter((c) => c === ")").length;
    for (let j = i + 1; depth > 0 && j < lines.length; j++) {
      text += " " + lines[j];
      depth += [...lines[j]].filter((c) => c === "(").length - [...lines[j]].filter((c) => c === ")").length;
    }
    const [, router, verb, , path] = head;
    const method = verb.toUpperCase();
    const rest = text.slice(text.indexOf(path) + path.length);
    const perm = /authorize\(([^)]*\)?)\)/.exec(rest)?.[1]?.replace(/["']/g, "") ?? null;
    inventory.push({
      file: rel(file), router, method, path,
      auth: authAll.get(router) === true || /\bauthenticate\b/.test(rest) || /\bauthenticate\b/.test(lines.slice(0, i).join("\n").match(new RegExp(`${router}\\.use\\([^)]*\\)`, "g"))?.join(" ") ?? ""),
      perm, usesAuthorizeUse: false,
      reauth: /requireRecentAuth/.test(rest) || /requireRecentAuth/.test(lines.filter((l) => new RegExp(`^\\s*${router}\\.use\\(`).test(l)).join(" ")),
      validated: /validateRequest\(/.test(rest),
      line: i + 1,
    });
  }
  // `router.use(authenticate, authorize("x"))` gives every route in the file that permission
  for (const l of lines) {
    const m = /^\s*(\w+)\.use\(authenticate,\s*authorize\(([^)]*)\)\)/.exec(l);
    if (m) for (const r of inventory) if (r.file === rel(file) && r.router === m[1] && !r.perm) r.perm = m[2].replace(/["']/g, "");
  }
}

for (const r of inventory) {
  const where = `${r.file}:${r.line} ${r.method} ${r.path}`;
  const allowedPublic = PUBLIC_WRITES.find(([f, m, p]) => f === r.file && m === r.method && (r.path === p || r.path.startsWith(p)));
  if (!r.auth && r.method !== "GET" && !allowedPublic) fail(where, "changes data without authenticate and is not on the reviewed public-write allowlist");
  if (!r.auth && r.method === "GET" && (SENSITIVE_PUBLIC_GET.test(r.path) || /\/(user|audit)[.\w]*\.routes\.ts$/.test(r.file))) fail(where, "a sensitive-looking GET is public");
  const authOnly = AUTH_ONLY.some(([f, m, p]) => f === r.file && m === r.method && p === r.path);
  if (r.auth && !r.perm && !authOnly) fail(where, "authenticated but names no permission (authorize)");
  if (MUST_REAUTH.some((fn) => fn(r.file, r.method, r.path)) && !r.reauth) fail(where, "sensitive action without requireRecentAuth()");
  if (/:\w+/.test(r.path) && !r.validated && !PARAM_NOT_VALIDATED.includes(where)) fail(where, "has a path parameter but no validateRequest()");
}
// content engine: the replaceable create route must still be authenticated and permissioned
for (const file of src) {
  for (const m of read(file).matchAll(/customCreate:\s*\[([\s\S]*?)\]\s*[,}]/g)) {
    if (!/\bauthenticate\b/.test(m[1]) || !/authorize\(/.test(m[1])) fail(rel(file), "customCreate route must include authenticate and authorize");
  }
}

// ======================================================================= 2. code patterns
const PATTERNS = [
  [/\beval\s*\(/, "eval()"],
  [/new\s+Function\s*\(/, "new Function()"],
  [/child_process|\bexecSync\b|\bspawnSync\b/, "runs shell commands"],
  [/\.\.\.\s*req\.(body|query|params)\b/, "spreads raw client input"],
  // receivers starting with a capital are Mongoose models; services receive the already-validated body and whitelist fields
  [/\b[A-Z]\w*\.(create|insertMany|updateOne|updateMany|findOneAndUpdate|findByIdAndUpdate|replaceOne|find|findOne|countDocuments|aggregate)\(\s*\[?\s*req\.(body|query|params)\b/, "raw client input passed to the database"],
  [/\$where|mapReduce/, "server-side JavaScript in MongoDB"],
  [/origin:\s*(["']\*["']|true)\b/, "wildcard CORS"],
  [/rejectUnauthorized:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/, "TLS verification disabled"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key in source"],
  [/AIza[0-9A-Za-z_\-]{35}|sk_live_[0-9a-zA-Z]{10,}|xox[abp]-[0-9A-Za-z-]{10,}/, "API key or token in source"],
  [/mongodb(\+srv)?:\/\/[^"'\s:@]+:[^"'\s@]+@/, "database credentials in source"],
  [/res\.(send|json)\([^)]*\b(err|error)\.stack\b/, "stack trace sent to the client"],
  [/Math\.random\(\)/, "Math.random() (use crypto for anything security-related)"],
  [/\bconsole\.(log|error|warn|debug)\(/, "console output (use the logger, which redacts secrets)"],
];
for (const file of src) {
  const f = rel(file);
  const text = read(file);
  text.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    for (const [re, what] of PATTERNS) {
      if (what.startsWith("console") && /eslint-disable-line no-console/.test(line)) continue; // reviewed: env.ts prints variable names only, never values
      if (re.test(line)) fail(`${f}:${i + 1}`, what);
    }
  });
  // configuration is read in one place, so every setting is validated at start-up
  if (/process\.env\./.test(text) && f !== "src/config/env.ts") fail(f, "reads process.env directly (use the validated env module)");
}

// ======================================================================= 3. repository hygiene
const gitignore = existsSync(join(ROOT, ".gitignore")) ? read(join(ROOT, ".gitignore")) : "";
for (const need of [".env", "node_modules"]) if (!new RegExp(`^${need}\\b`, "m").test(gitignore)) fail(".gitignore", `does not ignore ${need}`);
for (const f of readdirSync(ROOT)) if (/^\.env(\..+)?$/.test(f) && !f.endsWith(".example")) fail(f, "an environment file with real settings is in the project folder: never share or commit it");
const pkg = JSON.parse(read(join(ROOT, "package.json")));
for (const [name, ver] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
  if (!/^[\^~]?\d/.test(ver)) fail("package.json", `${name} uses an unpinned version "${ver}"`);
}

// ======================================================================= report
const pad = (s, n) => String(s).padEnd(n);
const pub = inventory.filter((r) => !r.auth);
console.log(`Routes found: ${inventory.length} (${inventory.length - pub.length} protected, ${pub.length} public)`);
console.log("\nPublic routes (reviewed):");
for (const r of pub) console.log(`  ${pad(r.method, 6)} ${pad(r.file.replace("src/modules/", "").replace("src/routes/", ""), 44)} ${r.path}`);

if (process.argv.includes("--write-inventory")) writeInventory();
if (violations.length) {
  console.error(`\n${violations.length} problem(s):`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}
console.log("\nNo problems found.");

// ======================================================================= docs/ROUTES.md
function writeInventory() {
  const index = read(join(ROOT, "src/routes/index.ts"));
  const imports = new Map(); // imported name -> file
  for (const m of index.matchAll(/import\s+(?:(\w+)|\{([^}]*)\})\s+from\s+"\.\.\/([^"]+)"/g)) {
    for (const n of (m[1] ? [m[1]] : m[2].split(",")).map((s) => s.trim().split(" as ").pop())) if (n) imports.set(n, m[3]);
  }
  const RESOURCE = { "organization-members": "members", "donation-campaigns": "campaigns" };
  const lines = ["# Route inventory", "", "Generated by `npm run security:routes`. Do not edit by hand. All paths are under `/api/v1`.", "",
    "Protection: **public** (no sign-in), **signed-in + permission** (`authorize`), **+ recent sign-in** (re-enter the password within 5 minutes).", "",
    "| Method | Path | Access |", "|---|---|---|"];
  const engine = [];
  for (const m of index.matchAll(/router\.use\("(\/[\w-]*)",\s*(\w+)\)/g)) {
    const [, prefix, name] = m;
    const target = imports.get(name) ?? "";
    if (target.endsWith(".module")) { engine.push(prefix); continue; }
    const file = `src/${target}.ts`;
    const routes = inventory.filter((r) => r.file === file && (r.router === name || target.includes("routes") && !/Router$/.test(r.router) || r.router === name));
    for (const r of routes) {
      const access = !r.auth ? "public" : `${r.perm ? `signed-in + \`${r.perm}\`` : "signed-in"}${r.reauth ? " + recent sign-in" : ""}`;
      lines.push(`| ${r.method} | \`${prefix}${r.path === "/" ? "" : r.path.replace("${kind}", "{success|fail|cancel|ipn}")}\` | ${access} |`);
    }
  }
  lines.push("", "## Content engine routes", "", `The same twelve routes exist under each of: ${engine.map((e) => `\`${e}\``).join(", ")}. Replace \`<res>\` with the resource's permission name (members for organization-members, campaigns for donation-campaigns, otherwise the path name).`, "",
    "| Method | Path | Access |", "|---|---|---|");
  for (const r of inventory.filter((x) => x.file.endsWith("content.routes.ts"))) {
    const perm = (r.perm ?? "").replace(/p\(createPermission \?\? create\)/, "<res>:create (<res>:upload for gallery and videos)").replace(/p\((\w+)\)/, "<res>:$1");
    const access = !r.auth ? "public (published records only)" : `signed-in + \`${perm}\``;
    lines.push(`| ${r.method} | \`/<prefix>${r.path === "/" ? "" : r.path.replace("${action}", "{reject|publish|unpublish|archive}")}\` | ${access} |`);
  }
  writeFileSync(join(ROOT, "docs/ROUTES.md"), lines.join("\n") + "\n");
  console.log("\nWrote docs/ROUTES.md");
}
