/**
 * Content/asset validation gates (ARCH-001).
 *
 * These two commands are the only thing standing between a bad content id and a
 * broken pack at load time, so the tests treat them as *CLIs*, not as modules: the
 * entrypoint must run under plain `node` (Node 24 type-stripping — which is what
 * `pnpm content:validate` / `assets:validate` actually execute), must speak
 * machine-readable JSON when asked, and must fail with a non-zero exit code.
 *
 * The repo-default invocation is asserted green deliberately: while CONTENT-001
 * and ART-001 are unowned, the gates have to be in CI without blocking anyone,
 * which is exactly what the loud-skip path is for.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";

const REPO_ROOT = fileURLToPath(new URL("..", import.meta.url));
const rootPackage = JSON.parse(
  readFileSync(join(REPO_ROOT, "package.json"), "utf8"),
) as { scripts: Record<string, string> };

interface Gate {
  readonly script: string;
  readonly cli: string;
  readonly defaultRoot: string;
  readonly clean: Record<string, string>;
  readonly broken: Record<string, string>;
  readonly brokenMatch: string;
}

const GATES: readonly Gate[] = [
  {
    script: "content:validate",
    cli: "tools/content-validate/src/cli.ts",
    defaultRoot: "packages/content/json",
    // A complete pack fragment, not a lone record: `prop.schema.json` requires the full record, and
    // CONTENT-001's pack rules demand a manifest that owns every declared zone, a `zoneId` that
    // resolves, and a reverse edge for every connection (05: connections are bidirectional). XWR-1
    // grants this fixture edit only; the assertions below are untouched.
    //
    // WRLD-003 is the second reason this fixture has to change rather than the assertions: its
    // containment pass is keyed to a named list of zones the shipped pack must hold a player inside
    // (`CONTAINMENT_REQUIRED_ZONE_IDS`). The ids here were picked to look like the real thing, which
    // quietly enrolled this fragment in that policy — a fixture whose whole job is schema/id grammar
    // then failed with "floor coverage gap" over a zone that was never meant to be walkable. Renaming
    // them keeps the fragment out of the list; the real pack, with its real ids and real slabs, is
    // still driven through the same CLI by the repo-default case below.
    clean: {
      "manifest.json": JSON.stringify({
        schemaVersion: 1,
        bootZoneId: "zone.tooling_gate_north",
        packs: [{ name: "tooling_gate", zones: ["zone.tooling_gate_north", "zone.tooling_gate_field"] }],
      }),
      "zones.json": JSON.stringify({
        zones: [
          {
            id: "zone.tooling_gate_north",
            displayName: "Tooling Gate North",
            debugLabel: "TOOLING_GATE_NORTH",
            floor: 1,
            bounds: { min: { x: 0, y: 0, z: 0 }, max: { x: 12, y: 4, z: 8 } },
            connections: [{ toZoneId: "zone.tooling_gate_field", position: { x: 11, y: 0, z: 4 } }],
            spawnPoints: [{ name: "front_walk", position: { x: 6, y: 0, z: 4 }, yawRadians: 3.14 }],
          },
          {
            id: "zone.tooling_gate_field",
            displayName: "Tooling Gate Field",
            debugLabel: "TOOLING_GATE_FIELD",
            floor: 1,
            bounds: { min: { x: 12, y: 0, z: 0 }, max: { x: 40, y: 4, z: 30 } },
            connections: [{ toZoneId: "zone.tooling_gate_north", position: { x: 13, y: 0, z: 4 } }],
            spawnPoints: [{ name: "field_gate", position: { x: 20, y: 0, z: 10 }, yawRadians: 0 }],
          },
        ],
      }),
      "props.json": JSON.stringify({
        props: [
          {
            id: "prop.bleachers",
            displayName: "Bleachers",
            debugLabel: "BLEACHERS",
            kind: "generic",
            // WRLD-001 made `semanticTag` a required prop field. `decoration` is the tag that never
            // becomes a collider, so this fixture stays a pure schema/id-grammar case and does not
            // trip the blockable-needs-bounds rule (D-724) on a record with no `bounds`.
            semanticTag: "decoration",
            zoneId: "zone.tooling_gate_field",
            floor: 1,
            position: { x: 22, y: 0, z: 12 },
            interactable: false,
          },
        ],
      }),
    },
    broken: { "props.json": JSON.stringify({ props: [{ id: "prop.bleachers" }, { id: "prop.bleachers" }] }) },
    brokenMatch: 'duplicate id "prop.bleachers"',
  },
  {
    script: "assets:validate",
    cli: "tools/asset-manifest/src/cli.ts",
    defaultRoot: "assets",
    clean: {
      "manifest.json": JSON.stringify({ assets: [{ id: "vfx.slime_trail", path: "slime_trail.webp" }] }),
      "slime_trail.webp": "placeholder",
    },
    broken: { "manifest.json": JSON.stringify({ assets: [{ id: "slime_trail", path: "slime_trail.webp" }] }) },
    // Real wording (manifest.ts): `id "slime_trail" must be prefixed
    // vfx./cue./bark./prop./item. and use snake_case`. Match on the reported id,
    // which is what this test is actually about, rather than the prefix list.
    brokenMatch: 'id "slime_trail"',
  },
];

const tempDirs: string[] = [];

function fixtureRoot(label: string, files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), `rbr2-gate-${label}-`));
  tempDirs.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body, "utf8");
  }
  return root;
}

/** A directory that exists but contains nothing. */
function emptyRoot(label: string): string {
  const root = mkdtempSync(join(tmpdir(), `rbr2-gate-${label}-`));
  tempDirs.push(root);
  return root;
}

