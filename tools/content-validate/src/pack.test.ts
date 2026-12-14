/**
 * Pack-level content semantics tests (CONTENT-001).
 *
 * These are the mistakes that survive a fully schema-valid pack, because no per-record JSON
 * Schema can see them: the manifest is missing, the boot zone is not declared, two spawn points
 * both claim to be where a fresh session starts, a prop sits outside every zone, a connection has
 * no reverse edge, or two packs claim one zone. 05 states each of these as canon ("zone-to-zone
 * connections are explicit and bidirectional"; 03 D-301 fixes the boot zone), and 07 makes them
 * load-time failures — which is why they are errors, not warnings.
 *
 * Records run against permissive schemas so a schema complaint cannot mask a pack complaint; the
 * last block is the exception, running a small pack against the real `packages/content/schemas`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { repoDefaultSchemaDir } from "./schemas.ts";
import {
  errorsOf,
  validateContentRoot as validateRootWithSchemas,
  warningsOf,
  type ValidationReport,
} from "./validate.ts";

const tempRoots: string[] = [];

/** Build a throwaway `content/` stand-in and return its root path. */
function fixtureRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "rbr2-pack-"));
  tempRoots.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const full = join(root, rel);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, body, "utf8");
  }
  return root;
}

/** Accepts any object, one file per kind used below; lives outside every content root. */
const PERMISSIVE_SCHEMA_DIR = mkdtempSync(join(tmpdir(), "rbr2-pack-schemas-"));
tempRoots.push(PERMISSIVE_SCHEMA_DIR);
for (const kind of ["zone", "prop", "flag", "cue", "manifest"]) {
  writeFileSync(
    join(PERMISSIVE_SCHEMA_DIR, `${kind}.schema.json`),
    JSON.stringify({ $id: `rbr2://content/schema/${kind}`, type: "object" }),
    "utf8",
  );
}

const json = (body: unknown): string => JSON.stringify(body, null, 2);
const errorsIn = (report: ValidationReport): string[] => errorsOf(report).map((issue) => issue.message);
const warningsIn = (report: ValidationReport): string[] => warningsOf(report).map((issue) => issue.message);

/** Pack semantics only need the id plus the fields the rules read, so permissive schemas suffice. */
const zone = (id: string, over: Record<string, unknown> = {}): string => json({ id, ...over });
const prop = (id: string, zoneId: string): string => json({ id, zoneId });
const spawn = (name: string, use?: string): Record<string, unknown> => ({
  name,
  ...(use === undefined ? {} : { use }),
});
const connects = (...toZoneIds: string[]): Record<string, unknown>[] =>
  toZoneIds.map((toZoneId) => ({ toZoneId }));
const manifestBody = (body: Record<string, unknown>): string => json({ schemaVersion: 1, ...body });

function validatePack(root: string): ValidationReport {
  return validateRootWithSchemas(root, { schemaDir: PERMISSIVE_SCHEMA_DIR });
}

afterAll(() => {
  for (const dir of tempRoots) rmSync(dir, { recursive: true, force: true });
});

