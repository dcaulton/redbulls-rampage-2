/**
 * Content schema registry tests (CONTENT-001).
 *
 * Two things are pinned here. First, the schemas that ship in `packages/content/schemas`
 * actually load and compile — a schema that fails to compile would otherwise take the whole
 * gate down with a stack trace instead of a line in the report. Second, the naming contract:
 * a schema file's stem is its record kind and its `$id` suffix, because that is the only thing
 * keeping 05's record kinds, the schema files, and `@rbr2/shared`'s `CONTENT_ID_PREFIXES` from
 * drifting apart.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  MANIFEST_SCHEMA_KIND,
  SCHEMA_ID_PREFIX,
  formatSchemaErrors,
  loadContentSchemas,
  manifestSchema,
  repoDefaultSchemaDir,
  schemaErrorFieldPath,
  schemaForContentId,
  schemaKindForPrefix,
} from "./schemas.ts";

const tempDirs: string[] = [];

/** A throwaway schema directory from raw file bodies. */
function schemaDir(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), "rbr2-schema-"));
  tempDirs.push(dir);
  for (const [name, body] of Object.entries(files)) {
    writeFileSync(join(dir, name), typeof body === "string" ? body : JSON.stringify(body), "utf8");
  }
  return dir;
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("loadContentSchemas — shipped schemas", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  it("loads every schema file in packages/content/schemas", () => {
    expect(shipped.loaded).toBe(true);
    expect(shipped.files).toEqual([
      "char.schema.json",
      "cutscene.schema.json",
      "flag.schema.json",
      "manifest.schema.json",
      "prank.schema.json",
      "prop.schema.json",
      "zone.schema.json",
    ]);
    expect(shipped.problems).toEqual([]);
  });

  it("registers one validator per kind, named by the file stem", () => {
    expect([...shipped.byKind.keys()].sort()).toEqual([
      "char",
      "cutscene",
      "flag",
      "manifest",
      "prank",
      "prop",
      "zone",
    ]);
    expect(shipped.byKind.get("prop")).toBeTypeOf("function");
    expect(manifestSchema(shipped)).toBe(shipped.byKind.get(MANIFEST_SCHEMA_KIND));
  });

  it("resolves a record to its kind's validator", () => {
    expect(schemaForContentId(shipped, "prop.locker_12")?.kind).toBe("prop");
    expect(schemaForContentId(shipped, "zone.north_entrance")?.kind).toBe("zone");
    expect(schemaForContentId(shipped, "flag.morning_arrival")?.kind).toBe("flag");
    expect(schemaForContentId(shipped, "prop.locker_12")?.validate).toBe(shipped.byKind.get("prop"));
    // The character kind is "character" in @rbr2/content's table but `char.` in the id grammar, and
    // this registry resolves by prefix — which is why the file is char.schema.json (CHAR-001).
    expect(schemaForContentId(shipped, "char.roger")?.kind).toBe("char");
    expect(schemaForContentId(shipped, "char.roger")?.validate).toBe(shipped.byKind.get("char"));
    // PRNK-001: the prank kind's file is named for its prefix and its kind is that same word — the
    // ordinary case, asserted so `char` stays the only kind whose file stem differs from its name.
    expect(schemaForContentId(shipped, "prank.fire_alarm")?.kind).toBe("prank");
    expect(schemaForContentId(shipped, "prank.fire_alarm")?.validate).toBe(shipped.byKind.get("prank"));
    // CUT-001: the cutscene kind's file is named for its prefix too, and this is the row that turns
    // `cutscene.class_bored` from unchecked data into shape-checked data (@rbr2/content's registry
    // points the kind at cutscene.schema.json rather than null).
    expect(schemaForContentId(shipped, "cutscene.class_bored")?.kind).toBe("cutscene");
    expect(schemaForContentId(shipped, "cutscene.class_bored")?.validate).toBe(
      shipped.byKind.get("cutscene"),
    );
  });

  it("returns null for an id outside the content grammar and for an unregistered kind", () => {
    // `cue.` is valid content grammar (05) but has no schema file yet, so the caller has to be
    // able to tell "no schema" from "schema says fine" — see uncoveredPrefixes in the report.
    expect(schemaForContentId(shipped, "cue.lobby_ambience")).toBeNull();
    expect(schemaForContentId(shipped, "bleachers")).toBeNull();
  });

  it("anchors its default to the repo, not the working directory", () => {
    // `pnpm content:validate` runs from tools/content-validate; a cwd-relative default would
    // silently load zero schemas and turn the gate into a no-op.
    expect(repoDefaultSchemaDir().endsWith(join("packages", "content", "schemas"))).toBe(true);
  });
});

