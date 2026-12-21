/**
 * `RenderEntity.visualState` — ARCH-003, the field CHAR-002, CHAR-004 and
 * RNDR-002 each separately filed as XWR-1: the one place a character's
 * presentation (morph influences, worn pieces, per-slot tint, generic variant)
 * travels from game code to the renderer without either side reaching into the
 * other's objects.
 *
 * Two things have to hold here, and the first is what makes the change safe to
 * land over shipped callers:
 *   - **Additive.** A `RenderEntity` without `visualState` — every literal the
 *     repo already builds in `apps/web`, `render-three` and `testing` — keeps
 *     compiling, keeps the same key set, and keeps the same JSON.
 *   - **Exact.** The three vocabularies are the lists
 *     `docs/ws2/05_parameter_schema.md` and `char.schema.json` declare, in their
 *     order, because charpipe bakes morph targets positionally and names the glTF
 *     materials after the slot list.
 *
 * The vocabularies are transcribed, not read from the schema: `@rbr2/shared`
 * imports nothing (07 "Dependency rule"), so the schema enum and these tuples are
 * deliberately two lists kept honest by charpipe's tests rather than by a
 * cross-package import. This file is the TypeScript-side half of that pin.
 */
import { describe, expect, it } from "vitest";
import {
  CAMERA_PRESET_IDS,
  CHARACTER_ATTACHMENT_PIECES,
  CHARACTER_MORPH_TARGETS,
  CHARACTER_SLOT_NAMES,
  clampMorphInfluence,
  IDENTITY_TRANSFORM,
  isCameraPresetId,
  isCharacterSlotName,
  type CameraCommand,
  type CameraPresetId,
  type CameraState,
  type CharacterSlotName,
  type CharacterVisualState,
  type IRenderer,
  type RayHit,
  type RenderEntity,
} from "./index";

// Compile-time assertions, checked by `tsc --noEmit` and never at runtime — which
// is the point: the shapes below must be constructible with no casts, and the
// three after them must stay impossible.
const bareEntity: RenderEntity = {
  entityId: "entity.npc_roger_a",
  primitive: { kind: "capsule", radius: 0.35, height: 1.7 },
  transform: IDENTITY_TRANSFORM,
  color: 0xe64100,
  debugLabel: "Roger",
};

/** All nine slots at once — the shape a full recolour has to accept untouched. */
const nineSlotTint: Required<CharacterVisualState>["slots"] = {
  skin: 0x8c5a33,
  hair: 0x151515,
  eye: 0x202020,
  jersey: 0xe64100,
  jumpsuit: 0xe64100,
  cap: 0x151515,
  shoe: 0x202020,
  apron: 0xf2f0ea,
  backpack: 0x2c4a7a,
};

const fullVisualState: CharacterVisualState = {
  morphs: { squash: 0.4, stretch: 0, blink: 1, mouth_open: 0.25 },
  attachments: ["cap", "backpack"],
  slots: nineSlotTint,
  variantIndex: 3,
};

const dressedEntity: RenderEntity = {
  entityId: "entity.npc_roger_a",
  primitive: { kind: "mesh", meshId: "char.roger" },
  transform: IDENTITY_TRANSFORM,
  color: 0xe64100,
  visualState: fullVisualState,
};

// Rule 2 of the contract: the field is ignored on a non-mesh primitive, never an
// error, so a placeholder capsule carrying look state still renders. The type
// therefore must not couple `visualState` to a primitive kind.
const placeholderWithLook: RenderEntity = {
  entityId: "entity.npc_roger_placeholder",
  primitive: { kind: "capsule", radius: 0.35, height: 1.7 },
  transform: IDENTITY_TRANSFORM,
  visualState: { attachments: [] },
};

// @ts-expect-error "cape" is not one of the nine closed material slots (char.schema.json `prefabSlotName`).
const capeSlot: CharacterSlotName = "cape";
// @ts-expect-error a fifth morph target is a converter and renderer change (07 Q5), not a key to invent.
const fifthMorph: CharacterVisualState = { morphs: { chin_up: 1 } };
// @ts-expect-error `attachments` names wearable pieces, not material slots — nothing wears a shoe.
const shoeAsPiece: CharacterVisualState = { attachments: ["shoe"] };

