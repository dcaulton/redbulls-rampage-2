#!/usr/bin/env node
// rbr2-content-validate — `pnpm content:validate` entrypoint (ARCH-001 scaffold, CONTENT-001).
//
// Usage: rbr2-content-validate [content-root] [--schema-dir <dir>] [--json]
// Default content-root is packages/content/json and default schema dir is
// packages/content/schemas (07 "Repository layout": content lives in packages/content).
// Exit 0 on clean or skipped, 1 on any error.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { errorsOf, formatReport, validateContentRoot } from "./validate.ts";

// `pnpm content:validate` runs this from tools/content-validate, so both defaults have to
// anchor to the repo root (three levels up from this file's src/ directory) rather than
// process.cwd(). Note the dirname(): resolve() treats its first argument as a directory, so
// passing the file path itself would land one level too shallow, in <repo>/tools. An explicit
// argument resolves the same way (absolute paths pass through untouched).
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DEFAULT_ROOT = "packages/content/json";
const DEFAULT_SCHEMA_DIR = "packages/content/schemas";
const args = process.argv.slice(2);

/** Positional-or-flag value for `name`: `--name <dir>` or `--name=<dir>`. */
function flagValue(name: string, fallback: string): string {
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  if (inline !== undefined) return inline.slice(name.length + 3);
  const index = args.indexOf(`--${name}`);
  const value = index === -1 ? undefined : args[index + 1];
  return typeof value === "string" && !value.startsWith("--") ? value : fallback;
}

const root = resolve(REPO_ROOT, args.find((arg) => !arg.startsWith("--")) ?? DEFAULT_ROOT);
const schemaDir = resolve(REPO_ROOT, flagValue("schema-dir", DEFAULT_SCHEMA_DIR));
const report = validateContentRoot(root, { schemaDir });

if (args.includes("--json")) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${formatReport(report)}\n`);
}

process.exit(errorsOf(report).length > 0 ? 1 : 0);
