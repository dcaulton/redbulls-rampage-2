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
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
for (const kind of ["zone", "prop", "flag", "char", "cue", "manifest"]) {
  writeFileSync(
    join(PERMISSIVE_SCHEMA_DIR, `${kind}.schema.json`),
    JSON.stringify({ $id: `rbr2://content/schema/${kind}`, type: "object" }),
    "utf8",
  );
}

const json = (body: unknown): string => JSON.stringify(body, null, 2);
const errorsIn = (report: ValidationReport): string[] => errorsOf(report).map((issue) => issue.message);
const warningsIn = (report: ValidationReport): string[] => warningsOf(report).map((issue) => issue.message);

/** Pulls the `field "x" references "y"` pair out of a cross-reference warning. */
const referencePair = (message: string): [string, string] => {
  const matched = message.match(/field "([^"]+)" references "([^"]+)"/);
  return matched === null ? ["", ""] : [matched[1] ?? "", matched[2] ?? ""];
};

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


describe("validateContentRoot — the player character claim (02 D-201)", () => {
  /** Zone and manifest are constants here; only the cast varies between these cases. */
  function packWithCast(cast: Record<string, unknown>[]): Record<string, string> {
    const files: Record<string, string> = {
      "manifest.json": manifestBody({
        bootZoneId: "zone.north_entrance",
        packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance"] }],
      }),
      "zones/north_entrance.json": zone("zone.north_entrance"),
    };
    for (const entry of cast) {
      files[`characters/${String(entry.id).slice("char.".length)}.json`] = json(entry);
    }
    return files;
  }
  const castMember = (id: string, playerCharacter: boolean): Record<string, unknown> => ({
    id,
    playerCharacter,
  });

  it("accepts a pack whose only character is the player", () => {
    const report = validatePack(fixtureRoot(packWithCast([castMember("char.roger", true)])));
    expect(errorsIn(report)).toEqual([]);
  });

  it("accepts the full cast: one player and a crowd of NPCs", () => {
    const report = validatePack(
      fixtureRoot(
        packWithCast([
          castMember("char.roger", true),
          castMember("char.mario_ricotta", false),
          castMember("char.beulah_lancaster", false),
          castMember("char.fat_freddy", false),
        ]),
      ),
    );
    expect(errorsIn(report)).toEqual([]);
  });

  it("accepts a cast with no player at all", () => {
    // The rule counts claims, it does not mandate one — an authority-only pack (02's generic
    // hall monitors) is legitimate content, and a gate that demanded a player record would fail
    // the branch that ships cast members before Roger's own file lands. Same shape as the
    // fresh_session rule above.
    const report = validatePack(
      fixtureRoot(packWithCast([castMember("char.mrs_fortuna", false), castMember("char.vice_principal", false)])),
    );
    expect(errorsIn(report)).toEqual([]);
  });

  it("errors when a second character also claims the player, naming the first", () => {
    // 02 D-201: "Roger Clapsaddle is the player character". A second claim gives the boot sequence
    // two candidates for the body it drives, and no per-record schema can see the pair — `true` is
    // legal in each file on its own. `vice_principal.json` sorts after `roger.json`, so Roger is the
    // claim the message points at (tree walk is in path order).
    const report = validatePack(
      fixtureRoot(
        packWithCast([castMember("char.roger", true), castMember("char.vice_principal", true)]),
      ),
    );
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.file).toBe("characters/vice_principal.json");
    expect(issue?.id).toBe("char.vice_principal");
    expect(issue?.message).toBe(
      "playerCharacter is true; exactly one character record may be the player pack-wide, already claimed " +
        "by char.roger (characters/roger.json) (02 D-201)",
    );
  });

  it("catches two claims inside one file", () => {
    // The cast lives several records to a file (02's generic_students.json is one file for a whole
    // crowd), so the rule reads records, not files.
    const report = validatePack(
      fixtureRoot({
        "manifest.json": manifestBody({
          bootZoneId: "zone.north_entrance",
          packs: [{ name: "north_entrance_v0", zones: ["zone.north_entrance"] }],
        }),
        "zones/north_entrance.json": zone("zone.north_entrance"),
        "characters/generics.json": json({
          characters: [castMember("char.roger", true), castMember("char.transfer_student", true)],
        }),
      }),
    );
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.file).toBe("characters/generics.json");
    expect(issue?.id).toBe("char.transfer_student");
    expect(issue?.message).toContain("already claimed by char.roger (characters/generics.json)");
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
interface Aabb {
  min: Vec3;
  max: Vec3;
}
interface Labelled {
  debugLabel: string;
}
interface ShippedZone extends Labelled {
  id: string;
  bounds: Aabb;
  connections: { toZoneId: string; position: Vec3 }[];
  spawnPoints: { name: string; position: Vec3; use?: string }[];
}
interface ShippedProp extends Labelled {
  id: string;
  kind?: string;
  zoneId: string;
  interactable: boolean;
  position: Vec3;
  bounds: Aabb;
  requiredVerb?: string;
  tags?: string[];
  contents?: string[];
  hooks?: Record<string, string>;
}
interface ShippedCharacter extends Labelled {
  id: string;
  playerCharacter: boolean;
  authority: boolean;
  modelStage: string;
  stance: { capsuleRadiusMetres: number; capsuleHalfHeightMetres: number; massKg: number };
  movementSet: string[];
  outfits: { name: string; wornWhen: string }[];
  animationClips: Record<string, { states: string[]; loop: boolean }>;
  /** Optional here because it is optional in the schema — CHAR-002 keeps every older record legal. */
  prefab?: ShippedPrefab;
}
/** `definitions.prefab` as the pack writes it (docs/ws2/05_parameter_schema.md). */
interface ShippedPrefab {
  version: number;
  tier: string;
  rig: string;
  proportions: Record<string, number>;
  slots: { name: string; color: string; roughness?: number; metalness?: number }[];
  morphs?: Record<string, number>;
  attachments: { piece: string; part: string; socket: string; slot: string; visible: boolean }[];
  outfits?: { name: string; wornWhen: string; pieces: string[] }[];
  variation?: {
    heightScaleRange: number[];
    girthRange: number[];
    varySlots: string[];
    attachSets: string[][];
    maxVariants: number;
  };
}
interface ShippedManifest {
  schemaVersion: number;
  bootZoneId: string;
  packs: { name: string; zones: string[] }[];
}
/**
 * Only the prank fields these tests read. `heat` is absent on purpose: Pull My Finger omits it in the
 * shipped record and `parsePrankDefinition` derives the delta from the tier, so a test that reached
 * for it would be testing the wrong layer.
 */
interface ShippedPrank {
  id: string;
  displayName: string;
  tier: string;
  flow: string[];
  triggerVerb: string;
  requiredProps: string[];
  allowedZones: string[];
  cooldownSeconds: number;
  points: { base: number };
}

const readPack = <T>(rel: string): T => JSON.parse(readFileSync(join(PACK_ROOT, rel), "utf8")) as T;

const manifest = readPack<ShippedManifest>("manifest.json");
const entranceZones = readPack<{ zones: ShippedZone[] }>("zones/north_entrance.json").zones;
const entranceProps = readPack<{ props: ShippedProp[] }>("props/north_entrance.json").props;
const hallwayZones = readPack<{ zones: ShippedZone[] }>("zones/hallway_north_1.json").zones;
const hallwayProps = readPack<{ props: ShippedProp[] }>("props/hallway_north_1.json").props;
const shippedFlags = readPack<{ flags: Labelled[] }>("world_flags/morning_arrival.json").flags;
const shippedCharacters = readPack<{ characters: ShippedCharacter[] }>("characters/roger.json").characters;
const shippedPranks = [
  ...readPack<{ pranks: ShippedPrank[] }>("pranks/pull_my_finger.json").pranks,
  ...readPack<{ pranks: ShippedPrank[] }>("pranks/fire_alarm.json").pranks,
];

/**
 * Pack-wide views. Every rule that speaks about "the pack" — label uniqueness, spawn ownership,
 * zone ownership, prop-to-zone attachment — has to see both zones, or adding a zone reads as those
 * rules still passing when they have only stopped looking at the new half (CONTENT-002).
 */
const allZones = [...entranceZones, ...hallwayZones];
const allProps = [...entranceProps, ...hallwayProps];

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const must = <T>(value: T | undefined, what: string): T => {
  if (value === undefined) throw new Error(`shipped pack has no ${what}`);
  return value;
};

/** Strict AABB overlap — touching faces (a bank butting a locker) are not an overlap. */
const overlaps = (left: Aabb, right: Aabb): boolean =>
  left.min.x < right.max.x &&
  right.min.x < left.max.x &&
  left.min.y < right.max.y &&
  right.min.y < left.max.y &&
  left.min.z < right.max.z &&
  right.min.z < left.max.z;

/** Inclusive AABB containment (a prop flush with a wall is inside it). */
const within = (inner: Aabb, outer: Aabb): boolean =>
  (["x", "y", "z"] as const).every(
    (axis) =>
      inner.min[axis] >= outer.min[axis] - 1e-9 && inner.max[axis] <= outer.max[axis] + 1e-9,
  );

/** 03 D-502: one meaningful interactable per ~15 s of walking at a 1.2 m/s normal pace. */
const WALK_SPEED_M_PER_S = 1.2;
const D502_SECONDS_PER_INTERACTABLE = 15;

describe("the shipped pack — packages/content/json under the real schemas", () => {
  const report = validateRootWithSchemas(PACK_ROOT, { schemaDir: repoDefaultSchemaDir() });

  it("is found and covers exactly the nine shipped files", () => {
    expect(report.skipped, "packages/content/json exists now that CONTENT-001 has landed").toBe(false);
    expect(report.files).toEqual([
      "characters/roger.json",
      "cutscenes/class_bored.json",
      "manifest.json",
      "pranks/fire_alarm.json",
      "pranks/pull_my_finger.json",
      "props/hallway_north_1.json",
      "props/north_entrance.json",
      "world_flags/morning_arrival.json",
      "zones/hallway_north_1.json",
      "zones/north_entrance.json",
    ]);
  });

  it("has zero errors and only the known pending references as warnings", () => {
    expect(errorsIn(report)).toEqual([]);
    expect(report.manifestFound).toBe(true);
    // CONTENT-001's dangling edge into zone.hallway_north_1 resolved when the hallway record landed
    // (the criterion the flag bought time for). What is left is forward references to records other
    // packets owe: one item record (CORE-005) and the audio/vfx/bark ids PRNK-001's two pranks name
    // (docs/packets/PRNK-001.md Notes 4 lists who owes each). 07 and 05 make a namespaced reference
    // into unshipped content a warning rather than an error, so mid-build the pack still validates.
    expect(warningsIn(report)).toHaveLength(13);
    // The one warning that is not a prank's debt: the locker cache's `contents` edge into CORE-005's
    // item record. Matched by content, not position — `validatePack` pushes issues pass by pass and
    // never sorts them, so inside the cross-reference pass the order is plain file order, which puts
    // `pranks/` before `props/`. 13 total minus the 12 below is this one.
    expect(warningsIn(report).filter((message) => message.includes("item.bottle_rocket"))).toHaveLength(1);

    const prankWarnings = report.issues.filter((issue) => issue.file.startsWith("pranks/"));
    expect(prankWarnings).toHaveLength(12);
    expect([...new Set(prankWarnings.map((issue) => issue.id))].sort()).toEqual([
      "prank.fire_alarm",
      "prank.pull_my_finger",
    ]);
    // Eight distinct ids. `bark.student_panic` is named by two fields and `cue.fire_bell_loop` by two
    // fields, so twelve warnings cover eight ids — the pair below pins the dedupe rule, which is
    // per (record, field, target): one warning per field that names an id, never one per mention.
    expect([...new Set(prankWarnings.map((issue) => referencePair(issue.message)[1]))].sort()).toEqual([
      "bark.student_laugh",
      "bark.student_panic",
      "cue.alarm_ring",
      "cue.cartoon_fart",
      "cue.fire_alarm_pull",
      "cue.fire_bell_loop",
      "vfx.steam_burst",
      "vfx.stink_cloud",
    ]);
    expect(
      prankWarnings
        .filter((issue) => referencePair(issue.message)[1] === "bark.student_panic")
        .map((issue) => referencePair(issue.message)[0])
        .sort(),
    ).toEqual(["npcReactionIds", "reactSteps"]);

    // The other half of the same pass: every reference that does resolve stays quiet, which is what
    // makes the twelve above a debt list rather than noise. `prop.fire_alarm.basic` is declared by
    // props/hallway_north_1.json, and `zone.hallway*` is a matcher, not an id — 04:56's spelling trap,
    // caught as a dangling zone reference would be the validator scolding data that is correct.
    expect(prankWarnings.map((issue) => issue.message).filter((message) => /prop\.|zone\./.test(message))).toEqual(
      [],
    );
  });

  it("shape-checks every record kind the pack ships", () => {
    expect(report.schemaFiles).toEqual([
      "char.schema.json",
      "cutscene.schema.json",
      "flag.schema.json",
      "manifest.schema.json",
      "prank.schema.json",
      "prop.schema.json",
      "zone.schema.json",
    ]);
    // `char.` is covered as of CHAR-001: the schema is named for the prefix, which is what the CLI
    // matches, not for the `character` kind stem. `cutscene.` joins that list in CUT-001, whose
    // cutscene.schema.json mirrors packages/cutscene/src/timeline.ts.
    expect(report.uncoveredPrefixes).toEqual([]);
    expect(report.kindCounts).toEqual({
      "char.": 1,
      "cutscene.": 1,
      "flag.": 1,
      "prank.": 2,
      "prop.": 26,
      "zone.": 2,
    });
  });

  it("ships the two prank records 08:436 names, scoped to zones that exist", () => {
    expect(shippedPranks.map((prank) => prank.id)).toEqual(["prank.pull_my_finger", "prank.fire_alarm"]);
    expect(shippedPranks.map((prank) => prank.tier)).toEqual(["low", "high"]);
    expect(shippedPranks.map((prank) => prank.triggerVerb)).toEqual(["offer_finger", "pull"]);
    // 04:71 fixes the five-stage membership and both records carry it. 04:89's "recommend Setup is
    // skipped" is data, not a code path: the stage exists and carries no beat of its own.
    for (const prank of shippedPranks) {
      expect(prank.flow).toEqual(["interact", "setup", "trigger", "effect", "react"]);
    }

    // Fire Alarm has to point at a prop the pack actually declares, or the executor refuses it with
    // `not_in_range` in a world where the alarm pull exists (04:60, 04:151).
    const propIds = new Set(allProps.map((entry) => entry.id));
    expect(propIds.has("prop.fire_alarm.basic")).toBe(true);
    for (const prank of shippedPranks) {
      for (const required of prank.requiredProps) {
        expect(propIds.has(required), `${prank.id} requires ${required}, which the pack does not ship`).toBe(
          true,
        );
      }
    }

    // A matcher nothing can match is silent debt: the reference pass cannot see it, because a pattern
    // is not an id. Pull My Finger is everywhere (04:83 "Anywhere" is an empty list), Fire Alarm is
    // the hallways (04:150), and hallway_north_1 is the only hallway this pack has (03 D-302).
    expect(shippedPranks[0]?.allowedZones).toEqual([]);
    const hallwayDeclarations = allZones.filter((declaration) => declaration.id.startsWith("zone.hallway"));
    expect(hallwayDeclarations.map((declaration) => declaration.id)).toEqual(["zone.hallway_north_1"]);
    for (const prank of shippedPranks) {
      for (const matcher of prank.allowedZones) {
        const prefix = matcher.endsWith("*") ? matcher.slice(0, -1) : matcher;
        const matches = allZones.filter((declaration) =>
          matcher.endsWith("*") ? declaration.id.startsWith(prefix) : declaration.id === matcher,
        );
        expect(matches.length, `${prank.id} allows "${matcher}", which names no zone in the pack`).toBeGreaterThan(
          0,
        );
      }
    }
  });


  it("gives every record a unique SCREAMING_SNAKE debug label (05:359)", () => {
    const labels = [...allZones, ...allProps, ...shippedFlags, ...shippedCharacters].map((r) => r.debugLabel);
    expect(labels).toHaveLength(30); // 2 zones + 26 props + 1 flag + 1 character
    for (const label of labels) expect(label).toMatch(/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("boots in north_entrance and claims fresh_session exactly once (03 D-301)", () => {
    expect(manifest.bootZoneId).toBe("zone.north_entrance");
    const claims = allZones.flatMap((zone) =>
      zone.spawnPoints.filter((spawn) => spawn.use === "fresh_session").map(() => zone.id),
    );
    expect(claims).toEqual(["zone.north_entrance"]);
  });

  it("ships exactly one character record, and it is the player (02 D-201)", () => {
    // CHAR-001 is where 02 D-201 stops being a sentence in a document and becomes a property of the
    // pack. validate.ts enforces the one-claim rule pack-wide; restating it against the shipped cast is
    // what makes a second `playerCharacter: true` a red test rather than only a red CLI run.
    const players = shippedCharacters.filter((c) => c.playerCharacter).map((c) => c.id);
    expect(players).toEqual(["char.roger"]);
    expect(shippedCharacters.filter((c) => c.authority)).toEqual([]); // 02: Roger is not an authority
  });

  it("ships Roger as an explicit placeholder: capsule, movement vocabulary, named clips", () => {
    // The three things a later packet has to be able to read without guessing: that the model is not
    // final art (`modelStage`), what body physics may assume (`stance`, GRND-001's handover), and that
    // every clip 02's "Animation needs" list promises is addressable by name (07:368).
    const roger = must(
      shippedCharacters.find((c) => c.id === "char.roger"),
      "char.roger",
    );
    expect(roger.modelStage).toBe("placeholder");
    expect(roger.stance.capsuleRadiusMetres).toBeGreaterThan(0);
    expect(roger.stance.capsuleHalfHeightMetres).toBeGreaterThan(0);
    expect(roger.stance.massKg).toBeGreaterThan(0);
    expect(new Set(roger.movementSet).size).toBe(roger.movementSet.length);
    for (const movement of ["walk", "run", "sprint", "jump", "climb", "vault", "parkour"]) {
      expect(roger.movementSet, `02:75 / D-104 movement ${movement}`).toContain(movement);
    }
    for (const clip of ["idle", "walk", "run", "jump", "climb", "vault"]) {
      expect(roger.animationClips, `clip ${clip} is addressable by name`).toHaveProperty(clip);
    }
    for (const clip of Object.values(roger.animationClips)) {
      expect(clip.states.length).toBeGreaterThan(0);
      expect(typeof clip.loop).toBe("boolean");
    }
  });

  it("cross-checks Roger's prefab against itself: declared slots, declared pieces", () => {
    // CHAR-002's two cross-field rules, which no JSON Schema can state: draft-07 can test an array item
    // against a fixed vocabulary but never against a sibling array. So `attachments[].slot` naming a
    // slot the record does not declare, and `outfits[].pieces` wearing a piece the record does not
    // declare, are pack rules — and both would otherwise reach CHRP-001 as a missing material or a
    // phantom node in the .glb. Slot-name uniqueness lives here too, for the same reason: two `jersey`
    // slots with different colours are schema-clean, and one of them would silently win at bake time.
    const record = must(
      shippedCharacters.find((character) => character.id === "char.roger"),
      "char.roger",
    );
    const prefab = must(record.prefab, "char.roger `prefab`");
    expect(prefab.version, "one version, bumped only with a migration").toBe(1);
    expect(prefab.tier).toBe("named");
    expect(prefab.rig).toBe("biped_v1");
    expect(Object.keys(prefab.proportions)).toHaveLength(14);

    const slotNames = prefab.slots.map((entry) => entry.name);
    expect(new Set(slotNames).size, "no slot name declared twice").toBe(slotNames.length);
    expect(slotNames).toContain("skin");
    for (const attachment of prefab.attachments) {
      expect(
        slotNames,
        `attachment ${attachment.piece} draws colour from declared slot ${attachment.slot}`,
      ).toContain(attachment.slot);
    }
    const declaredPieces = new Set(prefab.attachments.map((entry) => entry.piece));
    for (const outfit of prefab.outfits ?? []) {
      for (const piece of outfit.pieces) {
        expect([...declaredPieces], `outfit ${outfit.name} wears declared piece ${piece}`).toContain(piece);
      }
    }
    // The machine half and the prose half are the same pair of outfits: same names, same contexts, same
    // order. Record-level `outfits` stays the readable item list, `prefab.outfits` is what the renderer
    // toggles, and the twin is only worth having if a name cannot drift from one side to the other
    // (02:60-68, D-203).
    expect(
      (prefab.outfits ?? []).map((outfit) => `${outfit.name}:${outfit.wornWhen}`),
      "prefab.outfits mirrors the record's outfits entry for entry",
    ).toEqual(record.outfits.map((outfit) => `${outfit.name}:${outfit.wornWhen}`));
    expect(prefab.attachments.find((entry) => entry.piece === "apron")?.visible, "D-203").toBe(false);

    // And the same two rules for the half of the block no shipped record populates yet. docs/ws2/05's
    // `varySlots` subset rule and `attachSets` rule are both cross-array, so neither is stateable in
    // draft-07; writing them here over EVERY prefab rather than only over Roger means CHAR-004's four
    // generic records are checked the moment they land instead of the first time someone reads the doc.
    for (const character of shippedCharacters) {
      const block = character.prefab;
      if (block === undefined) continue;
      const declared = new Set(block.slots.map((entry) => entry.name));
      const pieces = new Set(block.attachments.map((entry) => entry.piece));
      for (const slotName of block.variation?.varySlots ?? []) {
        expect([...declared], `${character.id} varies declared slot ${slotName}`).toContain(slotName);
        expect(slotName, `${character.id} may not vary its skin`).not.toBe("skin");
      }
      for (const attachSet of block.variation?.attachSets ?? []) {
        for (const piece of attachSet) {
          expect([...pieces], `${character.id} varies declared piece ${piece}`).toContain(piece);
        }
      }
    }
  });

  it("gives a prefab to no record the validator does not read", () => {
    // The two ways this block rots silently: a `prefab` on a kind that has no use for one — a prop with
    // body proportions nothing loads — and a `prefab` in a file the loader never opens, which reads
    // exactly like "that character has no prefab". The file list answers the second; pinning which
    // records carry one answers the first. `["char.roger"]` is this packet's line, and CHAR-004 moves
    // it on purpose with four generic records rather than anything drifting into place by accident.
    const characterFiles = readdirSync(join(PACK_ROOT, "characters"))
      .filter((file) => file.endsWith(".json"))
      .sort();
    const carrying = characterFiles.flatMap((file) =>
      (
        JSON.parse(readFileSync(join(PACK_ROOT, "characters", file), "utf8")) as {
          characters: ShippedCharacter[];
        }
      )
        .characters.filter((character) => character.prefab !== undefined)
        .map((character) => character.id),
    );
    expect(carrying).toEqual(["char.roger"]);
    for (const file of characterFiles) {
      expect(report.files, `validator opens characters/${file}`).toContain(`characters/${file}`);
    }
    const strays = report.files
      .filter((file) => !file.startsWith("characters/"))
      .filter(
        (file) => JSON.stringify(JSON.parse(readFileSync(join(PACK_ROOT, file), "utf8"))).includes('"prefab"'),
      );
    expect(strays, "no zone, prop, flag, prank or cutscene record carries a prefab").toEqual([]);
  });

  it("puts an interactable inside the boot walk (03 D-502)", () => {
    const bootZone = must(
      entranceZones.find((zone) => zone.id === manifest.bootZoneId),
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

    const alongTheWalk = entranceProps.filter(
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

  it("opens the hallway with one doorway and one D-502 leg of interactables (03 D-502)", () => {
    // 03 D-502 is one meaningful interaction per ~15 s of walking, which at 1.2 m/s is 18 m of
    // corridor. This is the game's first real 48 m run, so the packet's density promise has to be
    // a testable claim rather than prose: the doorway is one doorway (not two, per 05's rule that
    // zones connect through named door zones), the first 25 m off it carry three interactables, and
    // the far half of the spine is not empty.
    const hallway = must(hallwayZones[0], "hallway zone");
    const doorway = must(
      entranceZones[0]?.connections.find((edge) => edge.toZoneId === "zone.hallway_north_1"),
      "north-entrance edge into the hallway",
    );
    const arrival = must(
      hallway.spawnPoints.find((point) => point.name === "from_north_doors"),
      "hallway arrival spawn",
    );

    expect(distance(doorway.position, arrival.position)).toBeLessThanOrEqual(2);

    const legRadius = 25; // ~20 s of walking: one D-502 leg's worth of hallway
    const near = hallwayProps.filter(
      (prop) => prop.interactable && distance(arrival.position, prop.position) <= legRadius,
    );
    expect(near.length).toBeGreaterThanOrEqual(3);

    const midway = (hallway.bounds.min.z + hallway.bounds.max.z) / 2;
    const farHalf = hallwayProps.filter(
      (prop) => prop.interactable && prop.position.z > midway,
    );
    expect(farHalf.length).toBeGreaterThanOrEqual(2);
  });

  it("keeps the hallway a blockout: props inside the zone, no two in one volume", () => {
    // The packet's deliverable is a *blockout*, and "Hallways and Locker Banks" (05) only means
    // something if the locker banks occupy wall space nothing else claims. validateContentRoot
    // enforces this now too (packet Notes 6); the arithmetic is restated here because a pack that
    // only passes its own checker has not really been checked.
    const box = must(hallwayZones[0], "hallway zone").bounds;
    for (const prop of hallwayProps) {
      expect(
        within(prop.bounds, box),
        `${prop.id} bounds ${JSON.stringify(prop.bounds)} fall outside ${JSON.stringify(box)}`,
      ).toBe(true);
    }
    for (let left = 0; left < hallwayProps.length; left += 1) {
      for (let right = left + 1; right < hallwayProps.length; right += 1) {
        const a = must(hallwayProps[left], "prop");
        const b = must(hallwayProps[right], "prop");
        expect(overlaps(a.bounds, b.bounds), `${a.id} and ${b.id} claim one volume`).toBe(false);
      }
    }
  });

  it("ships the slice: lockers, the rocket locker, the alarm, the bucket, two speakers", () => {
    // 08:436 names this content. A criterion the tests cannot ask for is one a reviewer has to
    // eyeball, so the ids are pinned rather than "some locker exists" — and each id is a hook
    // point a later packet (PRANKS-001/002, SYSTEMS-003, STUNTS-001) will have to hit exactly.
    const byId = new Map(allProps.map((prop) => [prop.id, prop]));
    const rocket = must(byId.get("prop.locker.bottle_rocket_cache_a"), "bottle rocket locker");
    expect(rocket.contents).toContain("item.bottle_rocket"); // 05:177 "Bottle Rockets x4"
    expect(rocket.requiredVerb).toBe("E"); // 04:341
    expect(byId.get("prop.fire_alarm.basic")?.hooks?.on_interact).toBe("prank.fire_alarm");
    const bucket = must(byId.get("prop.vehicle.mop_bucket_hallway_01"), "mop bucket");
    expect(bucket.kind).toBe("vehicle"); // prop.schema.json's only movable class — no new field
    expect(Object.keys(bucket.hooks ?? {}).sort()).toEqual(["on_exit", "on_mount", "on_push"]);
    expect(hallwayProps.filter((prop) => prop.kind === "pa_speaker").length).toBeGreaterThanOrEqual(2);
    expect(
      hallwayProps.filter((prop) => prop.kind === "locker" && prop.interactable).length,
      "at least two individually selectable lockers",
    ).toBeGreaterThanOrEqual(2);
    for (const bank of hallwayProps.filter(
      (prop) => prop.kind === "locker" && !prop.interactable,
    )) {
      expect(bank.tags, `${bank.id} is bank filler`).toContain("visual_only");
    }
    expect(byId.get("prop.stairwell.north_1")?.kind).toBe("stairwell"); // CONTENT-002 CCR-1 enum member
  });

  it("writes records only into directories the package layout declares", () => {
    // The directory half of @rbr2/content's layout contract. The declared table itself is asserted
    // in packages/content/src/index.test.ts; the CLI may not import @rbr2/content (Notes 1: the
    // eslint boundary admits only @rbr2/shared), so the shipped shape is pinned here as literals.
    // CONTENT_DIRS declares these six plus the three kinds whose data no packet has authored yet
    // (stunts, challenges, barks). `cutscenes/` is CUT-001's: json/cutscenes/class_bored.json is the
    // pack's first timeline, shape-checked by cutscene.schema.json.
    const dirs = new Set(report.files.map((file) => dirname(file)).filter((dir) => dir !== "."));
    expect([...dirs].sort()).toEqual([
      "characters",
      "cutscenes",
      "pranks",
      "props",
      "world_flags",
      "zones",
    ]);
  });

  it("owns every declared zone in exactly one pack", () => {
    const owned = manifest.packs.flatMap((pack) => pack.zones);
    expect(owned.sort()).toEqual(allZones.map((zone) => zone.id).sort());
    expect(new Set(owned).size).toBe(owned.length);
  });

  it("leaves every non-boot reference resolved or explicitly pending", () => {
    // No prop may point at a zone the pack does not ship.
    const zoneIds = new Set(allZones.map((zone) => zone.id));
    for (const prop of allProps) expect(zoneIds.has(prop.zoneId)).toBe(true);
    // And CONTENT-002 closed the pack's last dangling edge: the entrance's south doorway, which
    // CONTENT-001 left pointing at an unwritten zone, now has a record to load (08:203 criterion).
    const edges = allZones.flatMap((zone) => zone.connections.map((edge) => edge.toZoneId));
    expect(edges.length).toBeGreaterThanOrEqual(2);
    for (const edge of edges) expect(zoneIds.has(edge), `connection to ${edge}`).toBe(true);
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

  /*
   * Blockout geometry — the rules CONTENT-002 added, and the ones that turn a zone record into a
   * floor plan. "Hallways and Locker Banks" (05) promises locker banks that occupy wall space and
   * a 40-60 m spine; none of that is checkable while records carry no volumes, so these four cases
   * are what keep a later zone from authoring a fire alarm inside a bank of lockers.
   */

  const bank = {
    id: "prop.locker_bank_a",
    displayName: "Locker Bank A",
    debugLabel: "LOCKER_BANK_A",
    kind: "locker",
    zoneId: "zone.lobby",
    floor: 1,
    position: v(0.25, 0.5, 10),
    bounds: { min: v(0, 0, 8), max: v(0.5, 1.9, 12) },
    interactable: false,
  };

  const packWith = (files: Record<string, string>): ValidationReport =>
    validateRootWithSchemas(fixtureRoot(packFiles(files)), { schemaDir: repoDefaultSchemaDir() });

  it("accepts props whose volumes abut rather than overlap", () => {
    // Two banks sharing the face z = 12 is how a 34-bank hallway is actually authored: sharing a
    // boundary is fine, sharing the interior is not.
    const second = {
      ...bank,
      id: "prop.locker_bank_b",
      debugLabel: "LOCKER_BANK_B",
      position: v(0.25, 0.5, 14),
      bounds: { min: v(0, 0, 12), max: v(0.5, 1.9, 16) },
    };
    const report = packWith({ "props/lockers.json": json([bank, second]) });
    expect(errorsOf(report).map((issue) => issue.message)).toEqual([]);
  });

  it("rejects a prop whose volume reaches outside the zone that owns it", () => {
    const report = packWith({
      "props/lockers.json": json({ ...bank, bounds: { min: v(0, 0, 8), max: v(0.5, 1.9, 22) } }),
    });
    const messages = errorsOf(report).map((issue) => issue.message);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("are not inside zone.lobby's bounds");
  });

  it("rejects a prop standing in a zone it does not belong to", () => {
    const report = packWith({ "props/lockers.json": json({ ...bank, position: v(30, 0.5, 10) }) });
    const messages = errorsOf(report).map((issue) => issue.message);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("position (30, 0.5, 10) is outside zone.lobby's bounds");
  });

  it("rejects two props in one zone claiming the same volume", () => {
    const twin = {
      ...bank,
      id: "prop.fire_alarm_a",
      displayName: "Fire Alarm",
      debugLabel: "FIRE_ALARM_A",
      kind: "fire_alarm",
      position: v(0.25, 1.4, 10),
      bounds: { min: v(0, 1.2, 9.5), max: v(0.3, 1.6, 10.5) },
    };
    const report = packWith({ "props/alarm.json": json([bank, twin]) });
    const messages = errorsOf(report).map((issue) => issue.message);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("overlap prop.locker_bank_a's bounds");
    expect(messages[0]).toContain("in zone.lobby");
  });

  it("rejects a spawn or doorway outside its own zone's bounds", () => {
    const skewed = {
      ...lobby,
      connections: [{ toZoneId: "zone.north_entrance", position: v(-4, 0, 1) }],
      spawnPoints: [{ name: "in_the_wall", position: v(12, 0, 26), yawRadians: 0 }],
    };
    const report = packWith({ "zones/lobby.json": json(skewed) });
    const messages = errorsOf(report).map((issue) => issue.message);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('spawn point "in_the_wall" at (12, 0, 26) is outside bounds');
    expect(messages[1]).toContain('connection to "zone.north_entrance" at (-4, 0, 1) is outside bounds');
  });
});