describe("validateContentRoot — manifest presence and shape", () => {
  it("errors when a pack declares records but ships no manifest.json", () => {
    // A pack with zones nobody declared has no boot zone and no loadable boundary; 07 puts the
    // manifest on the critical path, so this has to be unmergeable rather than silently loadable.
    const report = validatePack(fixtureRoot({ "zones/north_entrance.json": zone("zone.north_entrance") }));
    expect(errorsIn(report)).toEqual([
      'pack declares 1 record(s) but has no manifest.json (07: "A content manifest lists packs")',
    ]);
    expect(report.manifestFound).toBe(false);
  });

  it("does not demand a manifest from an empty root", () => {
    // The scaffold root has no records yet; demanding a manifest there would close the empty-pack
    // case ARCH-001 deliberately leaves open.
    const report = validatePack(fixtureRoot({ "zones/notes.md": "no json here" }));
    expect(errorsIn(report)).toEqual([]);
  });

  it("schema-checks manifest.json itself", () => {
    // The real schema, not the permissive one: `packs` carries minItems 1 because a manifest
    // shipping no packs is not a manifest.
    const report = validateRootWithSchemas(
      fixtureRoot({
        "manifest.json": manifestBody({ bootZoneId: "zone.north_entrance", packs: [] }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
      }),
      { schemaDir: repoDefaultSchemaDir() },
    );
    expect(
      errorsOf(report)
        .filter((issue) => issue.file === "manifest.json")
        .map((issue) => issue.message),
    ).toEqual(["manifest does not satisfy manifest.schema.json: packs: must NOT have fewer than 1 items"]);
  });

  it("errors when the manifest names a zone no record declares", () => {
    const report = validatePack(
      fixtureRoot({
        "manifest.json": manifestBody({
          bootZoneId: "zone.north_entrance",
          packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance", "zone.missing_court"] }],
        }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
      }),
    );
    expect(errorsIn(report)).toEqual([
      'pack "north_entrance_v0" lists zone "zone.missing_court", which no content record declares',
    ]);
  });

  it("errors when one zone is claimed by two packs", () => {
    // Two packs loading one zone put two copies of its crowd and props in play.
    const report = validatePack(
      fixtureRoot({
        "manifest.json": manifestBody({
          bootZoneId: "zone.north_entrance",
          packs: [
            { name: "north_entrance_v0", zones: ["zone.north_entrance"] },
            { name: "loading_dock_v0", zones: ["zone.north_entrance"] },
          ],
        }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
      }),
    );
    expect(errorsIn(report)).toEqual([
      'zone "zone.north_entrance" is claimed by both pack "north_entrance_v0" and pack "loading_dock_v0" — a zone has one owning pack',
    ]);
  });

  it("errors when a declared zone belongs to no pack", () => {
    const report = validatePack(
      fixtureRoot({
        "manifest.json": manifestBody({
          bootZoneId: "zone.north_entrance",
          packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance"] }],
        }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
        "zones/west_alley.json": zone("zone.west_alley"),
      }),
    );
    expect(errorsIn(report)).toEqual([
      'zone is listed in no manifest pack — nothing would load it (07: "A content manifest lists packs")',
    ]);
  });

  it("errors when bootZoneId names a zone the pack never declares", () => {
    const report = validatePack(
      fixtureRoot({
        "manifest.json": manifestBody({
          bootZoneId: "zone.missing_court",
          packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance"] }],
        }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
      }),
    );
    expect(errorsIn(report)).toEqual([
      'bootZoneId "zone.missing_court" names no declared zone — the boot sequence would have nowhere to spawn (07 "Boot sequence")',
    ]);
  });
});

describe("validateContentRoot — boot spawn points", () => {
  // `west_alley` sorts after `north_entrance`: pack-wide rules walk the tree in path order, and the
  // duplicate-claim test below depends on which zone makes the first claim.
  const pack = (
    northSpawn: Record<string, unknown>[],
    otherSpawn: Record<string, unknown>[],
  ): Record<string, string> => ({
    "manifest.json": manifestBody({
      bootZoneId: "zone.north_entrance",
      packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance", "zone.west_alley"] }],
    }),
    "zones/north_entrance.json": zone("zone.north_entrance", { spawnPoints: northSpawn }),
    "zones/west_alley.json": zone("zone.west_alley", { spawnPoints: otherSpawn }),
  });

  it("accepts one fresh_session spawn point anywhere in the pack", () => {
    const report = validatePack(fixtureRoot(pack([spawn("front", "fresh_session")], [spawn("default", "checkpoint")])));
    expect(errorsIn(report)).toEqual([]);
  });

  it("errors when a second zone also claims fresh_session, naming the first claim", () => {
    // 03 D-301 fixes where a fresh session starts. Two claims leave the boot sequence picking one
    // at runtime, which is the ambiguity this gate exists to refuse.
    const report = validatePack(
      fixtureRoot(pack([spawn("front", "fresh_session")], [spawn("default", "fresh_session")])),
    );
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.file).toBe("zones/west_alley.json");
    expect(issue?.message).toBe(
      'spawn point "default" also claims use "fresh_session"; exactly one is allowed pack-wide, already ' +
        'claimed by "front" in zone.north_entrance (zones/north_entrance.json)',
    );
  });

  it("errors when one zone lists fresh_session twice", () => {
    const report = validatePack(
      fixtureRoot(pack([spawn("front", "fresh_session"), spawn("side", "fresh_session")], [spawn("default")])),
    );
    expect(errorsIn(report)).toHaveLength(1);
    expect(errorsIn(report)[0]).toContain('spawn point "side"');
  });

  it("is silent when no zone claims fresh_session", () => {
    // A pack being authored has no boot spawn yet. That is incomplete, not wrong, so it must not
    // block the gate for whoever lands content next.
    const report = validatePack(fixtureRoot(pack([spawn("front")], [spawn("default")])));
    expect(errorsIn(report)).toEqual([]);
  });
});


describe("validateContentRoot — zone membership and connections", () => {
  /** A pack whose manifest owns every zone given, so only the rule under test can fail. */
  function packWith(zones: Record<string, unknown>[], props: Record<string, unknown>[] = []): Record<string, string> {
    const zoneIds = zones.map((entry) => String(entry.id));
    const files: Record<string, string> = {
      "manifest.json": manifestBody({
        bootZoneId: zoneIds[0],
        packs: [{ name: "north_entrance_v0", zones: zoneIds }],
      }),
    };
    for (const entry of zones) files[`zones/${String(entry.id).slice("zone.".length)}.json`] = json(entry);
    for (const entry of props) files[`props/${String(entry.id).slice("prop.".length)}.json`] = json(entry);
    return files;
  }

  it("errors when a prop names a zone no record declares — once, not twice", () => {
    // A prop in no zone is never loaded, so it outranks the generic dangling-reference warning.
    // `coveredRefs` is what stops the same typo being reported as both.
    const report = validatePack(
      fixtureRoot(
        packWith(
          [
            { id: "zone.north_entrance", connections: connects("zone.lobby") },
            { id: "zone.lobby", connections: connects("zone.north_entrance") },
          ],
          [{ id: "prop.front_doors", zoneId: "zone.missing_court" }],
        ),
      ),
    );
    expect(errorsIn(report)).toEqual(['zoneId "zone.missing_court" names no declared zone']);
    expect(warningsIn(report).filter((message) => message.includes("zone.missing_court"))).toEqual([]);
  });

  it("errors when a connection has no reverse edge", () => {
    // 05: "Zone-to-zone connections are explicit and bidirectional." A one-way edge loads the far
    // zone's crowd against a route back that does not exist.
    const report = validatePack(
      fixtureRoot(
        packWith([
          { id: "zone.north_entrance", connections: connects("zone.lobby") },
          { id: "zone.lobby", connections: connects("zone.west_alley") },
          { id: "zone.west_alley", connections: connects("zone.lobby") },
        ]),
      ),
    );
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.file).toBe("zones/north_entrance.json");
    expect(issue?.message).toBe(
      'connects to "zone.lobby", which declares no connection back (05: zone connections are explicit and bidirectional)',
    );
  });

  it("accepts explicitly two-way connections", () => {
    const report = validatePack(
      fixtureRoot(
        packWith([
          { id: "zone.north_entrance", connections: connects("zone.lobby") },
          { id: "zone.lobby", connections: connects("zone.north_entrance", "zone.west_alley") },
          { id: "zone.west_alley", connections: connects("zone.lobby") },
        ]),
      ),
    );
    expect(errorsIn(report)).toEqual([]);
    expect(warningsIn(report)).toEqual([]);
  });

  it("leaves an edge to an undeclared zone to the reference warning", () => {
    // A pack under construction legitimately points at a zone that has not landed yet, and
    // bidirectionality cannot be checked until the far side exists — refusing that would freeze
    // content work, so the generic dangling-reference warning is the right weight here.
    const report = validatePack(
      fixtureRoot(packWith([{ id: "zone.north_entrance", connections: connects("zone.loading_dock") }])),
    );
    expect(errorsIn(report)).toEqual([]);
    expect(warningsIn(report)).toEqual([
      'field "toZoneId" references "zone.loading_dock" which no content record declares',
    ]);
  });

  it("treats a self-connection as trivially bidirectional", () => {
    const report = validatePack(
      fixtureRoot(packWith([{ id: "zone.north_entrance", connections: connects("zone.north_entrance") }])),
    );
    expect(errorsIn(report)).toEqual([]);
    expect(warningsIn(report)).toEqual([]);
  });
});

describe("validateContentRoot — report metadata", () => {
  /** Zone and manifest only, so a prop record is a kind nothing shape-checks. */
  const PARTIAL_SCHEMA_DIR = mkdtempSync(join(tmpdir(), "rbr2-partial-schemas-"));
  tempRoots.push(PARTIAL_SCHEMA_DIR);
  for (const kind of ["zone", "manifest"]) {
    writeFileSync(
      join(PARTIAL_SCHEMA_DIR, `${kind}.schema.json`),
      JSON.stringify({ $id: `rbr2://content/schema/${kind}`, type: "object" }),
      "utf8",
    );
  }

  it("reports the schema set that ran, the kinds it counted, and the kinds it could not check", () => {
    // These fields are what make a red gate diagnosable from CI logs alone: the summary names the
    // schema directory that ran and any kind that silently escaped shape-checking.
    const report = validateRootWithSchemas(
      fixtureRoot({
        "manifest.json": manifestBody({
          bootZoneId: "zone.north_entrance",
          packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance"] }],
        }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
        "props/front_doors.json": prop("prop.front_doors", "zone.north_entrance"),
      }),
      { schemaDir: PARTIAL_SCHEMA_DIR },
    );
    expect(report.schemaDir).toBe(PARTIAL_SCHEMA_DIR);
    expect(report.schemaFiles).toEqual(["manifest.schema.json", "zone.schema.json"]);
    expect(report.manifestFound).toBe(true);
    expect(report.kindCounts).toEqual({ "prop.": 1, "zone.": 1 });
    expect(report.uncoveredPrefixes).toEqual(["prop."]);
    expect(warningsIn(report)).toEqual([
      'no content schema registered for prefix "prop." — records with that prefix were not shape-checked',
    ]);
  });

  it("warns that nothing was shape-checked when the schema directory holds no schemas", () => {
    const report = validateRootWithSchemas(fixtureRoot({ "zones/north_entrance.json": zone("zone.north_entrance") }), {
      schemaDir: join(tmpdir(), "rbr2-no-such-schemas"),
    });
    expect(report.schemaFiles).toEqual([]);
    // Zero schemas is itself the headline warning, and every prefix in use is then uncovered.
    expect(warningsIn(report)).toEqual([
      expect.stringMatching(
        /^no \*\.schema\.json found in .* — records were checked only for id grammar and cross-references$/,
      ),
      'no content schema registered for prefix "zone." — records with that prefix were not shape-checked',
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* The shipped pack: packages/content/json through the real validator.          */
/*                                                                              */
/* Everything above uses fixtures because a rule needs a mistake to prove       */
/* itself. This block is the mirror image: the checked-in pack must stay clean  */
/* through the real schemas and the real pack rules (CONTENT-001 integration).  */
/* -------------------------------------------------------------------------- */

const PACK_ROOT = fileURLToPath(new URL("../../../packages/content/json", import.meta.url));

interface Vec3 {
  x: number;
  y: number;
  z: number;
}
interface Labelled {
  debugLabel: string;
}
interface ShippedZone extends Labelled {
  id: string;
  connections: { toZoneId: string; position: Vec3 }[];
  spawnPoints: { name: string; position: Vec3; use?: string }[];
}
interface ShippedProp extends Labelled {
  id: string;
  zoneId: string;
  interactable: boolean;
  position: Vec3;
}
interface ShippedManifest {
  schemaVersion: number;
  bootZoneId: string;
  packs: { name: string; zones: string[] }[];
}

const readPack = <T>(rel: string): T => JSON.parse(readFileSync(join(PACK_ROOT, rel), "utf8")) as T;

const manifest = readPack<ShippedManifest>("manifest.json");
const shippedZones = readPack<{ zones: ShippedZone[] }>("zones/north_entrance.json").zones;
const shippedProps = readPack<{ props: ShippedProp[] }>("props/north_entrance.json").props;
const shippedFlags = readPack<{ flags: Labelled[] }>("world_flags/morning_arrival.json").flags;

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const must = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`shipped pack has no ${what}`);
  return value;
};

/** 03 D-502: one meaningful interactable per ~15 s of walking at a 1.2 m/s normal pace. */
const WALK_SPEED_M_PER_S = 1.2;
const D502_SECONDS_PER_INTERACTABLE = 15;

describe("the shipped pack — packages/content/json under the real schemas", () => {
  const report = validateRootWithSchemas(PACK_ROOT, { schemaDir: repoDefaultSchemaDir() });

  it("is found and covers exactly the four shipped files", () => {
    expect(report.skipped, "packages/content/json exists now that CONTENT-001 has landed").toBe(false);
    expect(report.files).toEqual([
      "manifest.json",
      "props/north_entrance.json",
      "world_flags/morning_arrival.json",
      "zones/north_entrance.json",
    ]);
  });

  it("has zero errors and only the single known pending reference as a warning", () => {
    expect(errorsIn(report)).toEqual([]);
    expect(report.manifestFound).toBe(true);
    // zone.hallway_north_1 is the one reference the packet allows to dangle (packet: Known gaps).
    for (const warning of warningsIn(report)) expect(warning).toContain("zone.hallway_north_1");
  });

  it("shape-checks every record kind the pack ships", () => {
    expect(report.schemaFiles).toEqual([
      "flag.schema.json",
      "manifest.schema.json",
      "prop.schema.json",
      "zone.schema.json",
    ]);
    expect(report.uncoveredPrefixes).toEqual([]);
    expect(report.kindCounts).toEqual({ "flag.": 1, "prop.": 6, "zone.": 1 });
  });

  it("gives every record a unique SCREAMING_SNAKE debug label (05:359)", () => {
    const labels = [...shippedZones, ...shippedProps, ...shippedFlags].map((r) => r.debugLabel);
    expect(labels).toHaveLength(8); // 1 zone + 6 props + 1 flag
    for (const label of labels) expect(label).toMatch(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("boots in north_entrance and claims fresh_session exactly once (03 D-301)", () => {
    expect(manifest.bootZoneId).toBe("zone.north_entrance");
    const claims = shippedZones.flatMap((zone) =>
      zone.spawnPoints.filter((spawn) => spawn.use === "fresh_session").map(() => zone.id),
    );
    expect(claims).toEqual(["zone.north_entrance"]);
  });

  it("puts an interactable inside the boot walk (03 D-502)", () => {
    const bootZone = must(
      shippedZones.find((zone) => zone.id === manifest.bootZoneId),
      "boot zone",
    );
    const spawn = must(
      bootZone.spawnPoints.find((point) => point.use === "fresh_session"),
      "fresh_session spawn",
    );
    const south = must(bootZone.connections[0], "south connection");
    const walkMetres = distance(spawn.position, south.position);
    const walkSeconds = walkMetres / WALK_SPEED_M_PER_S;
    const required = Math.max(1, Math.floor(walkSeconds / D502_SECONDS_PER_INTERACTABLE));

    const alongTheWalk = shippedProps.filter(
      (prop) =>
        prop.zoneId === bootZone.id &&
        prop.interactable &&
        distance(spawn.position, prop.position) <= walkMetres,
    );
    // The packet's arithmetic: the north-entrance walk is well under one 15 s leg, so one
    // interactable on it is the bar, and the pair of notice boards plus the PA speakers clear it.
    expect(walkSeconds).toBeLessThan(D502_SECONDS_PER_INTERACTABLE);
    expect(alongTheWalk.length).toBeGreaterThanOrEqual(required);
  });

  it("writes records only into directories the package layout declares", () => {
    // The directory half of @rbr2/content's layout contract. The declared table itself is asserted
    // in packages/content/src/index.test.ts; the CLI may not import @rbr2/content (Notes 1: the
    // eslint boundary admits only @rbr2/shared), so the shipped shape is pinned here as literals.
    // CONTENT_DIRS declares these three plus the six kinds whose data no packet has authored yet.
    const dirs = new Set(report.files.map((file) => dirname(file)).filter((dir) => dir !== "."));
    expect([...dirs].sort()).toEqual(["props", "world_flags", "zones"]);
  });

  it("owns every declared zone in exactly one pack", () => {
    const owned = manifest.packs.flatMap((pack) => pack.zones);
    expect(owned.sort()).toEqual(shippedZones.map((zone) => zone.id).sort());
    expect(new Set(owned).size).toBe(owned.length);
  });

  it("leaves every non-boot reference resolved or explicitly pending", () => {
    // No prop may point at a zone the pack does not ship; only the zone connection may dangle.
    const zoneIds = new Set(shippedZones.map((zone) => zone.id));
    for (const prop of shippedProps) expect(zoneIds.has(prop.zoneId)).toBe(true);
  });
});



describe("validateContentRoot — a small pack against the shipped schemas", () => {
  // Shapes straight out of packages/content/schemas, not the permissive stand-ins: this is the
  // case proving strict schema conformance and the pack rules are satisfiable together, so a
  // future schema tightening cannot quietly make every pack unmergeable.
  const v = (x: number, y: number, z: number): Record<string, number> => ({ x, y, z });

  const northEntrance = {
    id: "zone.north_entrance",
    displayName: "North Entrance",
    debugLabel: "NORTH_ENTRANCE",
    floor: 1,
    bounds: { min: v(0, 0, 0), max: v(12, 4, 8) },
    connections: [{ toZoneId: "zone.lobby", position: v(6, 0, 0) }],
    spawnPoints: [{ name: "front_walk", position: v(6, 0, 4), yawRadians: Math.PI, use: "fresh_session" }],
  };

  const lobby = {
    id: "zone.lobby",
    displayName: "Lobby",
    debugLabel: "LOBBY",
    floor: 1,
    bounds: { min: v(0, 0, 0), max: v(24, 4, 20) },
    connections: [{ toZoneId: "zone.north_entrance", position: v(6, 0, 1) }],
    spawnPoints: [{ name: "under_the_chandelier", position: v(12, 0, 10), yawRadians: 0 }],
  };

  const frontDoors = {
    id: "prop.front_doors",
    displayName: "Front Doors",
    debugLabel: "FRONT_DOORS",
    kind: "door",
    zoneId: "zone.north_entrance",
    floor: 1,
    position: v(6, 0, 6),
    interactable: true,
    requiredVerb: "E",
  };

  const packFiles = (over: Record<string, string> = {}): Record<string, string> => ({
    "manifest.json": json({
      schemaVersion: 1,
      bootZoneId: "zone.north_entrance",
      packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance", "zone.lobby"] }],
    }),
    "zones/north_entrance.json": json(northEntrance),
    "zones/lobby.json": json(lobby),
    "props/front_doors.json": json(frontDoors),
    ...over,
  });

  it("passes a pack whose records, manifest and pack rules all agree", () => {
    const report = validateRootWithSchemas(fixtureRoot(packFiles()), { schemaDir: repoDefaultSchemaDir() });
    expect(report.skipped).toBe(false);
    expect(report.manifestFound).toBe(true);
    expect(report.kindCounts).toEqual({ "prop.": 1, "zone.": 2 });
    expect(report.uncoveredPrefixes).toEqual([]);
    expect(errorsOf(report)).toEqual([]);
    expect(warningsOf(report)).toEqual([]);
  });

  it("reports the schema violation of a record that is otherwise a well-formed pack member", () => {
    const broken = { ...frontDoors, debugLabel: "front doors" };
    const report = validateRootWithSchemas(fixtureRoot(packFiles({ "props/front_doors.json": json(broken) })), {
      schemaDir: repoDefaultSchemaDir(),
    });
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.id).toBe("prop.front_doors");
    expect(issue?.message).toContain("does not satisfy prop.schema.json: debugLabel:");
  });
});
