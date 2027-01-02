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
  CONTAINMENT_REQUIRED_ZONE_IDS,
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

describe("validateContentRoot — character placement (PLY-005)", () => {
  // `plaza_south` is deliberately outside `CONTAINMENT_REQUIRED_ZONE_IDS`: this block is about where a
  // character stands, and the floor-coverage probes would report on the same zone for unrelated reasons.
  const PLAZA_BOUNDS = { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 4, z: 8 } };

  function packWithCast(cast: Record<string, unknown>[]): Record<string, string> {
    const files: Record<string, string> = {
      "manifest.json": manifestBody({
        bootZoneId: "zone.plaza_south",
        packs: [{ name: "plaza_south_v0", zones: ["zone.plaza_south"] }],
      }),
      "zones/plaza_south.json": zone("zone.plaza_south", { bounds: PLAZA_BOUNDS }),
    };
    for (const entry of cast) {
      files[`characters/${String(entry.id).slice("char.".length)}.json`] = json(entry);
    }
    return files;
  }

  /** One NPC record standing at (x, z) on the floor of `zoneId` — the shape `char.schema.json` describes. */
  const placedAt = (id: string, zoneId: string, x: number, z: number): Record<string, unknown> => ({
    id,
    playerCharacter: false,
    placement: { zoneId, position: { x, y: 0, z }, yawRadians: -1.5708 },
  });

  it("accepts a character placed on the floor of a declared zone", () => {
    const report = validatePack(fixtureRoot(packWithCast([placedAt("char.hall_monitor", "zone.plaza_south", 4, 6)])));
    expect(errorsIn(report)).toEqual([]);
  });

  it("stays silent about a cast record that carries no placement", () => {
    // Four of the five shipped records are cast, not placed — dialogue, barks and prank reaction ids.
    // Nothing about them is a position, so the rule must not demand one.
    const report = validatePack(fixtureRoot(packWithCast([{ id: "char.transfer_student", playerCharacter: false }])));
    expect(errorsIn(report)).toEqual([]);
  });

  it("errors when a placed character names a zone the pack never declares", () => {
    const report = validatePack(
      fixtureRoot(packWithCast([placedAt("char.hall_monitor", "zone.courtyard_east", 4, 6)])),
    );
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.file).toBe("characters/hall_monitor.json");
    expect(issue?.id).toBe("char.hall_monitor");
    expect(issue?.message).toContain('placement.zoneId "zone.courtyard_east" names no declared zone');
  });

  it("names the missing zone once, not again as an unresolved reference", () => {
    // Pass 4 reads every string a record carries as a candidate reference, so a placement's `zoneId` is a
    // zone id it would meet — as `field "placement" references "zone.courtyard_east"`, one more line
    // about a typo the rule above already reported with the character and the coordinate attached. Pass 4
    // skips the field for that reason (see `REFERENCE_UNCHECKED_FIELDS`).
    const report = validatePack(
      fixtureRoot(packWithCast([placedAt("char.hall_monitor", "zone.courtyard_east", 4, 6)])),
    );
    expect(warningsIn(report).filter((message) => message.includes("zone.courtyard_east"))).toEqual([]);
  });

  it("errors when a placed character stands outside its own zone's bounds", () => {
    // Streaming loads a zone by its bounds (07 "Zone streaming"): a figure authored 50 m down the line
    // belongs to no load, and the shell would still put it there.
    const report = validatePack(
      fixtureRoot(packWithCast([placedAt("char.hall_monitor", "zone.plaza_south", 54, 6)])),
    );
    const [issue] = errorsOf(report);
    expect(errorsOf(report)).toHaveLength(1);
    expect(issue?.id).toBe("char.hall_monitor");
    expect(issue?.message).toContain("placement.position");
    expect(issue?.message).toContain("is outside zone.plaza_south's bounds");
  });

  it("treats a point on the zone boundary as inside it", () => {
    // `vecWithin` is inclusive because zone walls are shared; a character standing against one is placed,
    // not authored into the void.
    const report = validatePack(
      fixtureRoot(packWithCast([placedAt("char.hall_monitor", "zone.plaza_south", 0, 8)])),
    );
    expect(errorsIn(report)).toEqual([]);
  });

  it("has a placed character in the shipped pack, and reports it clean", () => {
    // The rule is only as good as the record that exercises it: `char.generic_hall_monitor` is the figure
    // PLY-005 makes load-bearing, so the real pack has to carry at least one placement and carry it legally.
    const authorities = JSON.parse(
      readFileSync(join(PACK_ROOT, "characters", "generic_authorities.json"), "utf8"),
    ) as { characters: { id: string; placement?: unknown }[] };
    const placedIds = authorities.characters
      .filter((record) => typeof record.placement === "object" && record.placement !== null)
      .map((record) => record.id);
    expect(placedIds).toContain("char.generic_hall_monitor");
    const report = validateRootWithSchemas(PACK_ROOT, { schemaDir: repoDefaultSchemaDir() });
    // A placement is a field, not a record: the pack's rough count (`recordCount` — every object the
    // walker met, which CONTENT-001 note 7 already warns is not a record tally) has to be unchanged by
    // this packet, which is why `recordsIn` skips the `placement` subtree.
    //
    // CUT-002 does change it, and by exactly its own file: `json/cutscenes/pause_catch.json` is nine
    // objects — the file's wrapper, the record inside it, and the seven steps — none of them a placement, so
    // the canary above still reads clean at the new number.
    //
    // AUTH-001 changes it again, by three: `zone.hallway_north_1`'s `patrol` block is the patrol object and
    // its two waypoints (D-747 puts the route in the record). None of the three declares an id, so the
    // declared-record tally — the number the manifest and every id assertion in this file read — is unchanged;
    // what moved is the walker's footfall count, which CONTENT-001 note 7 already says not to read as records.
    //
    // BARK-001 moves it by fourteen: twelve records (five barks, seven cues) plus the two wrapped documents
    // holding them, which the walker meets as objects too — the same reason `props.json`'s document counts.
    // None of the fourteen is a placement, so the canary above still reads clean at the new number.
    //
    // CRWD-002 moves it by fifty-four: three crowd records (`char.generic_student_a|b|c`, CR-5-5) at eighteen
    // objects each — the record plus everything nested in it, which is what `char.generic_student` already
    // weighs. None of the three is a placement, so the canary above still reads clean at the new number.
    //
    // BARK-002 moves it by two: `json/barks/contact_reactions.json` is one wrapped document holding one
    // bark record (`bark.student_apologize`, D-763's contact line) — the same shape BARK-001 counted.
    //
    // VIS-003 moves it by forty-five: nine courtyard prop records (`prop.planter.*`, `prop.shrub.*`,
    // `prop.bench.*`, `prop.bollard.*`) at the five objects each weighs under the walker — the record, its
    // position, its bounds, and the two corner objects inside those bounds. Nine records, no new file, no
    // new placement: the canary above still reads clean at the new number.
    expect(report.recordCount).toBe(573);
    expect(
      errorsOf(report)
        .filter((issue) => issue.message.includes("placement."))
        .map((issue) => `${String(issue.id)}: ${issue.message}`),
    ).toEqual([]);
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
  /** 02:67 / 03:32 — read by CHAR-003 to cross-check the carried backpack against the prefab. */
  carriedItems?: string[];
  animationClips: Record<string, { states: string[]; loop: boolean }>;
  /** Optional here because it is optional in the schema — CHAR-002 keeps every older record legal. */
  prefab?: ShippedPrefab;
  /**
   * CHAR-004 reads these too. Optional because the CHAR-001/003 assertions never touched them and
   * `readPack` casts rather than validates: `role`/`species`/`tags` are what the generic block checks
   * against 02's roster columns, and `ageYears`/`silhouette`/`colorIdentity` are checked for *absence* —
   * 02's age column says TODO for every generic row and 06:195 makes the silhouette test named-only.
   */
  displayName?: string;
  role?: string;
  species?: string;
  tags?: string[];
  ageYears?: number;
  silhouette?: unknown;
  colorIdentity?: unknown;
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

/**
 * The dotted paths of every string value in a record that names a `char.generic_*` id.
 *
 * AUTH-001 turned "does a non-character record reference a generic?" from a file question into a field question —
 * `zones/hallway_north_1.json` now legitimately names one — so the ban in the clip test is stated per path, and a
 * string-matching grep over the whole file is no longer precise enough to allow exactly one edge.
 */
function genericReferencePaths(value: unknown, prefix = ""): string[] {
  if (typeof value === "string") return value.startsWith("char.generic_") ? [prefix] : [];
  if (Array.isArray(value)) return value.flatMap((item, index) => genericReferencePaths(item, `${prefix}[${index}]`));
  if (value !== null && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) =>
      genericReferencePaths(item, prefix === "" ? key : `${prefix}.${key}`),
    );
  }
  return [];
}

