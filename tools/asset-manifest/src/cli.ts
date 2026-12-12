#!/usr/bin/env node
// rbr2-asset-manifest — `pnpm assets:validate` entrypoint (ARCH-001 scaffold).
//
// Usage: rbr2-asset-manifest [assets-root] [--json]
// Default root is assets/ (07 "Repository layout"). Exit 0 clean or skipped, 1 on
// any error.

import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import process from "node:process";
import { errorsOf, formatReport, validateManifestRoot } from "./manifest.ts";

// Same repo-root anchoring as the content validator: the tool is launched from
// its own package directory by `pnpm assets:validate`. The dirname() matters —
// resolve() reads its first argument as a directory, so anchoring on the file
// path itself would silently default to <repo>/tools/assets.
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const DEFAULT_ROOT = "assets";
const args = process.argv.slice(2);
const root = resolve(REPO_ROOT, args.find((arg) => !arg.startsWith("--")) ?? DEFAULT_ROOT);
const report = validateManifestRoot(root);

if (args.includes("--json")) {
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
} else {
  process.stdout.write(`${formatReport(report)}\n`);
}

process.exit(errorsOf(report).length > 0 ? 1 : 0);