describe("loadContentSchemas — broken schema files", () => {
  it("rejects a $id that does not match the file stem", () => {
    const set = loadContentSchemas(
      schemaDir({ "prop.schema.json": { $id: `${SCHEMA_ID_PREFIX}props`, type: "object" } }),
    );
    expect(set.problems).toEqual([
      'prop.schema.json: $id must be "rbr2://content/schema/prop" so the kind is derivable from the file name',
    ]);
    expect(set.byKind.size).toBe(0);
  });

  it("rejects a schema with no $id at all", () => {
    const set = loadContentSchemas(schemaDir({ "prop.schema.json": { type: "object" } }));
    expect(set.problems[0]).toContain("prop.schema.json: $id must be");
  });

  it("reports unparseable JSON instead of throwing", () => {
    const set = loadContentSchemas(schemaDir({ "zone.schema.json": "{ nope" }));
    expect(set.problems).toHaveLength(1);
    expect(set.problems[0]).toMatch(/^zone\.schema\.json: invalid JSON:/);
  });

  it("runs ajv in strict mode so a mistyped keyword cannot weaken a schema", () => {
    // `require` is not a JSON Schema keyword; lenient mode would accept it and validate nothing.
    const set = loadContentSchemas(
      schemaDir({ "flag.schema.json": { $id: `${SCHEMA_ID_PREFIX}flag`, type: "object", require: ["id"] } }),
    );
    expect(set.problems).toHaveLength(1);
    expect(set.problems[0]).toMatch(/^flag\.schema\.json: schema failed to compile:/);
  });

  it("reports a missing directory as not-loaded rather than an error", () => {
    const set = loadContentSchemas(join(tmpdir(), "rbr2-no-such-schemas"));
    expect(set.loaded).toBe(false);
    expect(set.files).toEqual([]);
    expect(set.problems).toEqual([]);
  });
});

describe("schemaKindForPrefix", () => {
  it("bridges @rbr2/shared's dotted prefixes to dotless file stems", () => {
    expect(schemaKindForPrefix("prop.")).toBe("prop");
    expect(schemaKindForPrefix("stunt_fragment.")).toBe("stunt_fragment");
    expect(schemaKindForPrefix("zone")).toBe("zone");
  });
});