const manifest = readPack<ShippedManifest>("manifest.json");
const entranceZones = readPack<{ zones: ShippedZone[] }>("zones/north_entrance.json").zones;
const entranceProps = readPack<{ props: ShippedProp[] }>("props/north_entrance.json").props;
const hallwayZones = readPack<{ zones: ShippedZone[] }>("zones/hallway_north_1.json").zones;
const hallwayProps = readPack<{ props: ShippedProp[] }>("props/hallway_north_1.json").props;
const shippedFlags = readPack<{ flags: Labelled[] }>("world_flags/morning_arrival.json").flags;
/** CHAR-004's generic tier: 06:191-193's cast, in the two files 07:275-276 names. */
const genericAuthorities = readPack<{ characters: ShippedCharacter[] }>(
  "characters/generic_authorities.json",
).characters;
const genericStudents = readPack<{ characters: ShippedCharacter[] }>(
  "characters/generic_students.json",
).characters;
const genericCharacters = [...genericAuthorities, ...genericStudents];

/**
 * The whole shipped cast, in the order `readdirSync` sorts the character files to.
 *
 * CHAR-001 wrote this as `readPack("characters/roger.json")` because Roger was the cast. CHAR-004 adds
 * the two generic files, and widening the one list rather than adding a second is what makes the rules
 * below read as they are meant to: the one-player rule sees every record that could claim the crown, and
 * the cross-array prefab loop at the end of the CHAR-002 block — whose own comment says it exists so
 * "CHAR-004's four generic records are checked the moment they land" — actually sees them.
 */
const shippedCharacters = [
  ...genericCharacters,
  ...readPack<{ characters: ShippedCharacter[] }>("characters/roger.json").characters,
];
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

/* Colour helpers for the shipped prefab's slot table. `prefab.slots[].color` is a six-digit sRGB hex
 * (char.schema.json's `prefabSlot.color`), and 02:68 gives Roger exactly two colours to work with, so
 * the character tests below ask which family each slot falls in rather than trusting a hex literal. */
type Rgb = readonly [number, number, number];
const rgbOf = (hex: string): Rgb => {
  const digits = /^#([0-9A-Fa-f]{6})$/.exec(hex);
  if (digits === null) throw new Error(`"${hex}" is not a six-digit sRGB hex`);
  const packed = Number.parseInt(digits[1] ?? "", 16);
  return [((packed >> 16) & 255) / 255, ((packed >> 8) & 255) / 255, (packed & 255) / 255];
};
/** The orange half of 02:68: red-dominant and far from neutral, so #E64100 in, #F2F0EA out. */
const isOrange = ([r, g, b]: Rgb): boolean => r >= 0.55 && r - b >= 0.5 && g <= r * 0.55;
/** The black half of 02:68: no channel above 0.16, so it reads as black rather than as a dark hue. */
const isNearBlack = ([r, g, b]: Rgb): boolean => Math.max(r, g, b) <= 0.16;
/** An orange that has been muted — the reading for a fur coat rather than for a painted garment. */
const isWarmBrown = ([r, g, b]: Rgb): boolean => r > g && g > b && r >= 1.8 * b && r <= 0.8;
/** Canvas/linen: near-white, used here only to name the apron as an exception. */
const isNearWhite = ([r, g, b]: Rgb): boolean => Math.min(r, g, b) >= 0.85;

