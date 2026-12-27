/**
 * CHRP-004 — the tier table's own contract, plus the two guards that keep "nothing here
 * runs" a checked fact rather than an intention.
 *
 * Paths are anchored to this file rather than `process.cwd()`, following
 * `packages/game-core/src/pranks/definition.test.ts:39` — `pnpm test` runs from the repo
 * root, and a test that depends on that breaks the moment someone runs one file.
 *
 * This file is the only place allowed to know both `CHARACTER_TIER_BUDGET` and
 * `CHARACTER_INSTANCE_CEILING`: the module deliberately does not import the latter (it
 * lives behind Three.js), so equality is pinned here instead.
 */

import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { CHARACTER_ATTACHMENT_PIECES } from "@rbr2/shared";
import { describe, expect, it } from "vitest";

import {
  CHARACTER_TIER_BUDGET,
  characterTierBudget,
  type CharacterQualityTier,
} from "./character-budget";
import { CHARACTER_INSTANCE_CEILING } from "./gltf-character";
import { QUALITY_DPR_CAP } from "./quality";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, "../../..");

const TIERS = Object.keys(CHARACTER_TIER_BUDGET) as CharacterQualityTier[];

/** Every `.ts` file under `apps/**`, so the boundary guard below cannot pass vacuously. */
function appSources(dir = join(REPO_ROOT, "apps"), found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) appSources(path, found);
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found;
}

function shippedAssetCount(): number {
  const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "assets/characters/manifest.json"), "utf8")) as {
    assets: unknown[];
  };
  return manifest.assets.length;
}

describe("CHARACTER_TIER_BUDGET", () => {
  it("has exactly the tiers the quality system already has — no more, no fewer", () => {
    expect(TIERS.slice().sort()).toEqual(["high", "low", "medium"]);
    expect(TIERS.slice().sort()).toEqual(Object.keys(QUALITY_DPR_CAP).slice().sort());
  });

  it("carries 06:394's character columns on the two desktop rows", () => {
    expect(CHARACTER_TIER_BUDGET.high.maxCharacterInstancesPerZone).toBe(24);
    expect(CHARACTER_TIER_BUDGET.medium.maxCharacterInstancesPerZone).toBe(16);
  });

  it("agrees with the renderer's own instance ceiling, which it was written to replace", () => {
    expect(CHARACTER_TIER_BUDGET.high.maxCharacterInstancesPerZone).toBe(
      CHARACTER_INSTANCE_CEILING.webgpu,
    );
    expect(CHARACTER_TIER_BUDGET.medium.maxCharacterInstancesPerZone).toBe(
      CHARACTER_INSTANCE_CEILING.webgl2,
    );
  });

  it("marks the mobile row as the only proposal, and keeps it under the WebGL2 ceiling", () => {
    expect(CHARACTER_TIER_BUDGET.low.proposal).toBe(true);
    expect(CHARACTER_TIER_BUDGET.high.proposal).toBe(false);
    expect(CHARACTER_TIER_BUDGET.medium.proposal).toBe(false);
    expect(CHARACTER_TIER_BUDGET.low.maxCharacterInstancesPerZone).toBeLessThan(
      CHARACTER_INSTANCE_CEILING.webgl2,
    );
  });

  it("switches morphs off with a boolean, not a string or a count", () => {
    expect(CHARACTER_TIER_BUDGET.high.morphTargets).toBe(true);
    expect(CHARACTER_TIER_BUDGET.medium.morphTargets).toBe(true);
    expect(CHARACTER_TIER_BUDGET.low.morphTargets).toBe(false);
  });

  it("offers the whole attachment vocabulary on desktop and cap/hair on mobile", () => {
    expect(CHARACTER_TIER_BUDGET.high.attachmentPieces).toEqual([...CHARACTER_ATTACHMENT_PIECES]);
    expect(CHARACTER_TIER_BUDGET.medium.attachmentPieces).toEqual([...CHARACTER_ATTACHMENT_PIECES]);
    expect(CHARACTER_TIER_BUDGET.low.attachmentPieces).toEqual(["cap", "hair"]);
    for (const tier of TIERS) {
      for (const piece of CHARACTER_TIER_BUDGET[tier].attachmentPieces) {
        expect(CHARACTER_ATTACHMENT_PIECES).toContain(piece);
      }
    }
  });

  it("shrinks draw distance and update rate monotonically down the tiers", () => {
    expect(CHARACTER_TIER_BUDGET.high.drawDistanceMetres).toBeGreaterThan(
      CHARACTER_TIER_BUDGET.medium.drawDistanceMetres,
    );
    expect(CHARACTER_TIER_BUDGET.medium.drawDistanceMetres).toBeGreaterThan(
      CHARACTER_TIER_BUDGET.low.drawDistanceMetres,
    );
    expect(CHARACTER_TIER_BUDGET.high.updateHz).toBe(60);
    expect(CHARACTER_TIER_BUDGET.medium.updateHz).toBe(60);
    expect(CHARACTER_TIER_BUDGET.low.updateHz).toBe(30);
  });

  it("keeps the distinct-asset column equal to what the asset tree actually committed", () => {
    const committed = shippedAssetCount();
    // roger + the shared authority body + CRWD-002's three crowd bodies (D-761, CR-5-5).
    expect(committed).toBe(5);
    for (const tier of TIERS) {
      expect(CHARACTER_TIER_BUDGET[tier].maxDistinctAssets).toBeGreaterThanOrEqual(committed);
    }
    // Desktop rows sit exactly on the committed set: headroom here is a decision, not drift.
    expect(CHARACTER_TIER_BUDGET.high.maxDistinctAssets).toBe(committed);
    expect(CHARACTER_TIER_BUDGET.medium.maxDistinctAssets).toBe(committed);
  });

  it("leaves the mobile draw distance below the plan's 25 m named-character immunity (debt)", () => {
    // Named here so it stays visible rather than looking designed: 07_mobile_risks_crs.md:21
    // asks for named characters never culled inside 25 m at the same time as an 18 m mobile
    // draw distance. Those two cannot both hold. CHRP-004 records the clash (F-3); the
    // packet that implements M2 resolves it.
    expect(CHARACTER_TIER_BUDGET.low.drawDistanceMetres).toBeLessThan(25);
  });
});