describe("schema error reporting", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  /** The smallest record `prop.schema.json` accepts — the required list is nine fields deep. */
  const propRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "prop.front_doors",
    displayName: "Front Doors",
    debugLabel: "FRONT_DOORS",
    kind: "door",
    zoneId: "zone.north_entrance",
    floor: 1,
    position: { x: 0, y: 0, z: 0 },
    interactable: true,
    requiredVerb: "E",
    ...over,
  });

  it("turns ajv instance paths into the dotted field paths this CLI already uses", () => {
    expect(schemaErrorFieldPath(undefined)).toBe("");
    expect(schemaErrorFieldPath("")).toBe("");
    expect(schemaErrorFieldPath("/connections/0/toZoneId")).toBe("connections[0].toZoneId");
    expect(schemaErrorFieldPath("/displayName")).toBe("displayName");
  });

  it("accepts a well-formed prop record", () => {
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(validate?.(propRecord())).toBe(true);
  });

  it("admits the stairwell class CONTENT-002 adds to the kind enum (CCR-1)", () => {
    // The kind list is a closed enum, so the alternative to widening it was labelling a stairwell
    // door a "door" and losing the distinction the crowd and bell-schedule systems will key on.
    // Every other class the hallway needed was already in the union — locker, door, fire_alarm,
    // notice_board, pa_speaker, storage, vehicle, world_sign, generic (the water fountain and the
    // trophy case ride on `generic`) — so this one member is the whole of the schema change.
    const validate = schemaForContentId(shipped, "prop.stairwell.north_1")?.validate;
    expect(
      validate?.(
        propRecord({
          id: "prop.stairwell.north_1",
          kind: "stairwell",
          interactable: false,
          requiredVerb: undefined,
        }),
      ),
    ).toBe(true);
    expect(validate?.(propRecord({ kind: "elevator" }))).toBe(false);
  });

  it("demands `requiredVerb` only of an interactable prop", () => {
    // 05 makes the interaction verb part of a prop's identity ("E" / "F" / "G"), so a prop that
    // claims to be interactable but never says which key acts is incomplete content. A
    // decoration is allowed to omit it — that is the conditional in prop.schema.json.
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(validate?.(propRecord({ requiredVerb: undefined }))).toBe(false);
    expect(formatSchemaErrors(validate?.errors)).toContain(
      "requiredVerb: must have required property 'requiredVerb'",
    );
    expect(validate?.(propRecord({ interactable: false, requiredVerb: undefined }))).toBe(true);
  });

  it("refuses an interaction verb on a prop that cannot be interacted with", () => {
    const validate = schemaForContentId(shipped, "prop.poster")?.validate;
    expect(validate?.(propRecord({ interactable: false }))).toBe(false);
    // A `not` violation carries no field path, so this generic line is as close as ajv gets;
    // the issue message around it still names prop.schema.json and the record id.
    expect(formatSchemaErrors(validate?.errors)).toContain("must NOT be valid");
  });

  it("reports every violation at once, each with its own field path", () => {
    // allErrors: true is what makes one line per mistake, so a content author fixes the whole
    // record in one pass instead of one error per run.
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(
      validate?.(
        propRecord({
          kind: "not_a_kind",
          floor: 9,
          position: { x: 0, y: 0 },
          requiredVerb: "Z",
        }),
      ),
    ).toBe(false);
    const details = formatSchemaErrors(validate?.errors);
    expect(details.some((detail) => detail.startsWith("kind:"))).toBe(true);
    expect(details.some((detail) => detail.startsWith("floor:"))).toBe(true);
    expect(details.some((detail) => detail.startsWith("requiredVerb:"))).toBe(true);
    // The missing `z` is reported against the field that is missing, not just its parent.
    expect(details.some((detail) => detail.startsWith("position.z:"))).toBe(true);
  });
});

