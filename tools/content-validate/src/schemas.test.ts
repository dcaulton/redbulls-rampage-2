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
import { PROP_SEMANTIC_TAGS } from "./prop-semantics.ts";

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
      // BARK-001 (D-753) adds the two audio-id kinds: bark.schema.json and cue.schema.json, each named
      // for its content-ID prefix like every other schema file here.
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
    expect(shipped.problems).toEqual([]);
  });

  it("registers one validator per kind, named by the file stem", () => {
    expect([...shipped.byKind.keys()].sort()).toEqual([
      "bark",
      "char",
      "cue",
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
    // `stunt.` is valid content grammar (05) and has no schema file yet, so the caller has to be able to
    // tell "no schema" from "schema says fine" — see uncoveredPrefixes in the report. BARK-001 takes
    // `cue.` and `bark.` off this list: both now have a schema file, and `cue.lobby_ambience` resolving
    // is covered by the test above.
    expect(schemaForContentId(shipped, "stunt.rail_grind")).toBeNull();
    expect(schemaForContentId(shipped, "bleachers")).toBeNull();
  });

  it("resolves the two audio kinds BARK-001 adds", () => {
    // D-753 addresses both of these by id from a prank record, so both are shape-checked data now that
    // the react and effect stages can point at them.
    expect(schemaForContentId(shipped, "bark.student_laugh")?.kind).toBe("bark");
    expect(schemaForContentId(shipped, "bark.student_laugh")?.validate).toBe(shipped.byKind.get("bark"));
    expect(schemaForContentId(shipped, "cue.cartoon_fart")?.kind).toBe("cue");
    expect(schemaForContentId(shipped, "cue.cartoon_fart")?.validate).toBe(shipped.byKind.get("cue"));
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

  /** The smallest record `prop.schema.json` accepts — the required list is ten fields deep. */
  const propRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "prop.front_doors",
    displayName: "Front Doors",
    debugLabel: "FRONT_DOORS",
    kind: "door",
    // WRLD-001: the collider class, required alongside `kind` (the gameplay category). Both are "door"
    // here by coincidence — one is what the prop *is*, the other what stops the player.
    semanticTag: "door",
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
          // The distinction D-724 exists to keep: this record's class is a stair to the collider
          // mapping and a stairwell to the gameplay systems. Tagging it `decoration` is legal too —
          // a purely visual staircase — which is exactly why `kind` may not decide.
          semanticTag: "stair",
          interactable: false,
          requiredVerb: undefined,
        }),
      ),
    ).toBe(true);
    expect(validate?.(propRecord({ kind: "elevator" }))).toBe(false);
  });

  it("requires a `semanticTag` on every prop (WRLD-001, D-724)", () => {
    // Required, not defaulted. An optional field defaults in practice to whatever the author forgot,
    // and the failure mode this one guards is invisible: a designed wall that ships as paint. Making
    // it required turns that into a red gate line (`docs/packets/WRLD-001.md` Notes 2 records the
    // fallback if Content ever reverses the call — optional field defaulting to `decoration`, with the
    // blockable-needs-bounds rule flipping to a warning).
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    expect(validate?.(propRecord({ semanticTag: undefined }))).toBe(false);
    expect(formatSchemaErrors(validate?.errors)).toContain(
      "semanticTag: must have required property 'semanticTag'",
    );
  });

  it("admits exactly the thirteen collider classes, and no gameplay category that looks like one", () => {
    const validate = schemaForContentId(shipped, "prop.front_doors")?.validate;
    // Every value the tooling's list admits has to be one the schema admits, or `apps/web` would build
    // a body for a record the gate refuses. `test/content-physics-contract.test.ts` closes the loop.
    for (const tag of PROP_SEMANTIC_TAGS) {
      expect(validate?.(propRecord({ semanticTag: tag })), `semanticTag ${tag}`).toBe(true);
    }
    expect(validate?.(propRecord({ semanticTag: "stairwell" }))).toBe(false);
    expect(formatSchemaErrors(validate?.errors)).toContain(
      "semanticTag: must be equal to one of the allowed values",
    );
    // `stairwell`, `bus_stop` and `notice_board` are kinds with no collider-class equivalent: a
    // stairwell is a `stair` or a `decoration`, a bus stop is a `wall`, `rail` or `decoration`.
    expect(PROP_SEMANTIC_TAGS).not.toContain("stairwell");
    expect(PROP_SEMANTIC_TAGS).not.toContain("bus_stop");
    expect(PROP_SEMANTIC_TAGS).not.toContain("notice_board");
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

describe("char.schema.json — the `prefab` block (CHAR-002)", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  /** The CHAR-001 shape a `prefab` rides on: eleven required fields, nothing visual. */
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

  /** All fourteen proportion keys at one legal value each; `over` is how a case breaks one of them. */
  const proportions = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    heightMetres: 1.8,
    shoulderWidthMetres: 0.4,
    hipWidthMetres: 0.3,
    torsoHeightMetres: 0.6,
    torsoDepthMetres: 0.25,
    headRadiusMetres: 0.2,
    armUpperMetres: 0.3,
    armLowerMetres: 0.3,
    armRadiusMetres: 0.08,
    legUpperMetres: 0.4,
    legLowerMetres: 0.4,
    legRadiusMetres: 0.08,
    footLengthMetres: 0.25,
    bellyMetres: 0,
    ...over,
  });

  /** Neutral grey on purpose: what the slots are coloured is CHAR-003's opinion, not this schema's. */
  const slot = (name: string, color = "#808080"): Record<string, unknown> => ({ name, color });

  const attachment = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    piece: "cap",
    part: "head",
    socket: "top",
    slot: "cap",
    visible: true,
    ...over,
  });

  const variation = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    heightScaleRange: [0.85, 1.15],
    girthRange: [0, 0.15],
    varySlots: ["jumpsuit", "shoe"],
    attachSets: [["hair"], ["cap"]],
    maxVariants: 6,
    ...over,
  });

  /** A named-tier prefab with every optional block present (docs/ws2/05's worked example, trimmed). */
  const namedPrefab = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    version: 1,
    tier: "named",
    rig: "biped_v1",
    proportions: proportions(),
    slots: [slot("skin"), slot("jersey"), slot("cap")],
    morphs: { squash: 0, stretch: 0, blink: 0, mouth_open: 0 },
    attachments: [attachment()],
    outfits: [{ name: "default_school", wornWhen: "default", pieces: ["cap"] }],
    ...over,
  });

  /** A generic-tier prefab: the shared base, a hidden catalogue, and the menu — no wardrobe. */
  const genericPrefab = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    version: 1,
    tier: "generic",
    rig: "biped_v1",
    proportions: proportions(),
    slots: [slot("skin"), slot("jumpsuit"), slot("shoe"), slot("cap")],
    attachments: [attachment({ visible: false })],
    variation: variation(),
    ...over,
  });

  /** Both verdicts at once: the shape-check plus the field paths the report would print. */
  function check(record: Record<string, unknown>): { ok: boolean; details: string[] } {
    const validate = schemaForContentId(shipped, "char.fat_freddy")?.validate;
    if (validate === undefined) throw new Error("char.schema.json is not registered for prefix char.");
    const ok = validate(record);
    return { ok, details: formatSchemaErrors(validate.errors) };
  }

  const withPrefab = (prefab: unknown): Record<string, unknown> => characterRecord({ prefab });

  it("accepts a record carrying no prefab, which is every record shipped before this packet", () => {
    // The block is optional and stays optional (docs/ws2/05 rule 4). roger.json gains one here; the
    // records 07:269-276 still owes must keep validating without it, or the schema would force a
    // visual opinion into a character whose art is not decided yet.
    expect(check(characterRecord()).ok).toBe(true);
    expect(check(withPrefab(namedPrefab())).ok).toBe(true);
    expect(check(withPrefab(genericPrefab())).ok).toBe(true);
  });

  it("refuses a prefab that is not an object", () => {
    // Every rule below reads a property of the block, so the type is pinned first: a hand-typed
    // `"prefab": "biped_v1"` would otherwise sail through the tier matrix by matching nothing.
    expect(check(withPrefab("biped_v1")).ok).toBe(false);
    expect(check(withPrefab([])).ok).toBe(false);
    expect(check(withPrefab(1)).ok).toBe(false);
  });

  it("refuses an unknown key inside the block", () => {
    // `additionalProperties: false` on the block itself. A mistyped `"attachment": [...]` (singular)
    // would otherwise read as "declared no attachments" and charpipe would emit a naked body quietly.
    const typo = check(withPrefab(namedPrefab({ attachment: [attachment()] })));
    expect(typo.ok).toBe(false);
    expect(typo.details.some((detail) => detail.startsWith("prefab"))).toBe(true);
    expect(check(withPrefab(genericPrefab({ morphTargets: {} }))).ok).toBe(false);
  });

  it("pins version 1, rig biped_v1, and the two tiers", () => {
    // version: a schema change is a numbered migration, so `2` is not this body (docs/ws2/05).
    // rig: one part hierarchy for the whole game — a second rig is an architecture change, and
    // CHRP-001 emits one .glb per rig, so a per-record rig name would multiply every asset.
    expect(check(withPrefab(namedPrefab({ version: 2 }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ version: "1" }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ rig: "biped_v2" }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ rig: "quadruped_v1" }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ tier: "hero" }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ tier: "NAMED" }))).ok).toBe(false);
  });

  it("demands all fourteen proportions and refuses a limb of zero length", () => {
    // A missing key is a number the converter would have to invent; a zero makes a degenerate box or a
    // radius-less capsule, which is a wrong mesh and then a wrong silhouette (06:195). An unlisted key
    // is refused too — `neckLengthMetres` is exactly the extra dimension no node of the 16-node rig
    // consumes, and `torsoDepthMetres` is front-to-back only.
    const missing = check(withPrefab(namedPrefab({ proportions: proportions({ heightMetres: undefined }) })));
    expect(missing.ok).toBe(false);
    expect(missing.details.some((detail) => detail.startsWith("prefab.proportions.heightMetres:"))).toBe(true);
    expect(check(withPrefab(namedPrefab({ proportions: proportions({ legUpperMetres: 0 }) }))).ok).toBe(false);
    expect(
      check(withPrefab(namedPrefab({ proportions: proportions({ armRadiusMetres: -0.08 }) }))).ok,
    ).toBe(false);
    expect(
      check(withPrefab(namedPrefab({ proportions: proportions({ neckLengthMetres: 0.1 }) }))).ok,
    ).toBe(false);
  });

  it("lets bellyMetres be zero where every other measurement must be positive", () => {
    // The one `minimum` among fourteen `exclusiveMinimum`s: 0 is a flat constitution, and 06:189's
    // generic girth range is [0, 0.15] — so the bottom of the generic menu has to be legal data.
    expect(check(withPrefab(namedPrefab({ proportions: proportions({ bellyMetres: 0 }) }))).ok).toBe(true);
    expect(check(withPrefab(namedPrefab({ proportions: proportions({ bellyMetres: -0.01 }) }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ proportions: proportions({ headRadiusMetres: 0 }) }))).ok).toBe(false);
  });

  it("keeps slot names inside the closed nine-word vocabulary", () => {
    // These strings become glTF material names that the designer, charpipe and the renderer all branch
    // on (docs/ws2/05). A tenth name — a `tail`, a `hoodie` — is a change to three components, which is
    // why it has to be a rejected keystroke rather than a value some later tool trips over.
    const tail = check(withPrefab(namedPrefab({ slots: [slot("skin"), slot("tail")] })));
    expect(tail.ok).toBe(false);
    expect(tail.details.some((detail) => detail.startsWith("prefab.slots[1].name:"))).toBe(true);
    expect(check(withPrefab(namedPrefab({ slots: [slot("skin"), slot("eye")] }))).ok).toBe(true);
  });

  it("requires a skin slot, refuses a copy-pasted duplicate, and leaves name clashes to the pack", () => {
    // `skin` is the surface the variation menu may not recolour and the one a body needs to be
    // readable as a body. Draft-07 cannot compare one array item's field with another's, so
    // `uniqueItems` catches the exact duplicate here and two `jersey` slots with different colours is
    // pack.test.ts's rule — together those two are this packet's "duplicate slot" criterion, and the
    // gap is stated in the schema's own description rather than hidden.
    expect(check(withPrefab(namedPrefab({ slots: [slot("jersey"), slot("cap")] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ slots: [] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ slots: [slot("skin"), slot("skin")] }))).ok).toBe(false);
    expect(
      check(
        withPrefab(namedPrefab({ slots: [slot("skin"), slot("jersey", "#E64100"), slot("jersey", "#151515")] })),
      ).ok,
    ).toBe(true);
    // The generic half of the same rule: 06:189's shared skeleton is still a body, and `skin` is the
    // one slot its variation menu is not allowed to touch — a menu with no skin to preserve is a
    // recolour of nothing.
    expect(check(withPrefab(genericPrefab({ slots: [slot("jumpsuit"), slot("shoe")] }))).ok).toBe(false);
  });

  it("wants a six-digit hex colour and material numbers inside 0..1", () => {
    // The pattern is the form `entity-visuals.ts` and glTF's baseColorFactor both consume with no
    // conversion step; `#fff` and `orange` would each make a second colour format no reader handles.
    // roughness/metalness default to ENTITY_MATERIAL_STYLE's 0.85/0, so they are optional — but a
    // value outside 0..1 is not "the default, roughly", it is a material the renderer cannot build.
    expect(check(withPrefab(namedPrefab({ slots: [slot("skin", "#fff")] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ slots: [slot("skin", "orange")] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ slots: [slot("skin", "#GGHHII")] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ slots: [slot("skin", "#8c5a33")] }))).ok).toBe(true);
    expect(
      check(withPrefab(namedPrefab({ slots: [{ name: "skin", color: "#808080", roughness: 1.2 }] }))).ok,
    ).toBe(false);
    expect(
      check(withPrefab(namedPrefab({ slots: [{ name: "skin", color: "#808080", metalness: -0.1 }] }))).ok,
    ).toBe(false);
    expect(
      check(
        withPrefab(namedPrefab({ slots: [{ name: "skin", color: "#808080", roughness: 0.85, metalness: 0 }] })),
      ).ok,
    ).toBe(true);
  });

  it("refuses a fifth morph target or an out-of-range weight", () => {
    // Four is a budget, not a preference: 06:375-400's budgets and RNDR-002's per-instance morph state
    // both size to four, so a `grin` here is a request to widen the converter and the renderer. A
    // weight is a 0..1 blend, so 1.5 is not "more grin", it is a value nothing can render.
    expect(
      check(withPrefab(namedPrefab({ morphs: { squash: 0, stretch: 0, blink: 0, mouth_open: 0, grin: 0.5 } })))
        .ok,
    ).toBe(false);
    expect(check(withPrefab(namedPrefab({ morphs: { squash: 0, stretch: 0, blink: 1.5, mouth_open: 0 } }))).ok).toBe(
      false,
    );
    expect(
      check(withPrefab(namedPrefab({ morphs: { squash: -0.1, stretch: 0, blink: 0, mouth_open: 0 } }))).ok,
    ).toBe(false);
    expect(check(withPrefab(namedPrefab({ morphs: { squash: 0.4, stretch: 0, blink: 0, mouth_open: 1 } }))).ok).toBe(
      true,
    );
  });

  it("demands all four morph keys on a named record, by name", () => {
    // A named record's morphs are its defaults, so a half-set would leave one target's weight to
    // whatever charpipe happens to write. The error has to name the missing key: `blink` is easy to
    // drop and hard to notice in a mesh.
    const partial = check(withPrefab(namedPrefab({ morphs: { squash: 0, stretch: 0, mouth_open: 0 } })));
    expect(partial.ok).toBe(false);
    expect(partial.details.some((detail) => detail.startsWith("prefab.morphs.blink:"))).toBe(true);
    const omitted = check(
      withPrefab({
        version: 1,
        tier: "named",
        rig: "biped_v1",
        proportions: proportions(),
        slots: [slot("skin")],
        attachments: [attachment()],
        outfits: [{ name: "default_school", wornWhen: "default", pieces: ["cap"] }],
      }),
    );
    expect(omitted.ok).toBe(false);
    expect(omitted.details.some((detail) => detail.startsWith("prefab.morphs:"))).toBe(true);
  });

  it("refuses a named record with nothing to wear, no outfit, or no default outfit", () => {
    // The named row of the tier matrix (docs/ws2/05). `attachments: []` is the case worth a test of its
    // own: an empty array is schema-clean under `items` alone, and it is the shape a deleted block
    // leaves behind. The default outfit is what D-203 hinges on — the apron exists but is not worn, so
    // some outfit has to say what IS worn when nothing else applies.
    expect(check(withPrefab(namedPrefab({ attachments: [] }))).ok).toBe(false);
    const noAttachments = { ...namedPrefab() } as Record<string, unknown>;
    delete noAttachments.attachments;
    expect(check(withPrefab(noAttachments)).ok).toBe(false);
    const noOutfits = { ...namedPrefab() } as Record<string, unknown>;
    delete noOutfits.outfits;
    expect(check(withPrefab(noOutfits)).ok).toBe(false);
    expect(
      check(
        withPrefab(
          namedPrefab({ outfits: [{ name: "kitchen_apron", wornWhen: "kitchen", pieces: ["apron"] }] }),
        ),
      ).ok,
    ).toBe(false);
  });

  it("refuses a variation menu on a named record", () => {
    // A named character is one body at one set of proportions; 06:142-196 puts them on the other side
    // of the line from the generic cast. Ajv reports a `not` violation generically, which is the same
    // shape prop.schema.json's interaction-verb rule already prints, so the wording is expected here.
    const withMenu = check(withPrefab(namedPrefab({ variation: variation() })));
    expect(withMenu.ok).toBe(false);
    expect(withMenu.details.some((detail) => detail.includes("must NOT be valid"))).toBe(true);
  });

  it("requires the menu on a generic record and forbids it an outfit list", () => {
    // The generic row: the menu is the only difference between two generic records, so a generic
    // record without one is a second copy of the same body. Outfits are forbidden because canon gives
    // the generic cast no wardrobe (06:189) — and because an outfit name with no `default` allowed
    // would be a hole in the tier split the converter would have to guess its way through.
    const noMenu = { ...genericPrefab() } as Record<string, unknown>;
    delete noMenu.variation;
    expect(check(withPrefab(noMenu)).ok).toBe(false);
    expect(check(withPrefab(genericPrefab({ outfits: [{ name: "default", wornWhen: "default", pieces: ["cap"] }] }))).ok).toBe(
      false,
    );
  });

  it("keeps every generic attachment hidden and every generic morph zero", () => {
    // 06:189's generic cast is a shared skeleton: the pieces are a catalogue of what it COULD wear, so a
    // `visible: true` would put a cap on every hall monitor at once. Morphs may be restated, but only as
    // the four zeros the shared body carries — a non-zero default would differ per record while the
    // .glb behind it is one file per rig, which is the contradiction the tier matrix exists to prevent.
    expect(check(withPrefab(genericPrefab({ attachments: [attachment({ visible: true })] }))).ok).toBe(false);
    expect(
      check(withPrefab(genericPrefab({ attachments: [attachment({ visible: false }), attachment({ piece: "hair", slot: "hair", visible: false })] }))).ok,
    ).toBe(true);
    expect(
      check(withPrefab(genericPrefab({ morphs: { squash: 0, stretch: 0, blink: 0.5, mouth_open: 0 } }))).ok,
    ).toBe(false);
    expect(
      check(withPrefab(genericPrefab({ morphs: { squash: 0, stretch: 0, blink: 0, mouth_open: 0 } }))).ok,
    ).toBe(true);
  });

  it("refuses an attachment outside the piece, part and socket vocabularies", () => {
    // charpipe emits one node per attachment and the renderer toggles it by name, so all three lists
    // are closed: a `sword` on a `hip` at a `left` socket is code three components do not have. A
    // missing `visible` is the quieter mistake — the piece whose default nobody wrote down.
    expect(check(withPrefab(namedPrefab({ attachments: [attachment({ piece: "sword" })] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ attachments: [attachment({ part: "hip" })] }))).ok).toBe(false);
    expect(check(withPrefab(namedPrefab({ attachments: [attachment({ socket: "left" })] }))).ok).toBe(false);
    expect(
      check(withPrefab(namedPrefab({ slots: [slot("skin"), slot("hoodie")], attachments: [attachment()] }))).ok,
    ).toBe(false);
    const noVisibility = attachment() as Record<string, unknown>;
    delete noVisibility.visible;
    expect(check(withPrefab(namedPrefab({ attachments: [noVisibility] }))).ok).toBe(false);
    // `hair` is the fourth piece, and 06:189's generic-only one — legal for either tier to declare.
    expect(check(withPrefab(namedPrefab({ attachments: [attachment({ piece: "hair", slot: "hair" })] }))).ok).toBe(
      true,
    );
  });

  it("bounds the generic menu: scales, girth, varying slots, attach sets, variant count", () => {
    // Every bound here is 05's, and each one exists because a downstream component sizes itself to it:
    // the height window keeps one skeleton under a student and a principal, girth keeps 06:195's
    // silhouette readable, `skin` is absent from varySlots because the shared base has one skin, and
    // RNDR-002 reads maxVariants as its material-clone ceiling — hence 1..16, not "as many as you like".
    expect(check(withPrefab(genericPrefab({ variation: variation({ maxVariants: 0 }) }))).ok).toBe(false);
    expect(check(withPrefab(genericPrefab({ variation: variation({ maxVariants: 17 }) }))).ok).toBe(false);
    expect(
      check(withPrefab(genericPrefab({ variation: variation({ maxVariants: 6.5 }) }))).ok,
    ).toBe(false);
    expect(
      check(withPrefab(genericPrefab({ variation: variation({ heightScaleRange: [0.5, 1.5] }) }))).ok,
    ).toBe(false);
    expect(
      check(withPrefab(genericPrefab({ variation: variation({ heightScaleRange: [0.9] }) }))).ok,
    ).toBe(false);
    expect(check(withPrefab(genericPrefab({ variation: variation({ girthRange: [0, 0.9] }) }))).ok).toBe(false);
    expect(check(withPrefab(genericPrefab({ variation: variation({ varySlots: ["skin"] }) }))).ok).toBe(false);
    expect(check(withPrefab(genericPrefab({ variation: variation({ varySlots: [] }) }))).ok).toBe(false);
    expect(check(withPrefab(genericPrefab({ variation: variation({ attachSets: [["sword"]] }) }))).ok).toBe(false);
    expect(check(withPrefab(genericPrefab({ variation: variation({ attachSets: [[]] }) }))).ok).toBe(false);
    const noMenu = check(withPrefab(genericPrefab({ variation: variation({ seed: 7 }) })));
    expect(noMenu.ok).toBe(false);
    expect(noMenu.details.some((detail) => detail.startsWith("prefab.variation"))).toBe(true);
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

describe("bark.schema.json / cue.schema.json — the audio kinds (BARK-001)", () => {
  const shipped = loadContentSchemas(repoDefaultSchemaDir());

  /** The smallest record `bark.schema.json` accepts — a line the ambient crowd can say. */
  const barkRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "bark.student_laugh",
    displayName: "Student Laugh",
    debugLabel: "STUDENT_LAUGH",
    speaker: "char.generic_student",
    text: "Did he just— oh, that's terrible.",
    ...over,
  });

  /** The smallest record `cue.schema.json` accepts: one impact sound on the strip gags live on. */
  const cueRecord = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: "cue.cartoon_fart",
    displayName: "Cartoon Fart",
    debugLabel: "CARTOON_FART",
    bus: "sfx",
    ...over,
  });

  /** Both verdicts at once: the shape-check plus the field paths the report would print. */
  function check(kind: "bark" | "cue", record: Record<string, unknown>): { ok: boolean; details: string[] } {
    const id = kind === "bark" ? "bark.student_laugh" : "cue.cartoon_fart";
    const validate = schemaForContentId(shipped, id)?.validate;
    if (validate === undefined) throw new Error(`${kind}.schema.json is not registered for prefix ${kind}.`);
    const ok = validate(record);
    return { ok, details: formatSchemaErrors(validate.errors) };
  }

  it("shape-checks a bark and refuses an id that is not a BarkId", () => {
    // BARK-001's premise is that the id does double duty — the react stage's reference and the
    // recording's address — so the grammar is the load-bearing field. A bare slug and a capitalised id
    // are the two ways a hand-authored file drifts off the D-813 grammar; `cue.` on a bark would make
    // a prank's reactSteps resolve to the wrong kind of record entirely.
    expect(check("bark", barkRecord()).ok).toBe(true);
    expect(check("bark", barkRecord({ id: "student_laugh" })).ok).toBe(false);
    expect(check("bark", barkRecord({ id: "bark.StudentLaugh" })).ok).toBe(false);
    expect(check("bark", barkRecord({ id: "cue.student_laugh" })).ok).toBe(false);
  });

  it("demands a speaker and copy, and refuses a bark that is only an audio id", () => {
    // The two required fields that make this kind a record rather than a filename (D-753). Without
    // `speaker` there is nobody to address the line to; without `text` the pack holds a slot in an
    // audio manifest, which is exactly the state this packet retires.
    const noSpeaker = { ...barkRecord() } as Record<string, unknown>;
    delete noSpeaker.speaker;
    expect(check("bark", noSpeaker).ok).toBe(false);
    const noText = { ...barkRecord() } as Record<string, unknown>;
    delete noText.text;
    expect(check("bark", noText).ok).toBe(false);
    expect(check("bark", barkRecord({ text: "" })).ok).toBe(false);
    // The speaker is a CharacterId rather than a name, because the point is that the validator can go
    // and look for it — pass 4 refuses a line no shipped character can say. `char.roger` is legal: the
    // player gets reaction lines too, and this schema is not where the pack decides who speaks.
    expect(check("bark", barkRecord({ speaker: "Randy" })).ok).toBe(false);
    expect(check("bark", barkRecord({ speaker: "npc.17" })).ok).toBe(false);
    expect(check("bark", barkRecord({ speaker: "char.roger" })).ok).toBe(true);
  });

  it("keeps a cue's bus inside the strips @rbr2/audio builds", () => {
    // packages/shared/src/audio.ts owns the seven names and the adapter refuses anything else at
    // runtime, so a bus outside the enum would be a record that can never play. `sfx` is that package's
    // default for a cue with no bus, and the schema still requires the field — the pack says which
    // strip a sound belongs to instead of inheriting one by omission.
    expect(check("cue", cueRecord()).ok).toBe(true);
    for (const bus of ["master", "music", "bark", "redbulls", "ui", "ambience"]) {
      expect(check("cue", cueRecord({ bus })).ok).toBe(true);
    }
    expect(check("cue", cueRecord({ bus: "prank" })).ok).toBe(false);
    expect(check("cue", cueRecord({ bus: "SFX" })).ok).toBe(false);
    const noBus = { ...cueRecord() } as Record<string, unknown>;
    delete noBus.bus;
    expect(check("cue", noBus).ok).toBe(false);
  });

  it("marks a held sound as a loop without inventing a second kind", () => {
    // `cue.fire_bell_loop` is audio that does not stop by itself. IAudio.playCue has no loop control
    // yet, so `loop` is authored intent for the audio packet that adds the switch — a boolean on the
    // one kind, not a `cue.loop.*` namespace beside it.
    expect(check("cue", cueRecord({ id: "cue.fire_bell_loop", loop: true })).ok).toBe(true);
    expect(check("cue", cueRecord({ loop: false })).ok).toBe(true);
    expect(check("cue", cueRecord({ loop: "yes" })).ok).toBe(false);
  });

  it("refuses an unknown field and a debug label outside the overlay's grammar", () => {
    // `additionalProperties: false` is the rule every schema file here runs: a field nothing loads is a
    // gate failure, not data a future packet might want. A volume on a content record is also the wrong
    // layer — the mixer owns levels, and a per-record gain would be a second, undocumented mixer.
    expect(check("bark", barkRecord({ volumeDb: -3 })).ok).toBe(false);
    expect(check("cue", cueRecord({ volume: 0.5 })).ok).toBe(false);
    expect(check("bark", barkRecord({ debugLabel: "student_laugh" })).ok).toBe(false);
    expect(check("cue", cueRecord({ debugLabel: "cartoon fart" })).ok).toBe(false);
    // `assetId` is the escape hatch for a recording filed under a different id, and it stays inside the
    // kind's own grammar so the dispatcher's fallback (`assetId ?? id`) cannot aim at another kind.
    expect(check("cue", cueRecord({ assetId: "cue.cartoon_fart_v2" })).ok).toBe(true);
    expect(check("bark", barkRecord({ assetId: "cue.student_laugh" })).ok).toBe(false);
  });
});