describe("CHARACTER_SLOT_NAMES", () => {
  it("is the nine-slot vocabulary in the schema's order", () => {
    // docs/ws2/05_parameter_schema.md "Closed vocabularies" and char.schema.json's
    // `prefabSlotName` enum. Order is load-bearing — it is the order charpipe
    // emits materials in — so it is asserted as a sequence, not as a set.
    expect([...CHARACTER_SLOT_NAMES]).toEqual([
      "skin",
      "hair",
      "eye",
      "jersey",
      "jumpsuit",
      "cap",
      "shoe",
      "apron",
      "backpack",
    ]);
  });

  it("keeps `skin` and carries no duplicates", () => {
    // 05:15 — `slots` "must contain skin": the body under the wardrobe always has
    // a slot to tint, so a consumer may rely on the name existing.
    expect(CHARACTER_SLOT_NAMES).toContain("skin");
    expect(new Set(CHARACTER_SLOT_NAMES).size).toBe(CHARACTER_SLOT_NAMES.length);
  });
});

describe("CHARACTER_ATTACHMENT_PIECES", () => {
  it("is the four wearable pieces in the schema's order", () => {
    expect([...CHARACTER_ATTACHMENT_PIECES]).toEqual(["cap", "hair", "apron", "backpack"]);
  });

  it("names only pieces that also have a material slot", () => {
    // char.schema.json's `prefabAttachment.slot` $refs `prefabSlotName`: a worn
    // piece draws its colour from a slot of the same name. A piece outside the
    // slot list would be geometry nothing can tint.
    for (const piece of CHARACTER_ATTACHMENT_PIECES) {
      expect(isCharacterSlotName(piece)).toBe(true);
    }
  });
});

describe("CHARACTER_MORPH_TARGETS", () => {
  it("is exactly the four targets, in the order the converter bakes them", () => {
    // 06:375-400 budgets both quality tiers around four targets, and charpipe
    // writes influences by target index — so a reorder is a re-bake, not a rename.
    expect([...CHARACTER_MORPH_TARGETS]).toEqual(["squash", "stretch", "blink", "mouth_open"]);
  });
});

describe("isCharacterSlotName", () => {
  it("accepts every name the vocabulary declares", () => {
    for (const name of CHARACTER_SLOT_NAMES) expect(isCharacterSlotName(name)).toBe(true);
  });

  it("rejects near-misses instead of coercing them", () => {
    for (const value of ["cape", "", "SKIN", "skin ", " skin", "jersey_", "back pack"]) {
      expect(isCharacterSlotName(value)).toBe(false);
    }
  });

  it("narrows an untrusted string to a slot key", () => {
    // The predicate exists so a caller that read names out of JSON can index a
    // `Record<CharacterSlotName, …>` without a cast.
    const trusted: CharacterSlotName[] = ["skin", "cape", "apron"].filter(isCharacterSlotName);
    expect(trusted).toEqual(["skin", "apron"]);
  });
});

describe("clampMorphInfluence", () => {
  it("folds out-of-range influences into the closed interval", () => {
    expect(clampMorphInfluence(-1)).toBe(0);
    expect(clampMorphInfluence(2)).toBe(1);
    expect(clampMorphInfluence(-Infinity)).toBe(0);
    expect(clampMorphInfluence(Infinity)).toBe(1);
  });

  it("folds NaN to 0 instead of poisoning a morph buffer", () => {
    // NaN is the one value clamping alone cannot handle: Math.min/max would
    // propagate it, and a NaN morph influence never leaves the mesh.
    expect(clampMorphInfluence(NaN)).toBe(0);
  });

  it("leaves in-range values alone, boundaries included", () => {
    for (const value of [0, 0.001, 0.5, 0.999, 1]) {
      expect(clampMorphInfluence(value)).toBe(value);
      expect(clampMorphInfluence(clampMorphInfluence(value))).toBe(value);
    }
  });
});