describe("char.schema.json — the character kind (CHAR-001)", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  /** The smallest record `char.schema.json` accepts — eleven fields, every one transcribed from 02. */
  const characterRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "char.fat_freddy",
    displayName: "Fat Freddy",
    debugLabel: "FAT_FREDDY",
    species: "orangutan",
    role: "Redbulls member, interactable stash/food NPC",
    playerCharacter: false,
    authority: false,
    modelStage: "placeholder",
    stance: { capsuleRadiusMetres: 0.35, capsuleHalfHeightMetres: 0.6, massKg: 1.8 },
    movementSet: ["walk", "run", "ragdoll_stunt"],
    animationClips: { idle: { states: ["idle"], loop: true } },
    ...over,
  });

  /** Both verdicts at once: the shape-check plus the field paths the report would print. */
  function check(record: Record<string, unknown>): { ok: boolean; details: string[] } {
    // Resolved by a fixed id, not by `record.id` — several cases below hand in a deliberately broken
    // id, and the schema's own `characterId` pattern is what has to reject those.
    const validate = schemaForContentId(shipped, "char.fat_freddy")?.validate;
    if (validate === undefined) throw new Error("char.schema.json is not registered for prefix char.");
    const ok = validate(record);
    return { ok, details: formatSchemaErrors(validate.errors) };
  }

  it("accepts a bare cast member and Roger's shipped shape with every optional field", () => {
    expect(check(characterRecord()).ok).toBe(true);
    expect(
      check(
        characterRecord({
          id: "char.roger",
          displayName: "Roger Clapsaddle",
          debugLabel: "ROGER",
          playerCharacter: true,
          ageYears: 14, // 02:45
          grade: 10, // 02:44
          silhouette: ["orangutan_arms", "sideways_cap", "orange_jersey_block"],
          colorIdentity: ["orange", "black"], // 02:68
          outfits: [
            { name: "default_school", wornWhen: "default", items: ["Orange Chicago Bears jersey"] },
            { name: "kitchen_apron", wornWhen: "kitchen", items: ["Apron worn only in the kitchen"] },
          ],
          carriedItems: ["backpack"], // D-203
          interactionVerbs: ["interact", "pull", "open", "ride", "prank"], // 02:77
          tags: ["player", "redbulls", "sous_chef"],
        }),
      ).ok,
    ).toBe(true);
  });

  it("keeps `role` free text and puts the machine-readable split in the two booleans", () => {
    // 02's Role column is one prose cell ("Cafeteria Lunch Lady, cafeteria-area authority") and never
    // fixes a taxonomy, so an enum here would invent canon. Systems branch on `playerCharacter`
    // (D-201) and `authority` (the Authority column of 02:22-34) — that is what these two booleans are.
    expect(check(characterRecord({ role: "Cafeteria Lunch Lady, cafeteria-area authority" })).ok).toBe(true);
    expect(check(characterRecord({ role: ["lunch lady"] })).ok).toBe(false);
    expect(check(characterRecord({ playerCharacter: "yes" })).ok).toBe(false);
  });

  it("refuses a species outside the three the roster carries", () => {
    // 02:22-34 lists only orangutan/chimp/human and 02:36 makes every unlisted character human by
    // assumption, so a fourth species is a canon change that has to be argued, not typed in.
    expect(check(characterRecord({ species: "feline" })).ok).toBe(false);
    expect(check(characterRecord({ species: "human" })).ok).toBe(true);
  });

  it("demands the stance GRND-001 hands this kind and refuses a degenerate capsule", () => {
    // "CHAR-001 owns stance, CONTENT-001 owns geometry." A capsule radius of zero gives the physics
    // body no volume, so the three numbers having *names* is not enough — they must be present and positive.
    expect(check(characterRecord({ stance: { capsuleHalfHeightMetres: 0.6, massKg: 1.8 } })).ok).toBe(false);
    expect(
      check(characterRecord({ stance: { capsuleRadiusMetres: 0.35, capsuleHalfHeightMetres: 0.6 } })).details.some(
        (detail) => detail.startsWith("stance.massKg:"),
      ),
    ).toBe(true);
    expect(
      check(characterRecord({ stance: { capsuleRadiusMetres: 0, capsuleHalfHeightMetres: 0.6, massKg: 1.8 } })).ok,
    ).toBe(false);
    // `crouch` is a stance *state*, not content data — it belongs to the animation set, so an extra key
    // inside the capsule is refused rather than silently ignored.
    expect(
      check(
        characterRecord({
          stance: { capsuleRadiusMetres: 0.35, capsuleHalfHeightMetres: 0.6, massKg: 1.8, crouch: true },
        }),
      ).ok,
    ).toBe(false);
  });

  it("keeps movement to the canon vocabulary rather than accepting any verb", () => {
    // 02:75 plus D-104 and 09:76-78 fix what the animation and physics layers may be asked for; an
    // unlisted member would be a request for a capability no packet has scoped.
    expect(check(characterRecord({ movementSet: ["walk", "fly"] })).ok).toBe(false);
    expect(check(characterRecord({ movementSet: [] })).ok).toBe(false);
    expect(
      check(
        characterRecord({
          movementSet: ["walk", "run", "sprint", "jump", "climb", "vault", "parkour", "ragdoll_stunt", "ride_vehicle"],
        }),
      ).ok,
    ).toBe(true);
  });

  it("keys animation clips by name, because 07 addresses a clip by name", () => {
    // 07:368's step is `{"type":"anim","actor":"char.beulah","clip":"charge_run"}`. An array of
    // unnamed clips cannot answer that address, so the keying is the contract, not a stylistic choice.
    expect(check(characterRecord({ animationClips: [{ name: "idle", loop: true }] })).ok).toBe(false);
    expect(check(characterRecord({ animationClips: {} })).ok).toBe(false);
    expect(
      check(characterRecord({ animationClips: { Charge_Run: { states: ["run"], loop: true } } })).ok,
    ).toBe(false);
    expect(
      check(characterRecord({ animationClips: { charge_run: { states: ["run"], loop: true } } })).ok,
    ).toBe(true);
    // The name is free, the state it belongs to is not: states are the animation-layer vocabulary.
    expect(
      check(characterRecord({ animationClips: { charge_run: { states: ["teleport"], loop: true } } })).ok,
    ).toBe(false);
  });

  it("refuses an unknown field, an off-grammar id, a lowercase label, and a fourth model stage", () => {
    // `additionalProperties: false` is what turns "did someone mean to add a field?" into a gate
    // failure instead of a field no loader ever reads. `modelStage` carries 02:523's
    // placeholder/approved split so CHAR-001's placeholder cannot be mistaken for final art.
    expect(check(characterRecord({ teleportTo: "zone.north_entrance" })).ok).toBe(false);
    expect(check(characterRecord({ id: "character.fat_freddy" })).ok).toBe(false);
    expect(check(characterRecord({ debugLabel: "fat_freddy" })).ok).toBe(false);
    expect(check(characterRecord({ modelStage: "final" })).ok).toBe(false);
  });
});

