#!/usr/bin/env node
// CI gate helper (ARCH-001).
//
// 08_AGENT_WORKFLOW.md line 453 makes a skipping gate legal only when it
// reports *why*: "CI skeleton with all gates wired (some allowed to skip with
// reasons)". A silent `exit 0` is how a green pipeline starts lying, so this is
// the only place in the repo allowed to green-light a gate that did not run, and
// it always prints a reason plus a tracked follow-up.
//
// Usage: node tools/ci/skip-gate.mjs <gate-name> [command-the-gate-would-run]
//
// Force a gate to actually fail instead of skipping (used by the release
// workflow, where skips are not acceptable): RBR2_NO_SKIPS=1.

import process from "node:process";

// Gates that have no implementation yet, and the packet that owns them.
// Keyed by the gate name passed on the command line.
const SKIP_REASONS = {
  e2e: {
    reason:
      "Playwright is not installed in this workspace yet and apps/web has no gameplay to drive; " +
      "ARCH-001 ships the boot shell only.",
    owner: "SMOKE-001 (browser smoke) + CORE-002 (drivable game loop)",
    followUp: "tools/ci/README.md#e2e",
  },
  "test:e2e": {
    reason:
      "Alias of the e2e gate — Playwright is not installed in this workspace yet.",
    owner: "SMOKE-001 (browser smoke) + CORE-002 (drivable game loop)",
    followUp: "tools/ci/README.md#e2e",
  },
  perf: {
    reason:
      "No frame-time budget harness yet; measuring the empty driver loop would be meaningless.",
    owner: "unowned — no Wave 1 packet owns perf, see PACKETS.md backlog",
    followUp: "tools/ci/README.md#perf",
  },
  assets: {
    reason: "No committed asset pipeline yet — assets/ does not exist.",
    owner: "ART-001 (art pipeline) + CONTENT-001 (content ids)",
    followUp: "tools/ci/README.md#assets",
  },
  "docker:build": {
    reason:
      "deploy/Dockerfile has not landed; deploy/** is Deployment-workstream territory.",
    owner: "DEPLOY-001 (Dockerfile + nginx + k8s base)",
    followUp: "tools/ci/README.md#dockerbuild",
  },
};

const name = process.argv[2] ?? "unspecified";
const command = process.argv[3];
const known = SKIP_REASONS[name];

if (process.env.RBR2_NO_SKIPS === "1") {
  console.error(
    `SKIP GATE "${name}": RBR2_NO_SKIPS=1 forbids skipping. ${known?.reason ?? "No implementation wired."}`,
  );
  process.exit(1);
}

console.log(`GATE "${name}": SKIPPED — not a pass.`);
if (command) console.log(`  would have run: ${command}`);
console.log(`  reason: ${known?.reason ?? "no implementation wired for this gate yet."}`);
console.log(`  owner:  ${known?.owner ?? "unowned — file a change request (08 'Change Requests')"}`);
if (known?.followUp) console.log(`  tracked: ${known.followUp}`);
console.log("  recorded in: artifacts/gate-skips.json");

// Emit a machine-readable record so a report step can fail a release build if
// too many gates skipped, and so the count is auditable after the fact.
const { mkdirSync, writeFileSync, readFileSync } = await import("node:fs");
const file = "artifacts/gate-skips.json";
let record = { skips: [] };
try {
  record = JSON.parse(readFileSync(file, "utf8"));
} catch {
  // First writer wins; a missing or partial file is not an error.
}
record.skips.push({
  gate: name,
  reason: known?.reason ?? "no implementation wired",
  owner: known?.owner ?? "unknown",
  at: new Date().toISOString(),
  sha: process.env.GITHUB_SHA ?? "local",
});
mkdirSync("artifacts", { recursive: true });
writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);

process.exit(0);