describe("characterTierBudget", () => {
  const mobile = { isMobile: true };

  it("returns the table's own rows, never copies", () => {
    for (const tier of TIERS) {
      expect(characterTierBudget(tier, mobile)).toBe(CHARACTER_TIER_BUDGET[tier]);
    }
  });

  it("hands `low` to the mobile row only when the device says mobile", () => {
    expect(characterTierBudget("low", mobile)).toBe(CHARACTER_TIER_BUDGET.low);
    expect(characterTierBudget("low", { isMobile: false })).toBe(CHARACTER_TIER_BUDGET.medium);
    expect(characterTierBudget("low")).toBe(CHARACTER_TIER_BUDGET.medium);
  });

  it("does not let a desktop player who picked Low thin out the cast", () => {
    // 07:190: quality-tier degradation may not change gameplay. `QUALITY_DPR_CAP.low` is a
    // pixel-ratio choice, so on a desktop the cast stays on 06:394's fallback column.
    expect(characterTierBudget("low", {}).maxCharacterInstancesPerZone).toBe(16);
    expect(characterTierBudget("low", {}).morphTargets).toBe(true);
    expect(characterTierBudget("low", mobile).maxCharacterInstancesPerZone).toBe(8);
  });

  it("leaves a mobile device on high/medium exactly as proposed, without inventing a clamp", () => {
    expect(characterTierBudget("high", mobile)).toBe(CHARACTER_TIER_BUDGET.high);
    expect(characterTierBudget("medium", mobile)).toBe(CHARACTER_TIER_BUDGET.medium);
  });
});

describe("boundary guards", () => {
  it("ships nothing: no file under apps/** mentions this module", () => {
    const sources = appSources();
    expect(sources.length).toBeGreaterThan(0);
    const offenders = sources.filter((file) => readFileSync(file, "utf8").includes("character-budget"));
    expect(offenders).toEqual([]);
  });

  it("is not re-exported from the package root, so it cannot ride into a bundle by accident", () => {
    expect(readFileSync(join(HERE, "index.ts"), "utf8")).not.toContain("character-budget");
  });
});