describe("prank.schema.json — the prank kind (PRNK-001)", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  /**
   * The smallest record `prank.schema.json` accepts: Pull My Finger (04:85-99) with its step and
   * reaction lists left off, since a 04:68 field list leaves room for a prank whose staged effect
   * and reaction records have not been authored yet.
   */
  const prankRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "prank.pull_my_finger",
    displayName: "Pull My Finger",
    tier: "low",
    flow: ["interact", "setup", "trigger", "effect", "react"],
    triggerVerb: "offer_finger",
    authorityIdentifiable: true,
    points: { base: 25, bonus: ["unwatched"] },
    cooldownSeconds: 0,
    ...over,
  });

  /** Both verdicts at once: the shape-check plus the field paths the report would print. */
  function check(record: Record<string, unknown>): { ok: boolean; details: string[] } {
    const validate = schemaForContentId(shipped, "prank.pull_my_finger")?.validate;
    if (validate === undefined) throw new Error("prank.schema.json is not registered for prefix prank.");
    const ok = validate(record);
    return { ok, details: formatSchemaErrors(validate.errors) };
  }

  it("accepts both records the pack ships, heat block or no heat block", () => {
    // The two files in packages/content/json/pranks are shape-checked by the pack run too; repeated
    // here so a schema edit cannot pass this file while breaking the pack, without naming the field.
    expect(check(prankRecord()).ok).toBe(true);
    expect(
      check(
        prankRecord({
          id: "prank.fire_alarm",
          displayName: "Fire Alarm",
          tier: "high",
          triggerVerb: "pull",
          requiredProps: ["prop.fire_alarm.basic"],
          allowedZones: ["zone.hallway*"],
          authorityIdentifiable: false,
          heat: { tier: "high", delta: 2 }, // 04:52 — the one heat number canon authors for a prank
          points: { base: 150, bonus: ["escape_unidentified"] }, // 04:152
          cooldownSeconds: 30, // 04:154
          setupSteps: ["reach_up"], // 04:150 — bare beat, not a content id
          effectSteps: ["cue.alarm_ring", "cue.fire_bell_loop", "vfx.steam_burst"], // 04:156
          reactSteps: ["bark.student_panic"], // 04:157
          npcReactionIds: ["bark.student_panic"],
          audioCueIds: ["cue.fire_alarm_pull", "cue.fire_bell_loop"], // 04:54
          animationIds: ["roger.pull_handle"], // 04:158 spells these `roger.pull_handle` (D-813)
          failureModes: ["not_in_range", "already_active"], // 04:159
          notes: "04:145-159",
        }),
      ).ok,
    ).toBe(true);
  });

  it("pins the five stages in canon order (D-402, 04:71)", () => {
    // Membership and order are both pinned by draft-07's tuple form of `items`, so a record that
    // swaps setup and trigger fails at the gate rather than mid-flow in game-core.
    expect(check(prankRecord({ flow: ["interact", "trigger", "setup", "effect", "react"] })).ok).toBe(false);
    expect(check(prankRecord({ flow: ["interact", "setup", "trigger", "effect"] })).ok).toBe(false);
    expect(
      check(prankRecord({ flow: ["interact", "setup", "trigger", "effect", "react", "clean_up"] })).ok,
    ).toBe(false);
  });

  it("keeps severity inside D-409's three tiers and refuses a fourth word for it", () => {
    for (const tier of ["low", "medium", "high"]) {
      expect(check(prankRecord({ tier })).ok).toBe(true);
    }
    // The heat ladder this could be confused with is numeric, not verbal: `core/heat.ts` carries
    // HEAT_MAX_LEVEL 3 and `heatLevelFor` maps an accumulator value onto 0-3. A prank's `tier` is
    // D-409's severity word, so the schema's job here is to stop a record from coining one.
    expect(check(prankRecord({ tier: "extreme" })).ok).toBe(false);
    expect(check(prankRecord({ tier: 3 })).ok).toBe(false);
  });

  it("treats a heat block as a pair when a record authors one", () => {
    // 04:69 governs both halves. Omitting `heat` entirely stays legal — 04:87's Pull My Finger does,
    // and game-core/src/pranks/definition.ts's HEAT_DELTA_BY_TIER supplies the number at load.
    expect(check(prankRecord({ heat: { tier: "low", delta: 0.25 } })).ok).toBe(true);
    expect(check(prankRecord({ heat: { delta: 0.25 } })).ok).toBe(false);
    expect(check(prankRecord({ heat: { tier: "low" } })).ok).toBe(false);
    // A zero delta is the pair present but the consequence denied, so `exclusiveMinimum` refuses it
    // rather than letting a "heat event" that cannot raise heat through the ladder ship.
    expect(check(prankRecord({ heat: { tier: "low", delta: 0 } })).ok).toBe(false);
    expect(check(prankRecord({ heat: "low" })).ok).toBe(false);
  });

  it("refuses a zone scope that is not a zone id, and accepts the hallway wildcard", () => {
    // 04:150 scopes Fire Alarm to "Hallways" and 04:56 spells it `hallway.*`, which is not a D-813
    // id — CCR-1 in docs/packets/PRNK-001.md. The namespaced stem plus one trailing star is the
    // shape game-core's ZONE_MATCHER_PATTERN matches, so that is all this pattern admits.
    expect(check(prankRecord({ allowedZones: ["zone.hallway*"] })).ok).toBe(true);
    expect(check(prankRecord({ allowedZones: ["zone.cafeteria"] })).ok).toBe(true);
    expect(check(prankRecord({ allowedZones: ["hallway.*"] })).ok).toBe(false);
    expect(check(prankRecord({ allowedZones: ["*"] })).ok).toBe(false);
  });

  it("demands content ids in the staged lists and bare tokens in the setup beats (04:72)", () => {
    // The one asymmetry in the field list, and the one most likely to be "tidied" by a later edit:
    // effectSteps/reactSteps are references, setupSteps are named beats 04:72 leaves unspecified.
    expect(check(prankRecord({ reactSteps: ["bark.student_laugh"] })).ok).toBe(true);
    expect(check(prankRecord({ reactSteps: ["student_laugh"] })).ok).toBe(false);
    expect(check(prankRecord({ effectSteps: ["cue.cartoon_fart", "vfx.stink_cloud"] })).ok).toBe(true);
    expect(check(prankRecord({ effectSteps: ["alarm ring"] })).ok).toBe(false);
    expect(check(prankRecord({ setupSteps: ["extend_finger", "wiggle_finger"] })).ok).toBe(true);
    expect(check(prankRecord({ setupSteps: ["cue.cartoon_fart"] })).ok).toBe(false);
  });

  it("refuses an unknown field, an off-grammar id, and a fourth points key", () => {
    // `additionalProperties: false` is what turns "did someone mean to add a field?" into a gate
    // failure rather than a field no loader ever reads. `points` is closed for the same reason: a
    // multiplier is a scoring rule no document has authored, and a silent one is worse than none.
    const multiplier = check(prankRecord({ points: { base: 25, bonus: ["unwatched"], multiplier: 2 } }));
    expect(multiplier.ok).toBe(false);
    expect(multiplier.details.some((detail) => detail.startsWith("points"))).toBe(true);
    expect(check(prankRecord({ id: "pull_my_finger" })).ok).toBe(false);
    expect(check(prankRecord({ id: "prank.PullMyFinger" })).ok).toBe(false);
    expect(check(prankRecord({ triggersWhen: "crowd_present" })).ok).toBe(false);
    expect(check(prankRecord({ cooldownSeconds: -1 })).ok).toBe(false);
  });
});

