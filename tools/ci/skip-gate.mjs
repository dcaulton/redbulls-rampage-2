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
// SMOKE-001 retired the `e2e` and `test:e2e` entries that used to head this map: `pnpm test:e2e`
// now runs `playwright test` for real (`playwright.config.ts`, `e2e/smoke.spec.ts`), and routing a
// gate that runs back through here is exactly the lie this file exists to prevent — a skip record
// reads as "did not run". What the browser still cannot drive (walking Roger, pulling a prank: no
// input adapter, no prank executor in boot's loop) is a *coverage gap*, recorded in
// docs/packets/SMOKE-001.md and annotated on the Playwright run, not a skipped gate.
//   perf:    see below.
//   assets:  see below.
//
// DEPLOY-001 retired the `docker:build` entry that used to sit here. `deploy/docker/Dockerfile` has
// landed, so `pnpm docker:build` now runs `docker build` for real; routing a gate that runs back
// through this file is the lie this map exists to prevent — a skip record reads as "did not run",
// and after DEPLOY-001 it would also be how a container that was never built reaches a cluster.
// tools/ci/docker-build.sh still skips, with a reason, on a machine that genuinely has no container
// runtime — but that branch no longer has an entry to borrow, and RBR2_NO_SKIPS=1 turns it red.
const SKIP_REASONS = {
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