function runCli(cli: string, args: readonly string[]): { status: number | null; stdout: string } {
  const result = spawnSync(process.execPath, [join(REPO_ROOT, cli), ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  return { status: result.status, stdout: result.stdout };
}

interface ReportJson {
  skipped: boolean;
  skipReason: string | null;
  issues: { severity: string; message: string }[];
}

function reportJson(stdout: string): ReportJson {
  return JSON.parse(stdout) as ReportJson;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe.each(GATES)("$script", ({ script, cli, defaultRoot, clean, broken, brokenMatch }) => {
  it("is wired to a root package script", () => {
    expect(rootPackage.scripts[script]).toBeDefined();
  });

  it("exits 0 and emits a parseable report for valid input", () => {
    const result = runCli(cli, [fixtureRoot("clean", clean), "--json"]);
    expect(result.stdout, result.stdout).toBeDefined();
    expect(result.status).toBe(0);
    const report = reportJson(result.stdout);
    expect(report.skipped).toBe(false);
    expect(report.issues).toEqual([]);
  });

  it("exits 1 and prints the offending id for invalid input", () => {
    const result = runCli(cli, [fixtureRoot("broken", broken), "--json"]);
    expect(result.status).toBe(1);
    const report = reportJson(result.stdout);
    expect(report.issues.some((i) => i.severity === "error" && i.message.includes(brokenMatch))).toBe(true);
  });

  it("exits 0 with skipped=true when its optional input has not landed", () => {
    const missing = join(emptyRoot("skip"), "absent");
    const result = runCli(cli, [missing, "--json"]);
    expect(result.status).toBe(0);
    const report = reportJson(result.stdout);
    expect(report.skipped).toBe(true);
    expect(report.skipReason).toMatch(/CONTENT-001|ART-001/);
  });

  it("says SKIPPED rather than OK in human output for the repo default", () => {
    const result = runCli(cli, []);
    expect(result.status, result.stdout).toBe(0);
    if (!existsSync(join(REPO_ROOT, defaultRoot))) {
      expect(result.stdout).toContain("SKIPPED (not a pass)");
    }
  });

  it("runs the same CLI with no flags in human mode", () => {
    const result = runCli(cli, [fixtureRoot("human", clean)]);
    expect(result.status).toBe(0);
    expect(result.stdout.trimStart().startsWith("{")).toBe(false);
  });
});