describe("RenderEntity.visualState", () => {
  it("adds nothing to an entity that does not use it", () => {
    // The regression that matters: every caller predating this packet builds
    // literals like `bareEntity`, so the key must be absent rather than present
    // and undefined — that is what keeps a debug-overlay key dump and a save
    // round-trip looking exactly as they did before.
    expect(bareEntity.visualState).toBeUndefined();
    expect("visualState" in bareEntity).toBe(false);
    expect(Object.keys(bareEntity).sort()).toEqual([
      "color",
      "debugLabel",
      "entityId",
      "primitive",
      "transform",
    ]);
    expect(JSON.parse(JSON.stringify(bareEntity))).toEqual(bareEntity);
  });

  it("carries a fully specified state through JSON unchanged", () => {
    // RenderEntity crosses the adapter boundary as plain data (07:192-197:
    // descriptors, not Three.js classes), so the new field must survive the
    // structured clone a save or a debug overlay performs.
    expect(JSON.parse(JSON.stringify(dressedEntity))).toEqual(dressedEntity);
    expect(dressedEntity.visualState).toBe(fullVisualState);
  });

  it("keeps `attachments: []` distinct from omitting attachments", () => {
    // Rule 4: `attachments` replaces the visible set. `[]` is the legal "wears
    // nothing"; omission means "keep the binder's defaultVisible". Collapsing the
    // two would strip a character's cap the first time an empty outfit came
    // through (02:66 keeps the apron kitchen-only, so empty sets are normal).
    const wearsNothing: CharacterVisualState = { attachments: [] };
    const unspecified: CharacterVisualState = {};
    expect(wearsNothing.attachments).toEqual([]);
    expect(unspecified.attachments).toBeUndefined();
  });

  it("takes all nine slot colours without a cast", () => {
    expect(Object.keys(nineSlotTint)).toHaveLength(CHARACTER_SLOT_NAMES.length);
  });

  it("stays legal on a placeholder capsule", () => {
    // Rule 2: sendable to any primitive, meaningful only to `kind: "mesh"`. Both
    // facts are compile-time ones; the assertion only pins that both entities
    // exist as written.
    expect(placeholderWithLook.primitive.kind).toBe("capsule");
    expect(placeholderWithLook.visualState).toEqual({ attachments: [] });
  });

  it("keeps rejecting names the schema never declared", () => {
    // These values exist only so the three `@ts-expect-error` pins above stay
    // pinned: TypeScript accepting any of them is the failure this line reports.
    expect([capeSlot, fifthMorph, shoeAsPiece]).toHaveLength(3);
  });
});

/* ── ARCH-004: the camera-control contract (D-726…D-730) ─────────────────────────────────────── */

/**
 * Same idiom as above: these literals compile or the gate fails, and they are what let `PLY-003` build
 * commands with no cast. The `@ts-expect-error` lines are the closed union's other half — D-730 gives
 * the mouse yaw, pitch and zoom only and D-731 forbids roll, so a fifth variant or a misspelled preset
 * has to stay unconstructible.
 */
const yawCommand: CameraCommand = { kind: "yaw", deltaYaw: 0.1 };
const pitchCommand: CameraCommand = { kind: "pitch", deltaPitch: -0.05 };
const zoomCommand: CameraCommand = { kind: "zoom", deltaDistance: -0.5 };
const presetCommand: CameraCommand = { kind: "setPreset", presetId: "over_shoulder" };
const allCommands: readonly CameraCommand[] = [yawCommand, pitchCommand, zoomCommand, presetCommand];

// @ts-expect-error a fifth command kind is a contract change nothing in D-730 authorises, and roll in particular is refused by D-731.
const rollCommand: CameraCommand = { kind: "roll", deltaRoll: 0.1 };
// @ts-expect-error `over-shoulder` with a hyphen is not a preset name, and the union has no room for near-misses.
const hyphenPreset: CameraPresetId = "over-shoulder";
// @ts-expect-error a yaw command without its delta is not a command; there is no sensible default for "turn a bit".
const incompleteYaw: CameraCommand = { kind: "yaw" };