describe("the shipped pack — packages/content/json under the real schemas", () => {
  const report = validateRootWithSchemas(PACK_ROOT, { schemaDir: repoDefaultSchemaDir() });

  it("is found and covers exactly the sixteen shipped files", () => {
    expect(report.skipped, "packages/content/json exists now that CONTENT-001 has landed").toBe(false);
    expect(report.files).toEqual([
      // BARK-001's two documents join at the front: one file for the bark kind, one for the cue kind,
      // each a wrapped pack document (`{ "barks": [...] }` / `{ "cues": [...] }`) rather than one file
      // per record, which is how every multi-record kind in this pack is stored. BARK-002's contact
      // reactions join above them in file order — the pack's second bark document.
      "barks/contact_reactions.json",
      "barks/prank_reactions.json",
      // CHAR-004's two generic files join the list (07:275-276 names both), which is also why the count
      // in the title moved: it is the whole pack's file count, not one packet's.
      "characters/generic_authorities.json",
      "characters/generic_students.json",
      "characters/roger.json",
      "cues/prank_effects.json",
      "cutscenes/class_bored.json",
      // CUT-002's timeline joins in file order: the pack's second cutscene file, and the first one with
      // a trigger wired (`busted.started` -> apps/web/src/cutscene-trigger.ts).
      "cutscenes/pause_catch.json",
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
    // packets owe: one item record (CORE-005) and the two vfx ids PRNK-001's two pranks name
    // (docs/packets/PRNK-001.md Notes 4 lists who owes each). 07 and 05 make a namespaced reference
    // into unshipped content a warning rather than an error, so mid-build the pack still validates.
    //
    // BARK-001 retired the other ten of the thirteen this test used to count: every `bark.*` and
    // `cue.*` id the two prank records name is now a record of its own, so the debt list is what
    // AUDIO-100 never owned and D-753 never let the prank packets absorb — the vfx ids (D-744, RNDR)
    // and the item record (CORE-005).
    expect(warningsIn(report)).toHaveLength(3);
    // The one warning that is not a prank's debt: the locker cache's `contents` edge into CORE-005's
    // item record. Matched by content, not position — `validatePack` pushes issues pass by pass and
    // never sorts them, so inside the cross-reference pass the order is plain file order, which puts
    // `pranks/` before `props/`. 3 total minus the 2 below is this one.
    expect(warningsIn(report).filter((message) => message.includes("item.bottle_rocket"))).toHaveLength(1);

    const prankWarnings = report.issues.filter((issue) => issue.file.startsWith("pranks/"));
    expect(prankWarnings).toHaveLength(2);
    expect([...new Set(prankWarnings.map((issue) => issue.id))].sort()).toEqual([
      "prank.fire_alarm",
      "prank.pull_my_finger",
    ]);
    // Two warnings, two distinct ids, one per prank: the vfx half of each record's `effectSteps`.
    expect([...new Set(prankWarnings.map((issue) => referencePair(issue.message)[1]))].sort()).toEqual([
      "vfx.steam_burst",
      "vfx.stink_cloud",
    ]);
    // The half of the debt list BARK-001 paid off: the audio ids stay out of the ledger now, which is
    // the assertion that catches a bark/cue record being renamed or deleted out from under a prank —
    // the reference would go dangling again, and this line would be the first to say so.
    expect(
      prankWarnings.map((issue) => referencePair(issue.message)[1]).filter((target) => /^(bark|cue)\./.test(target)),
    ).toEqual([]);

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
      "bark.schema.json",
      "char.schema.json",
      "cue.schema.json",
      "cutscene.schema.json",
      "flag.schema.json",
      "manifest.schema.json",
      "prank.schema.json",
      "prop.schema.json",
      "zone.schema.json",
    ]);
    // `char.` is covered as of CHAR-001: the schema is named for the prefix, which is what the CLI
    // matches, not for the `character` kind stem. `cutscene.` joins that list in CUT-001, whose
    // cutscene.schema.json mirrors packages/cutscene/src/timeline.ts. `bark.` and `cue.` join in
    // BARK-001, for the same reason — the files are named for the prefixes D-753 settles, not for a
    // plural kind stem, and the two prefixes are also the only ones whose schema has to be allowed to
    // go missing (packages/content/src/index.ts:453): AUDIO-100 shipped the audio bus without them.
    expect(report.uncoveredPrefixes).toEqual([]);
    expect(report.kindCounts).toEqual({
      // BARK-001 (D-753): the two kinds the prank pack's react/effect ids finally have somewhere to
      // point at. Records, not files — each kind is one wrapped document here, as with `cutscene.`.
      // 5 → 6 in BARK-002: `bark.student_apologize`, D-763's contact-trigger line, lands in
      // `barks/contact_reactions.json` — the pack's second bark document, one record inside it.
      "bark.": 6,
      // 1 → 5 in CHAR-004: `char.` counts records, not files, so the two new files add four.
      // 5 → 8 in CRWD-002 (CR-5-5, D-761): the three crowd bodies are three records, and a record with its
      // own proportions is the unit the crowd deals over — see the pool assertion in the CHAR-004 block.
      "char.": 8,
      "cue.": 7,
      // 1 → 2 in CUT-002: `cutscene.pause_catch` is the pack's second timeline. Records, not files —
      // each cutscene file here happens to hold exactly one.
      "cutscene.": 2,
      "flag.": 1,
      "prank.": 2,
      // 26 → 52 in WRLD-003: both zones' floor slabs and perimeter walls landed as records, which is
      // what the containment pass in `validate.ts` probes. The split is 14 `floor` + 12 `wall` plus the
      // 26 the pack already shipped; `world-colliders.ts` turns 51 of them into bodies — and at that point
      // the bus stop was the pack's only `decoration`.
      // 52 → 61 in VIS-003: the courtyard's green/entrance dressing (D-A02) — two planters, three shrubs,
      // a two-record bench, two bollards. All nine are `decoration`, so the collider count stays 51 of 61.
      "prop.": 61,
      "zone.": 2,
    });
  });

  it("keeps the validator's contained-zone list equal to the shipped zones (WRLD-003)", () => {
    // The floor-coverage and edge probes are keyed on `CONTAINMENT_REQUIRED_ZONE_IDS` rather than on
    // "every zone that exists", which makes that list load-bearing: a third zone that ships contained
    // but is not listed would never be probed, and a zone demoted to open-air would still be held to a
    // promise nobody means to keep. Today both shipped zones are contained — 03 D-301 boots the player
    // in the north entrance and D-305 streams the hallway beside it — so plain equality is the
    // assertion, and a zone arriving or leaving it has to be a decision rather than an oversight.
    expect([...CONTAINMENT_REQUIRED_ZONE_IDS].sort()).toEqual(allZones.map((zone) => zone.id).sort());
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
    // 30 → 34 in CHAR-004: the four generic records join Roger, and the count is the packet's own
    // arithmetic ("Debug labels ... uniqueness grows to 34"), so a fifth generic would trip it.
    // 34 → 60 in WRLD-003: the twenty-six containment records (floor slabs, perimeter walls, strip
    // floors) each need their own label, so the arithmetic is now 2 zones + 52 props + 1 flag + 5
    // characters.
    // 60 → 63 in CRWD-002: the three crowd bodies (CR-5-5) are three more records, and a shared body is not
    // a shared label — the overlay names whichever one a lane was dealt.
    // 63 → 72 in VIS-003: the nine courtyard dressing records each carry their own label, so the arithmetic
    // is now 2 zones + 61 props + 1 flag + 8 characters.
    expect(labels).toHaveLength(72); // 2 zones + 61 props + 1 flag + 8 characters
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

  it("ships exactly one character record as the player, and no named record as an authority (02 D-201)", () => {
    // CHAR-001 is where 02 D-201 stops being a sentence in a document and becomes a property of the
    // pack. validate.ts enforces the one-claim rule pack-wide; restating it against the shipped cast is
    // what makes a second `playerCharacter: true` a red test rather than only a red CLI run.
    const players = shippedCharacters.filter((c) => c.playerCharacter).map((c) => c.id);
    expect(players).toEqual(["char.roger"]);
    // The second half was, in CHAR-001, `filter(c => c.authority)` on a one-record cast: `[]`, because
    // Roger is not an authority. CHAR-004 ships four generics and three of them are authorities — that is
    // 02:30-33's Role column read straight, and D-201 constrains the *player*, never authority. So the
    // rule is restated on the boundary it actually sits on: authority belongs to the generic tier alone
    // until a named packet (CHAR-005's Beulah, CHAR-006's Mrs. Fortuna) claims one.
    expect(
      shippedCharacters
        .filter((c) => c.authority)
        .map((c) => c.id)
        .sort(),
    ).toEqual(["char.generic_hall_monitor", "char.generic_principal", "char.generic_teacher"]);
    expect(
      genericCharacters.filter((c) => c.id === "char.generic_student").map((c) => c.authority),
      "02:34: the student crowd carries no authority",
    ).toEqual([false]);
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

  /* -------------------------------------------------------------------------- */
  /* CHAR-003: the prefab carries a body, not a shape contract.                   */
  /*                                                                              */
  /* CHAR-002 shipped these keys at round numbers with every slot the same grey,  */
  /* which is what a schema needs and what a character is not. Here the same       */
  /* keys answer 06:150's priorities — "orangutan arms, sideways cap, orange      */
  /* jersey block, loose limbs" — against the one hard anchor the record already  */
  /* owns: `stance`, whose capsule is 1.9 m tip-to-tip and 0.7 m across. Every     */
  /* threshold below is arithmetic, and docs/packets/CHAR-003.md maps each number */
  /* to the canon line (or names it a labelled placeholder where 06 is silent).    */
  /* -------------------------------------------------------------------------- */

  const roger = (): ShippedCharacter =>
    must(shippedCharacters.find((character) => character.id === "char.roger"), "char.roger");
  const prefab = (): ShippedPrefab => must(roger().prefab, "char.roger `prefab`");
  const proportion = (key: string): number => must(prefab().proportions[key], `proportions.${key}`);

  it("keeps Roger's body inside the capsule his own physics runs on", () => {
    // GRND-001 handed `stance` over as the sizing anchor, and `entity-visuals.ts:63-72` plus Rapier both
    // read a capsule tip-to-tip: 2 * (0.6 + 0.35) = 1.9 m tall, 0.7 m across. The visual may be smaller
    // than that and may not be larger — a mesh taller than its collider puts a head through a doorway
    // the collider cleared, and one wider than 2r puts a shoulder through a wall the body can pass.
    const stance = roger().stance;
    const capsuleHeight = 2 * (stance.capsuleHalfHeightMetres + stance.capsuleRadiusMetres);
    expect(capsuleHeight).toBeCloseTo(1.9, 5);
    // 06:146 fixes Roger as a fourteen-year-old orangutan teen and no height with it, so the window is
    // the packet's: a 1.7 m floor, and enough collider headroom left over for the sideways cap (06:147)
    // that hangs off the top socket of the head node.
    expect(proportion("heightMetres")).toBeGreaterThanOrEqual(1.7);
    expect(proportion("heightMetres")).toBeLessThan(capsuleHeight);
    // Limbs hanging at rest stay inside the collider: the outer edge of the shoulder line plus the
    // arm's own girth, and the same pair for hips and legs.
    expect(proportion("shoulderWidthMetres") / 2 + proportion("armRadiusMetres")).toBeLessThanOrEqual(
      stance.capsuleRadiusMetres,
    );
    expect(proportion("hipWidthMetres") / 2 + proportion("legRadiusMetres")).toBeLessThanOrEqual(
      stance.capsuleRadiusMetres,
    );
    // Feet run heel-to-toe along ±Z from the origin between them, so the radius bounds them too.
    expect(proportion("footLengthMetres")).toBeLessThanOrEqual(stance.capsuleRadiusMetres);
    // "Orange jersey block" (06:150) is a block: the shoulders are the widest mass and the hips are
    // narrower than them. `bellyMetres` is 0 because the girth dial belongs elsewhere — 06:171 gives
    // the heavy build to Fat Freddy and 06:189 makes girth a generic-tier range, neither of which is
    // Roger, who is a fourteen-year-old with a loose-limbed silhouette (02:62).
    expect(proportion("shoulderWidthMetres")).toBeGreaterThan(proportion("hipWidthMetres"));
    expect(proportion("bellyMetres")).toBe(0);
  });

  it("keeps his height the sum of his parts — 05:27's window, satisfied before the converter asks", () => {
    // char.schema.json's `prefabProportions` description names this rule and assigns it to CHRP-001.
    // This is not that error branch re-raised here: it is the claim that the shipped record already
    // sits inside the window, so CHRP-001 can build its failure path against fixtures rather than
    // discovering a content bug on the way in. If it wants single ownership, it may drop this case.
    const sum =
      proportion("legUpperMetres") +
      proportion("legLowerMetres") +
      proportion("torsoHeightMetres") +
      2 * proportion("headRadiusMetres");
    expect(Math.abs(proportion("heightMetres") - sum) / sum).toBeLessThan(0.1);
    // Inside the window is the rule; exact is the choice, so nothing in this record rides the tolerance.
    expect(proportion("heightMetres")).toBeCloseTo(sum, 10);
  });

  it("gives Roger the long arms 06:150 lists first, in reach and in girth", () => {
    const arms = proportion("armUpperMetres") + proportion("armLowerMetres");
    const legs = proportion("legUpperMetres") + proportion("legLowerMetres");
    // 02:62's "long orangutan arms" is a ratio, which is why the schema keeps `armLowerMetres` as its
    // own key (char.schema.json:259). A human body lands near 1.0; 1.28 clears this packet's 1.25 floor.
    expect(arms / legs).toBeGreaterThanOrEqual(1.25);
    // The same priority read as mass rather than reach: an orangutan's arms are its heavy limbs and its
    // legs are comparatively light, which is also what makes "loose limbs" readable during a chase.
    expect(proportion("armRadiusMetres") / proportion("legRadiusMetres")).toBeGreaterThanOrEqual(1.6);
    // What that buys standing still: hands hanging from the shoulder line reach down past the knee, so
    // the ape shape is present before a single clip plays. A human's fingertips stop above the knee.
    const shoulderLine = legs + proportion("torsoHeightMetres");
    expect(shoulderLine - arms).toBeLessThanOrEqual(proportion("legLowerMetres") + 0.1);
    // Thigh longer than shin (the knee sits high on an ape frame), and a head large enough to carry the
    // cap as part of the silhouette rather than as a detail on top of it (06:150, 06:195).
    expect(proportion("legUpperMetres")).toBeGreaterThan(proportion("legLowerMetres"));
    expect(proportion("headRadiusMetres")).toBeGreaterThanOrEqual(0.2);
  });

  it("declares exactly the seven material slots Roger's canon wardrobe needs", () => {
    const slots = prefab().slots;
    expect(slots.map((slot) => slot.name).sort()).toEqual([
      "apron",
      "backpack",
      "cap",
      "jersey",
      "jumpsuit",
      "shoe",
      "skin",
    ]);
    // No `hair`, even though the vocabulary allows it: the only headwear canon gives Roger is the
    // sideways cap (06:147), and 06:189's hair menu belongs to the generic tier. A hair slot on this
    // record would be a glTF material nothing can dress, which RNDR-002 would still pay to clone.
    expect(slots.map((slot) => slot.name)).not.toContain("hair");
    // `roughness` / `metalness` stay absent on purpose — the slot default is ENTITY_MATERIAL_STYLE's
    // 0.85 / 0 (char.schema.json's `prefabSlot`), which is what today's primitives already draw with,
    // and 06 specifies no surface finish for any character.
    for (const slot of slots) {
      expect(slot.color, `${slot.name} is a six-digit sRGB hex`).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(slot, `${slot.name} takes the renderer's material defaults`).not.toHaveProperty("roughness");
      expect(slot).not.toHaveProperty("metalness");
    }
    // The three pieces are the three garments 06:147-149 and 03:32 name, on the sockets that put them
    // where canon wears them: cap on top of the head, backpack on the back, apron on the front.
    expect(prefab().attachments.map((entry) => `${entry.piece}@${entry.part}@${entry.socket}`).sort()).toEqual([
      "apron@torso@front",
      "backpack@torso@back",
      "cap@head@top",
    ]);
    // Char-002's cross-array rule, now over a slot list that is no longer one grey: a piece pointing at
    // an undeclared slot would reach the bake as a missing material.
    const declared = slots.map((slot) => slot.name);
    for (const attachment of prefab().attachments) {
      expect(declared, `${attachment.piece} draws colour from declared slot ${attachment.slot}`).toContain(
        attachment.slot,
      );
    }
    // 02:67 / 03:32: the backpack is carried, which makes it both a `carriedItems` entry and a worn
    // piece. Nothing else in the pack binds those two lists, so the pairing lives here.
    expect(roger().carriedItems ?? [], "03:32 spawns Roger with the backpack").toContain("backpack");
    expect(
      prefab().attachments.find((entry) => entry.piece === "backpack")?.visible,
      "a carried backpack is a worn one",
    ).toBe(true);
  });

  it("keeps the palette inside 02:68's orange-and-black identity, with its exceptions named", () => {
    const colours = new Map(prefab().slots.map((slot) => [slot.name, slot.color]));
    // Pinned first, so a later "improvement" has to be a decision someone makes rather than an edit:
    // these seven hexes are the packet table in docs/packets/CHAR-003.md, in slot order.
    expect([...colours].map(([name, color]) => `${name}:${color}`).sort()).toEqual([
      "apron:#F2F0EA",
      "backpack:#2C4A7A",
      "cap:#151515",
      "jersey:#E64100",
      "jumpsuit:#E64100",
      "shoe:#202020",
      "skin:#8C5A33",
    ]);
    const familyOf = (name: string): Rgb => rgbOf(must(colours.get(name), `slot ${name}`));
    // The jersey is the block 06:150 asks for and the jumpsuit 06:147 puts underneath it is the same
    // orange — one garment family, so one hex, because splitting them into two oranges is a choice no
    // document has made. The cap is the black of 06:147; the shoes are the other black of 02:68.
    for (const slot of ["jersey", "jumpsuit"]) {
      expect(isOrange(familyOf(slot)), `${slot} is orange`).toBe(true);
    }
    for (const slot of ["cap", "shoe"]) {
      expect(isNearBlack(familyOf(slot)), `${slot} is near-black`).toBe(true);
    }
    // The body is an orangutan's own coat (02:43), which is a muted orange, not the painted orange of a
    // garment — and it has to stay the darker of the two or the jersey stops reading as a block.
    expect(isWarmBrown(familyOf("skin")), "skin is a muted orange-brown, not a garment orange").toBe(true);
    // Everything 06 is silent about stays inside the two-colour identity, so the only way to find a
    // third colour in this record is to name it here first.
    const outside = [...colours]
      .filter(([name, color]) => name !== "skin" && !isOrange(rgbOf(color)) && !isNearBlack(rgbOf(color)))
      .map(([name]) => name)
      .sort();
    expect(outside, "only the apron and the backpack sit outside orange-and-black").toEqual([
      "apron",
      "backpack",
    ]);
    // Both are deliberate and both are flagged for DSGN-001 in the packet notes: 06:148 gives the apron
    // no colour and 02:67 gives the backpack none, and the values here are the ones docs/ws2/05:91-92
    // already published as the planning example.
    expect(isNearWhite(familyOf("apron")), "the kitchen apron is the one light mass in the record").toBe(true);
    const backpack = familyOf("backpack");
    expect(backpack[2], "the backpack is neither orange nor black — see the packet's CCR-1").toBeGreaterThan(
      backpack[0],
    );
  });

  it("starts him dressed the way 03:32 spawns him, apron reserved for the kitchen", () => {
    const outfits = prefab().outfits ?? [];
    const defaults = outfits.filter((outfit) => outfit.wornWhen === "default");
    expect(defaults.map((outfit) => outfit.name)).toEqual(["default_school"]);
    // 03:32: "Roger starts with backpack (carried) and default outfit". The `visible` flags are the
    // spawn state and the default outfit is the same list read from the other end, so the two cannot
    // disagree about what he is wearing at the north entrance — which is the pair RNDR-002 would
    // otherwise have to pick a favourite of.
    expect([...must(defaults[0], "default outfit").pieces].sort()).toEqual(
      prefab()
        .attachments.filter((entry) => entry.visible)
        .map((entry) => entry.piece)
        .sort(),
    );
    // D-203 is the other half of 02:66: the apron is modelled, bound and coloured, and still starts
    // hidden (CHAR-002 pinned the flag; this pins that only the kitchen outfit ever shows it).
    const kitchen = must(outfits.find((outfit) => outfit.wornWhen === "kitchen"), "kitchen outfit");
    expect(kitchen.name).toBe("kitchen_apron");
    expect(kitchen.pieces).toContain("apron");
    expect(defaults[0]?.pieces ?? []).not.toContain("apron");
    // The clip table has a beat for the switch, so the outfit is not a state nothing can animate to.
    expect(roger().animationClips, "02:87-91's kitchen needs include putting the apron on").toHaveProperty("apron_on");
  });

  it("leaves the four morph defaults at rest and the clip table untouched", () => {
    const morphs = must(prefab().morphs, "prefab.morphs");
    expect(Object.keys(morphs).sort()).toEqual(["blink", "mouth_open", "squash", "stretch"]);
    // Nothing animates a body that does not render yet, and 06:151's squash/stretch is an animation
    // note, not a resting pose: a non-zero default would bake a permanent deformation into the .glb and
    // every clip would then fight it. This is the value RNDR-002 reads as its morph defaults.
    for (const [key, weight] of Object.entries(morphs)) {
      expect(weight, `${key} starts at rest`).toBe(0);
    }
    // A prefab is a body, not a timeline: CHAR-003 adds no clip, renames none, and reorders none.
    expect(Object.keys(roger().animationClips)).toHaveLength(33);
  });

  /* -------------------------------------------------------------------------- */
  /* CHAR-004: the generic tier is one body wearing four variation menus.         */
  /*                                                                              */
  /* 06:191-193 is everything canon says about this cast: "Generic teachers, hall  */
  /* monitors, VP/principal, students. Must be visually distinguishable by role at */
  /* a glance. Student crowd can be simple, shared skeletons, low-cost            */
  /* reactions." So the four records below — 02:30-33's four Generic-priority      */
  /* roster rows plus 02:34's crowd row — share one body, and charpipe turns that  */
  /* body into exactly one .glb for the tier (tools/charpipe/src/builder.ts keys   */
  /* the shared base on rig + proportions + slots). docs/packets/CHAR-004.md maps  */
  /* every number here to the canon line it answers, or names it a labelled        */
  /* placeholder where 06 is silent — which, for this cast, is nearly everywhere.  */
  /* -------------------------------------------------------------------------- */

  const genericPrefab = (character: ShippedCharacter): ShippedPrefab =>
    must(character.prefab, `${character.id} \`prefab\``);
  /** `proportions[key]`, through the same guard CHAR-003's `proportion()` uses. */
  const genericProportion = (character: ShippedCharacter, key: string): number =>
    must(genericPrefab(character).proportions[key], `${character.id}.proportions.${key}`);
  /** The three inputs charpipe hashes into `genericBaseKey`, plus the one it leaves out. */
  const sharedBaseKey = (character: ShippedCharacter): string => {
    const block = genericPrefab(character);
    return JSON.stringify([
      block.version,
      block.tier,
      block.rig,
      block.proportions,
      block.slots,
      block.attachments,
    ]);
  };

  it("ships 06:191's four generic roles, in the two files 07:275-276 names, plus three crowd bodies", () => {
    expect(genericCharacters.map((character) => character.id)).toEqual([
      "char.generic_teacher",
      "char.generic_hall_monitor",
      "char.generic_principal",
      "char.generic_student",
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
    ]);
    // Four roles, not five: 06:191 files the vice principal and the principal as one line, 02:32 and
    // 02:33 give them an identical Role column, and in a tier where a role is a record and an individual
    // is a variant, two offices are two variants of one record.
    expect(genericAuthorities, "07:275's file carries the three authority rows").toHaveLength(3);
    // CR-5-5's three crowd bodies go in 07:276's student file, after the shared-body row they were cloned
    // from. The order is load-bearing further than it looks: D-761's seed deals bodies over pool order, and
    // the pool is these records in pack order, so reshuffling them here reshuffles who stands next to whom.
    expect(genericStudents.map((character) => character.id)).toEqual([
      "char.generic_student",
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
    ]);
    // The pool the shell boots is exactly these three, in this order — read off `tags`, which is the field
    // D-761's "three generic bodies × N" assigns this job to. `char.generic_student` is not in it: it lost
    // the tag in CRWD-002 because it owns no body of its own, and a lane dealt to it would be a lane dealt
    // to the authority trio's `.glb` wearing a student's name.
    const crowdPool = genericCharacters
      .filter((character) => (character.tags ?? []).includes("crowd"))
      .map((character) => character.id);
    expect(crowdPool).toEqual(["char.generic_student_a", "char.generic_student_b", "char.generic_student_c"]);
    expect(genericCharacters.map((character) => character.debugLabel)).toEqual([
      "GENERIC_TEACHER",
      "GENERIC_HALL_MONITOR",
      "GENERIC_PRINCIPAL",
      "GENERIC_STUDENT",
      "GENERIC_STUDENT_A",
      "GENERIC_STUDENT_B",
      "GENERIC_STUDENT_C",
    ]);
    for (const character of genericCharacters) {
      const block = genericPrefab(character);
      expect(block.tier, `${character.id} is a generic record`).toBe("generic");
      expect(block.rig, "one rig for the tier — 06:193's shared skeleton").toBe("biped_v1");
      expect(block.version, "one version, bumped only with a migration").toBe(1);
      expect(character.playerCharacter, "D-201: the crown is Roger's alone").toBe(false);
      expect(character.modelStage, "02:523: a placeholder model is all this packet owes").toBe("placeholder");
      expect(character.species, "02:35's assumption covers every unlisted human").toBe("human");
      // And the five fields this tier must NOT carry, each failing for its own reason.
      expect(character.ageYears, "canon's age column is TODO for every generic row").toBeUndefined();
      expect(character.silhouette, "06:195 makes the silhouette test named-only").toBeUndefined();
      expect(character.colorIdentity, "06 gives this cast no palette; variant colour is runtime").toBeUndefined();
      expect(block.morphs, "no morph opinions beyond the shared defaults").toBeUndefined();
      expect(
        (character as { outfits?: unknown }).outfits,
        "06 gives this cast no wardrobe to name — `variation.attachSets` is the whole closet",
      ).toBeUndefined();
    }
  });

  it("keeps one byte-identical body across the sharing records, and one authored body per crowd record", () => {
    // The contract this packet creates. builder.ts's `genericBaseKey` hashes `rig + proportions + slots`,
    // and every record landing on one key shares the .glb the lowest-sorted record owns (today
    // `char.generic_hall_monitor`), so the data — not the tool — is what guarantees 06:193's "shared
    // skeletons" and keeps 06:386's 24 animated NPCs per zone affordable. Deep-equal rather than "close":
    // one renamed slot would split the tier into two .glbs and silently double the spend.
    //
    // `attachments` is in the key below even though charpipe leaves it out. The attachment nodes are baked
    // into that one shared file (20 nodes, three of them wardrobe), so two generics with different
    // attachments would share a .glb that only fits one of them — the tool cannot see that disagreement
    // and neither can the tier's budget. This line can.
    //
    // CRWD-002 narrows the claim rather than weakening it. The sharing records — the authority trio plus
    // `char.generic_student` — still land on exactly one key. The three crowd bodies are meant to be three
    // keys, because D-761's "three generic bodies × N" cannot be bought with a draw on one mesh; what they
    // share is everything the base key does *not* hash (rig, version, slots, attachments, stance, clips), so
    // the tier costs four `.glb`s and not twenty-four figures' worth of them.
    const isCrowdBody = (character: ShippedCharacter) => (character.tags ?? []).includes("crowd");
    const sharing = genericCharacters.filter((character) => !isCrowdBody(character));
    expect(
      [...new Set(sharing.map(sharedBaseKey))],
      "version, tier, rig, proportions, slots and attachments match across the four sharing records",
    ).toHaveLength(1);
    expect(sharing.map((character) => character.id)).toEqual([
      "char.generic_teacher",
      "char.generic_hall_monitor",
      "char.generic_principal",
      "char.generic_student",
    ]);
    const crowdBodies = genericCharacters.filter(isCrowdBody);
    expect(
      [...new Set(crowdBodies.map(sharedBaseKey))],
      "three crowd bodies, three base keys — one `.glb` each",
    ).toHaveLength(3);
    // And the only thing a crowd body may differ from the shared body in is `proportions`. Rig, version,
    // slots and attachments are the tier's, so the three bodies still share their skeleton and their
    // wardrobe nodes, and a variant drawn across bodies stays wearable.
    const sharedBaseKeySansProportions = (character: ShippedCharacter): string => {
      const block = genericPrefab(character);
      return JSON.stringify([block.version, block.tier, block.rig, block.slots, block.attachments]);
    };
    const sharedSansProportions = sharedBaseKeySansProportions(must(sharing[0], "a sharing record"));
    for (const character of crowdBodies) {
      expect(
        sharedBaseKeySansProportions(character),
        `${character.id}: a crowd body is the tier's body with its own proportions, nothing else`,
      ).toBe(sharedSansProportions);
    }
    const first = must(genericCharacters[0], "the first generic record");
    expect(
      genericCharacters.map((character) => JSON.stringify(character.stance)),
      "one capsule and one mass, because one collision body stands in all seven",
    ).toEqual(genericCharacters.map(() => JSON.stringify(first.stance)));
    expect(
      [...new Set(genericCharacters.map((character) => JSON.stringify(character.animationClips)))],
      "one clip table for the tier",
    ).toHaveLength(1);
    // Six greys — skin/hair/jersey/cap/shoe/backpack, no chroma anywhere, because 06 gives this cast no
    // appearance. A saturated hex showing up here is an identity nobody authorised.
    const slots = must(genericPrefab(first).slots, "the shared slot table");
    expect(slots.map((slot) => slot.name)).toEqual(["skin", "hair", "jersey", "cap", "shoe", "backpack"]);
    for (const slot of slots) {
      const [r, g, b] = rgbOf(slot.color);
      expect(Math.max(r, g, b) - Math.min(r, g, b), `${slot.name} is a grey, not a look`).toBeLessThan(0.02);
    }
  });

  it("splits the roles by variation menu, and the crowd by body as well (06:192)", () => {
    // "Distinguishable by role at a glance" has to be bought from `variation` and `tags`, since the body
    // is shared by construction. docs/ws2/05's `variation` block publishes the shape and the three
    // attachment sets the pack allows; the numeric bounds below are this packet's Deliverable section.
    // CHAR-002's loop already checks varySlots ⊆ slots − skin and attachSets ⊆ declared pieces.
    const allowedAttachSets = ["hair", "cap", "backpack,cap"];
    const tagged = (character: ShippedCharacter, tag: string) => (character.tags ?? []).includes(tag);
    // The crowd is a tag, not an id: CRWD-002's three bodies are the crowd, and a test keyed to one
    // student id would have to be rewritten the first time Content adds a fourth body.
    const crowd = genericCharacters.filter((character) => tagged(character, "crowd"));
    expect(crowd.map((character) => character.id)).toEqual([
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
    ]);
    for (const character of genericCharacters) {
      const menu = must(genericPrefab(character).variation, `${character.id} \`variation\``);
      expect(menu.heightScaleRange[0], `${character.id}: height menu bottom`).toBeGreaterThanOrEqual(0.85);
      expect(menu.heightScaleRange[1], `${character.id}: height menu top`).toBeLessThanOrEqual(1.15);
      expect(menu.girthRange[0], `${character.id}: girth starts from the shared body`).toBe(0);
      expect(menu.girthRange[1], `${character.id}: girth menu stays inside 0.15`).toBeLessThanOrEqual(0.15);
      expect(menu.maxVariants, `${character.id}: maxVariants is RNDR-002's material-clone cap`).toBeLessThanOrEqual(16);
      expect(menu.maxVariants, `${character.id}: a menu with no variants is not a menu`).toBeGreaterThanOrEqual(1);
      const sets = menu.attachSets.map((set) => [...set].sort().join(","));
      expect(new Set(sets).size, `${character.id}: no attachment set offered twice`).toBe(sets.length);
      for (const set of sets) {
        expect(allowedAttachSets, `${character.id}: ${set} is one of docs/ws2/05's published sets`).toContain(set);
      }
      // Teens against adults, read off the `student` tag the crowd bodies carry as well — 02:34's row
      // against 02:30-33's, and CRWD-002's bodies are 02:34's crowd, not a new roster line.
      if (tagged(character, "student")) {
        expect(sets, "students, and only students, carry a backpack").toContain("backpack,cap");
        expect(menu.heightScaleRange[1], "02:34's crowd is teens, so it stops short of the adults").toBeLessThanOrEqual(1.05);
      } else {
        expect(sets, "no authority in this tier carries a backpack").not.toContain("backpack,cap");
        expect(menu.heightScaleRange[0], "02:30-33 are adults, so none shrinks to a teen's floor").toBeGreaterThanOrEqual(0.95);
      }
    }
    const menuWidth = (character: ShippedCharacter) =>
      must(genericPrefab(character).variation, "menu").maxVariants;
    // The menu-width story inverts in CRWD-002, and the inversion is the point. `char.generic_student`
    // still carries the tier's widest menu because it is the one student record whose individuality is still
    // a draw on a shared body. The three crowd bodies carry the narrowest menu the schema allows — one —
    // because each *is* an individual: D-761's variety is bought with three `.glb`s and the draw is over
    // bodies, so a wide per-body menu would spend RNDR-002's material-clone cap on variety the mesh already
    // delivers. `char.generic_student` keeps the crowd's old 12 because it is still the speaker of the
    // pack's crowd barks (barks/prank_reactions.json) — a record the shell never loads.
    expect(crowd.map(menuWidth), "one authored body, one variant").toEqual([1, 1, 1]);
    expect(
      menuWidth(must(genericCharacters.find((character) => character.id === "char.generic_student"), "student")),
      "the shared-body student keeps the tier's widest menu, and it is wider than any crowd body's",
    ).toBe(Math.max(...genericCharacters.map(menuWidth)));
    for (const character of crowd) {
      // And the crowd still gets the teen height menu D-761 hands to the renderer as `heightScaleRange` —
      // the shell reads it off the first crowd record, so all three carrying the same interval is what
      // makes that read meaningful.
      expect(
        must(genericPrefab(character).variation, "variation").heightScaleRange,
        `${character.id} contributes to the crowd height menu`,
      ).toEqual([0.85, 1.05]);
    }
    const crowdRanges = new Set(
      crowd.map(
        (character) => JSON.stringify(must(genericPrefab(character).variation, "variation").heightScaleRange),
      ),
    );
    expect(crowdRanges.size, "the shell reads one crowd height menu, so the three records agree on it").toBe(1);
  });

  it("keeps the shared body inside its own capsule, and its height the sum of its parts", () => {
    // The same three arithmetic promises CHAR-003 wrote for Roger, applied to the body the whole tier
    // shares. charpipe re-checks its own versions of these at build time (builder.ts's PROPORTION_RULES),
    // so the point of stating them here is the failure message: "char.generic_teacher's head is bigger
    // than its leg" at the record, rather than a converter complaint three steps later.
    for (const character of genericCharacters) {
      const height = genericProportion(character, "heightMetres");
      const parts =
        genericProportion(character, "legUpperMetres") +
        genericProportion(character, "legLowerMetres") +
        genericProportion(character, "torsoHeightMetres") +
        2 * genericProportion(character, "headRadiusMetres");
      expect(
        Math.abs(parts - height) / parts,
        `${character.id}: 05:27's window — declared height is the stack of its parts, as Roger's is`,
      ).toBeLessThan(0.05);
      expect(
        genericProportion(character, "headRadiusMetres"),
        `${character.id}: 05:28 — the head is smaller than the limb that carries it`,
      ).toBeLessThan(genericProportion(character, "legLowerMetres"));
      expect(
        genericProportion(character, "bellyMetres"),
        `${character.id}: no girth is baked into the shared body; the menu's 0.15 is where girth lives`,
      ).toBe(0);
      const { capsuleRadiusMetres, capsuleHalfHeightMetres } = character.stance;
      expect(
        2 * (capsuleHalfHeightMetres + capsuleRadiusMetres),
        `${character.id}: the collision capsule covers the body standing in it`,
      ).toBeGreaterThanOrEqual(height);
      const widest = Math.max(
        genericProportion(character, "shoulderWidthMetres") / 2 + genericProportion(character, "armRadiusMetres"),
        genericProportion(character, "hipWidthMetres") / 2 + genericProportion(character, "legRadiusMetres"),
      );
      expect(
        widest,
        `${character.id}: shoulders and hips stay inside the capsule the physics body sweeps`,
      ).toBeLessThanOrEqual(capsuleRadiusMetres + 1e-9);
    }
  });

  it("gives the tier three shared clips, and no name 06 does not give it", () => {
    // CHAR-003 called idle/walk/run "the core every biped NPC needs"; for this tier that core IS the whole
    // shared set. 06:193 asks the crowd for "low-cost reactions" and names none of them, and 02:529
    // forbids inventing one — so the reaction beat 02:524 wants is an open item in
    // docs/packets/CHAR-004.md rather than a plausible-looking key invented here.
    for (const character of genericCharacters) {
      expect(Object.keys(character.animationClips).sort(), `${character.id}: the tier's shared set`).toEqual([
        "idle",
        "run",
        "walk",
      ]);
      expect(
        character.movementSet,
        `${character.id}: walk and run are the two things 02:30-34's roles are described doing`,
      ).toEqual(["walk", "run"]);
      for (const tag of character.tags ?? []) {
        expect(tag, `${character.id} tag ${tag} is snake_case (char.schema.json \`tags\`)`).toMatch(
          /^[a-z][a-z0-9_]*$/,
        );
      }
    }
    // `role` is 02's roster column, not prose this packet wrote (packet DoD: "no new canon invented").
    const canonRoles: Record<string, string> = {
      "char.generic_teacher": "Hallway/classroom authority",
      "char.generic_hall_monitor": "Hallway patrol authority under Mrs. Fortuna",
      "char.generic_principal": "Main-office authority",
      "char.generic_student": "Ambient crowd, reactions",
    };
    for (const [id, column] of Object.entries(canonRoles)) {
      const character = must(genericCharacters.find((c) => c.id === id), id);
      expect(character.role ?? "", `${id}'s role restates 02:30-34's Role column`).toContain(column);
    }
    // And nothing depends on them beyond the one edge AUTH-001 was authorised to draw: 07 puts generic spawn
    // placement in later zone/gameplay packets, so the pack must not carry a hidden edge into these four ids.
    // D-747/D-748 authored exactly one — `zone.hallway_north_1`'s `patrol` block names the monitor whose record it
    // walks — so the ban is now a per-path allowlist: the same reference under any other key, or in any other file,
    // still lands in `referrers` and fails here.
    const authorisedGenericEdges: ReadonlyMap<string, readonly string[]> = new Map([
      // A zone file is a `{ zones: [ … ] }` wrapper, so array indices are normalised out of the comparison: which
      // entry in the file carries the block is Content's business, which key carries the id is this assertion's.
      ["zones/hallway_north_1.json", ["zones[].patrol.authorityCharacterId"]],
      // BARK-001 adds the second authorised edge, and it is the same kind of claim: a bark has to name whoever
      // says it (D-753 "a speaker"), and the only speaker 02:30-34's roster offers for a crowd reaction is
      // `char.generic_student`, whose Role column is literally "Ambient crowd, reactions". `speaker` is the only
      // key allowed to carry it — a bark that named a generic in, say, a `zoneId` would be an unauthorised edge.
      // Cues need no entry: a cue names a mixer bus, never a character.
      ["barks/prank_reactions.json", ["barks[].speaker"]],
      // BARK-002's contact document makes the same claim for the same throat — the student Roger walked into is
      // ambient crowd, and `speaker` is again the only key that may carry the id.
      ["barks/contact_reactions.json", ["barks[].speaker"]],
    ]);
    const referrers: string[] = [];
    for (const file of report.files.filter((file) => !file.startsWith("characters/"))) {
      const allowed = authorisedGenericEdges.get(file) ?? [];
      const unexpected = genericReferencePaths(readPack<unknown>(file))
        .map((path) => path.replace(/\[\d+\]/g, "[]"))
        .filter((path) => !allowed.includes(path));
      if (unexpected.length > 0) referrers.push(`${file}: ${unexpected.join(", ")}`);
    }
    expect(
      referrers,
      "the only generic a non-character record names is the patrol authority of the zone that walks it (AUTH-001)",
    ).toEqual([]);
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
    // CHAR-003's line was `["char.roger"]`, and its own comment said "CHAR-004 moves it on purpose with
    // four generic records" — that is CHAR-004's move, plus CRWD-002's three crowd bodies (CR-5-5), which
    // carry prefabs because a body is what a prefab is. The order is file order (`generic_authorities`,
    // `generic_students`, `roger`) then record order within each file.
    expect(carrying).toEqual([
      "char.generic_teacher",
      "char.generic_hall_monitor",
      "char.generic_principal",
      "char.generic_student",
      "char.generic_student_a",
      "char.generic_student_b",
      "char.generic_student_c",
      "char.roger",
    ]);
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
    // CONTENT_DIRS declares these eight plus the two kinds whose data no packet has authored yet
    // (stunts, challenges). `cutscenes/` is CUT-001's: json/cutscenes/class_bored.json is the
    // pack's first timeline, shape-checked by cutscene.schema.json. `barks/` and `cues/` are
    // BARK-001's (D-753) — the last two CONTENT_DIRS entries to receive data, both of them audio ids.
    const dirs = new Set(report.files.map((file) => dirname(file)).filter((dir) => dir !== "."));
    expect([...dirs].sort()).toEqual([
      "barks",
      "characters",
      "cues",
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

  // Named for what it is: a stand-in, not the shipped zone. `zone.north_entrance` would drop this
  // twelve-record teaching pack into the validator's contained-zone set (`CONTAINMENT_REQUIRED_ZONE_IDS`),
  // where it has no floor slabs or perimeter walls to answer the floor-coverage and edge probes — and the
  // tests below are about *their* rules, not containment's. The contained geometry is asserted against
  // `packages/content/json` in the block above, and against a broken contained pack at the end of this one.
  const frontSteps = {
    id: "zone.front_steps",
    displayName: "Front Steps",
    debugLabel: "FRONT_STEPS",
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
    connections: [{ toZoneId: "zone.front_steps", position: v(6, 0, 1) }],
    spawnPoints: [{ name: "under_the_chandelier", position: v(12, 0, 10), yawRadians: 0 }],
  };

  const frontDoors = {
    id: "prop.front_doors",
    displayName: "Front Doors",
    debugLabel: "FRONT_DOORS",
    kind: "door",
    // WRLD-001 made `semanticTag` required and D-724 made it load-bearing: a tag from the blockable
    // set is a promise that a fixed collider can be built, so the fixtures that carry one now carry
    // `bounds` too. `bank` below is the same story on the locker side.
    semanticTag: "door",
    zoneId: "zone.front_steps",
    floor: 1,
    position: v(6, 0, 6),
    bounds: { min: v(5.6, 0, 5.8), max: v(6.4, 2.2, 6.2) },
    interactable: true,
    requiredVerb: "E",
  };

  const packFiles = (over: Record<string, string> = {}): Record<string, string> => ({
    "manifest.json": json({
      schemaVersion: 1,
      bootZoneId: "zone.front_steps",
      packs: [{ name: "north_entrance_v0", zones: ["zone.front_steps", "zone.lobby"] }],
    }),
    "zones/front_steps.json": json(frontSteps),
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
    semanticTag: "locker",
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
      connections: [{ toZoneId: "zone.front_steps", position: v(-4, 0, 1) }],
      spawnPoints: [{ name: "in_the_wall", position: v(12, 0, 26), yawRadians: 0 }],
    };
    const report = packWith({ "zones/lobby.json": json(skewed) });
    const messages = errorsOf(report).map((issue) => issue.message);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain('spawn point "in_the_wall" at (12, 0, 26) is outside bounds');
    expect(messages[1]).toContain('connection to "zone.front_steps" at (-4, 0, 1) is outside bounds');
  });

  it("errors on a contained zone with no floor and no walls, and stays quiet at its mouth (WRLD-003)", () => {
    // The other half of the rename above: `zone.north_entrance` is in `CONTAINMENT_REQUIRED_ZONE_IDS`, so
    // here the two containment rules get shown firing on a pack small enough to read in one screen — which
    // is what keeps them from becoming a rule that only ever passes. A 4 × 4 footprint, one 4 m-wide
    // doorway in the middle of its north edge, and nothing else authored.
    const openAir = {
      id: "zone.north_entrance",
      displayName: "North Entrance",
      debugLabel: "NORTH_ENTRANCE",
      floor: 1,
      bounds: { min: v(0, 0, 0), max: v(4, 4, 4) },
      connections: [{ toZoneId: "zone.front_steps", position: v(2, 0, 0) }],
      spawnPoints: [{ name: "on_the_steps", position: v(2, 0, 2), yawRadians: Math.PI }],
    };
    // Both halves of the edge, so the bidirectional-connection rule stays satisfied and the only errors
    // left for this zone to answer for are containment's.
    const stepped = {
      ...frontSteps,
      connections: [
        { toZoneId: "zone.lobby", position: v(6, 0, 0) },
        { toZoneId: "zone.north_entrance", position: v(2, 0, 0) },
      ],
    };
    const report = packWith({
      "manifest.json": json({
        schemaVersion: 1,
        bootZoneId: "zone.front_steps",
        packs: [
          { name: "north_entrance_v0", zones: ["zone.front_steps", "zone.lobby", "zone.north_entrance"] },
        ],
      }),
      "zones/front_steps.json": json(stepped),
      "zones/north_entrance.json": json(openAir),
    });
    const messages = errorsOf(report)
      .filter((issue) => issue.id === "zone.north_entrance")
      .map((issue) => issue.message);

    const floorGaps = messages.filter((message) => message.startsWith("floor coverage gap"));
    expect(floorGaps).toHaveLength(1);
    expect(floorGaps[0]).toContain("reach no blockable prop in zone.north_entrance");
    expect(floorGaps[0]).toContain("falls out of the level (D-301, D-305)");

    // Two edges, not four: the mouth exemption is measured along the edge's running axis — validate.ts
    // compares a probe's x with the connection's x for every edge that runs along x — and this door is
    // centred at x 2 in a zone 4 m wide, so every probe of BOTH x-running edges falls inside
    // CONNECTION_MOUTH_EXEMPTION_M and both go quiet. The z-running edges report the stretch beyond 2 m of
    // the mouth's z 0. Flagged, not decided: a parallel edge inherits a mouth's window, so in a zone no
    // wider than twice the exemption a hole on the wall opposite a doorway passes the perimeter rule.
    const openEdges = messages
      .filter((message) => message.startsWith("uncontained"))
      .map((message) => message.split(" ")[1] ?? "")
      .sort();
    expect(openEdges).toEqual(["east", "west"]);
  });
});
