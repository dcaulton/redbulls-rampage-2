#!/usr/bin/env node
// rbr2-content-validate — `pnpm content:validate` entrypoint (ARCH-001 scaffold).
//
// Usage: rbr2-content-validate [content-root] [--json]
// Default content-root is packages/content/json (07 "Repository layout": content
// lives in packages/content). Exit 0 on clean or skipped, 1 on any error.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { errorsOf, formatReport, validateContentRoot } from "./validate.ts";

// `pnpm content:validate` runs this from tools/content-validate, so the default
// root has to anchor to the repo root (three levels up from this file's src/
// directory) rather than process.cwd(). Note the dirname(): resolve() treats its
// first argument as a directory, so passing the file path itself would land one
// level too shallow, in <repo>/tools. An explicit argument resolves the same way
// (absolute paths pass through untouched).
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DEFAULT_ROOT = "packages/content/json";
const args = process.argv.slice(2);
const root = resolve(REPO_ROOT, args.find((arg) => !arg.startsWith("--")) ?? DEFAULT_ROOT);
const report = validateContentRoot(root);

if (args.includes("--json")) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${formatReport(report)}\n`);
}

process.exit(errorsOf(report).length > 0 ? 1 : 0);