/** A `CameraState` as every caller from ARCH-001 to RNDR-003 wrote it — five keys, no more. */
const bareCamera: CameraState = {
  target: { x: 0, y: 1, z: 0 },
  distance: 6,
  yaw: 0,
  pitch: 0.25,
  fieldOfViewDeg: 60,
};

/** The same state with all four D-727 fields supplied. */
const framedCamera: CameraState = {
  ...bareCamera,
  presetId: "classic",
  shoulderOffset: { x: 0.4, y: 0, z: 0 },
  headHeight: 1.6,
  followStiffness: 0.35,
};

// @ts-expect-error there is no `roll` on `CameraState` either (D-731): the rig cannot express it, so the contract must not offer it.
const cameraWithRoll: CameraState = { ...bareCamera, roll: 0.2 };

/** Keys of an interface whose members may be omitted — how "optional" gets pinned here. */
type OptionalKeys<T> = { [K in keyof T]-?: undefined extends T[K] ? K : never }[keyof T];

/**
 * `IRenderer`'s optional members, exactly: `raycastScene` (D-728 — absence *is* the report "this
 * renderer has no occlusion"), `getCameraState` (`PLY-004` — absence *is* the report "this renderer owns
 * no camera rig to read back", which `boot`'s player-movement system turns into a degradation line rather
 * than a crash), and the pre-existing `onDeviceLost`. `sendCameraCommand` is deliberately absent from
 * that set: a renderer that cannot take a command cannot be orbited, and `PLY-003`'s
 * "nothing else sends camera commands" is only assertable against a surface every renderer has.
 */
type ExpectedOptional = "onDeviceLost" | "raycastScene" | "getCameraState";
const optionalRendererMembers: OptionalKeys<IRenderer>[] = [
  "onDeviceLost",
  "raycastScene",
  "getCameraState",
];
const optionalMembersPin: [ExpectedOptional] extends [OptionalKeys<IRenderer>]
  ? [OptionalKeys<IRenderer>] extends [ExpectedOptional]
    ? true
    : never
  : never = true;

/** A compile check that the command channel's signature is the one `PLY-003` calls. */
const sendCameraCommand: IRenderer["sendCameraCommand"] = (command: CameraCommand): void => {
  void command.kind;
};

/** The ray's optionality is a value-level fact too: `?.` is the only correct way to ask. */
const askForOcclusion = (renderer: Pick<IRenderer, "raycastScene">): RayHit | null =>
  renderer.raycastScene?.({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 }, 5) ?? null;

describe("CAMERA_PRESET_IDS", () => {
  it("is the four framings D-726 names, in his order", () => {
    // The names are contract; the numbers behind them are `render-three`'s. The sequence is asserted
    // because a fifth name means a new row in `CAMERA_PRESETS`, in `settings.cameraPreset` and in the
    // `?cam=` debug handle at the same time.
    expect([...CAMERA_PRESET_IDS]).toEqual(["over_shoulder", "classic", "close", "wide"]);
    expect(new Set(CAMERA_PRESET_IDS).size).toBe(CAMERA_PRESET_IDS.length);
  });
});

describe("isCameraPresetId", () => {
  it("accepts every name the union declares", () => {
    for (const name of CAMERA_PRESET_IDS) expect(isCameraPresetId(name)).toBe(true);
  });

  it("rejects near-misses instead of coercing them", () => {
    // `?cam=<arbitrary string>` arrives from a URL (D-726), so this predicate is the only thing between
    // a typo in an address bar and a framing the renderer never built.
    for (const value of [
      "",
      "over-shoulder",
      "OVER_SHOULDER",
      " over_shoulder",
      "third_person",
      "wide ",
    ]) {
      expect(isCameraPresetId(value)).toBe(false);
    }
  });

  it("narrows an untrusted string so a caller can index the preset table without a cast", () => {
    const trusted: CameraPresetId[] = ["classic", "hallway", "close"].filter(isCameraPresetId);
    expect(trusted).toEqual(["classic", "close"]);
  });
});

describe("CameraCommand", () => {
  it("discriminates on `kind` and nothing else", () => {
    // An exhaustive switch with no `default`: it stops compiling the day a variant is added without
    // this being revisited. `PLY-003` (input → command) and `RNDR-004` (command → rig) both switch on
    // `kind`, and neither may fall through quietly.
    const label = (command: CameraCommand): string => {
      switch (command.kind) {
        case "yaw":
          return `yaw ${command.deltaYaw}`;
        case "pitch":
          return `pitch ${command.deltaPitch}`;
        case "zoom":
          return `zoom ${command.deltaDistance}`;
        case "setPreset":
          return `preset ${command.presetId}`;
      }
    };
    expect(allCommands.map(label)).toEqual([
      "yaw 0.1",
      "pitch -0.05",
      "zoom -0.5",
      "preset over_shoulder",
    ]);
  });

  it("carries a delta in three variants and an id in the fourth", () => {
    // Deltas, never absolutes: the caller must not need the rig's current clamped value to build a
    // command, because D-730 gives the clamps to the renderer. Only `setPreset` names something.
    expect([yawCommand, pitchCommand, zoomCommand].map((c) => c.kind)).toEqual([
      "yaw",
      "pitch",
      "zoom",
    ]);
    expect(presetCommand).toEqual({ kind: "setPreset", presetId: "over_shoulder" });
  });

  it("keeps roll and half-specified commands unconstructible", () => {
    expect([rollCommand, incompleteYaw]).toHaveLength(2);
  });

  it("gives every renderer the command channel while the ray and the camera read stay optional", () => {
    // The two halves of D-728/D-730's asymmetry in one assertion: the command surface is required, the
    // scene ray is not. `PLY-004` adds the third member of the optional set for the same reason the ray
    // is optional — a fake or headless adapter with no camera rig must not be forced to invent one.
    expect(typeof sendCameraCommand).toBe("function");
    expect(optionalRendererMembers.slice().sort()).toEqual([
      "getCameraState",
      "onDeviceLost",
      "raycastScene",
    ]);
    expect(optionalMembersPin).toBe(true);
  });

  it("answers `null` for a renderer that never defines the ray", () => {
    // D-728: absence means "no occlusion", and `?.` is the only correct way to ask. Making this method
    // required would force every fake in `packages/testing` to grow a scene graph to lie to.
    expect(askForOcclusion({})).toBeNull();
    const hit: RayHit = {
      entityId: "hallway.wall.north",
      point: { x: 0, y: 1, z: -2 },
      normal: { x: 0, y: 0, z: 1 },
      distance: 2,
    };
    expect(askForOcclusion({ raycastScene: () => hit })).toBe(hit);
  });
});

describe("CameraState", () => {
  it("adds nothing to a state that does not use the new fields", () => {
    // The acceptance bar D-727 names: every existing `CameraState` literal — `DEFAULT_CAMERA_STATE`,
    // `DEFAULT_CHASE_CAMERA`, both apps' boot paths — keeps compiling and keeps its key set. Absent
    // rather than present-and-undefined is what keeps a debug dump byte-identical.
    expect(Object.keys(bareCamera).sort()).toEqual([
      "distance",
      "fieldOfViewDeg",
      "pitch",
      "target",
      "yaw",
    ]);
    expect(JSON.parse(JSON.stringify(bareCamera))).toEqual(bareCamera);
  });

  it("carries all four D-727 fields through JSON unchanged", () => {
    // `CameraState` is plain data across the adapter boundary (07 "Renderer abstraction"), so the new
    // fields must survive a structured clone exactly as `visualState` must.
    expect(JSON.parse(JSON.stringify(framedCamera))).toEqual(framedCamera);
    expect(framedCamera.presetId).toBe("classic");
  });

  it("keeps `followStiffness: 0` distinct from omitting it", () => {
    // `0` is a legal tuning value — "the spring may lag as far as the rig allows" — while omission is
    // "use the renderer's default". Collapsing them would silently re-stiffen every loose follow.
    const loose: CameraState = { ...bareCamera, followStiffness: 0 };
    const unspecified: CameraState = { ...bareCamera };
    expect(loose.followStiffness).toBe(0);
    expect("followStiffness" in unspecified).toBe(false);
  });

  it("keeps roll out of the framing", () => {
    expect([cameraWithRoll, hyphenPreset]).toHaveLength(2);
  });
});




