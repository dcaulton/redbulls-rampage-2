/**
 * DSGN-002 — the controller half of the live preview, which is the half that can go wrong quietly.
 *
 * `preview.ts` is split so that the debounce, the one-document rule and the asset-swap order can be
 * tested without a browser or a GPU: the controller talks to a `PreviewRendererApi`, and charpipe is
 * behind `BuildPrefab`. Both are faked here. The mount — canvas, frame loop, orbit input — is not
 * tested, and `dev-route.test.ts` is where the real pipeline is exercised.
 *
 * What these pin: the asset-id sanitisation that keeps a mid-typed id out of the committed pack, the
 * fetcher's refusal paths, and the dispose contract stated at the top of `preview.ts` — every swap
 * releases the asset the previous render used, resident assets never exceed one, and the entity is
 * created only after its load resolves.
 */
import { describe, expect, it } from "vitest";
import {
  PREVIEW_ASSET_PREFIX,
  PREVIEW_ENTITY_ID,
  PREVIEW_POSE_IDS,
  PREVIEW_SPIN_RAD_PER_SEC,
  PREVIEW_UNNAMED_ASSET_ID,
  TURNTABLE_STEP_DEG,
  PreviewBuildRefusedError,
  createPoseHold,
  createPreviewController,
  createTurntable,
  poseById,
  previewAssetId,
  previewBuildFetcher,
  previewRootOf,
  type PreviewBuild,
  type PreviewController,
  type PreviewEdit,
  type PreviewRendererApi,
} from "./preview";

/**
 * What an adapter reports about its character cache, read off the API the controller is written
 * against. Spelled through `PreviewRendererApi` rather than named from `@rbr2/render-three`: a test
 * under `apps/**` may not import that package (eslint boundary rule), and a fake should follow the
 * interface it is standing in for instead of a second copy of its name.
 */
type LibraryStats = ReturnType<PreviewRendererApi["characterAssetStats"]>;

// ---------------------------------------------------------------------------
// The two fakes
// ---------------------------------------------------------------------------

/** The stats shape saying "nothing resident", for a renderer with no scene yet. */
const emptyStats = (): LibraryStats => ({
  assets: 0,
  loads: 0,
  cacheHits: 0,
  failures: 0,
  instances: {},
});

/**
 * The adapter as the controller sees it: what is loaded, what is in the scene graph, and what has
 * been given back, in the order it happened. `failLoad` stands in for a model that parses and then
 * cannot upload.
 */
class FakeRenderer {
  readonly calls: string[] = [];
  readonly loaded: string[] = [];
  readonly released: string[] = [];
  resident: string[] = [];
  sceneEntities = 0;
  failLoad = false;

  createOrUpdateEntity(): void {
    this.sceneEntities += 1;
    this.calls.push("entity");
  }

  removeEntity(): void {
    this.sceneEntities -= 1;
    this.calls.push("remove-entity");
  }

  async loadCharacterAsset(assetId: string): Promise<unknown> {
    this.calls.push(`load:${assetId}`);
    if (this.failLoad) {
      this.failLoad = false;
      throw new Error("no gpu to upload it to");
    }
    this.loaded.push(assetId);
    this.resident = [assetId];
    return {};
  }

  disposeCharacterAsset(assetId: string): boolean {
    this.calls.push(`release:${assetId}`);
    this.released.push(assetId);
    this.resident = this.resident.filter((id) => id !== assetId);
    return true;
  }

  characterAssetStats(): LibraryStats {
    if (this.resident.length === 0) return emptyStats();
    return {
      ...emptyStats(),
      assets: this.resident.length,
      loads: this.loaded.length,
      instances: Object.fromEntries(this.resident.map((id) => [id, this.sceneEntities])),
    };
  }
}

const build = (glb: string): PreviewBuild => ({
  glb: new TextEncoder().encode(glb),
  binder: { assetId: "unused", version: 1 },
  bounds: { min: [-0.3, 0, -0.2], max: [0.3, 1.8, 0.2] },
});

const edit = (characterId: string, overrides: Partial<PreviewEdit> = {}): PreviewEdit => ({
  characterId,
  prefab: { version: 1, slots: [{ itemId: "shirt.basic", color: "#3aa655" }] },
  valid: true,
  ...overrides,
});

/** A controller whose builds are instant, so `flush()` is the only waiting a test has to do. */
function harness(
  renderer: FakeRenderer = new FakeRenderer(),
  debounceMs = 0,
): {
  controller: PreviewController;
  renderer: FakeRenderer;
  built: { assetId: string; prefab: unknown }[];
} {
  const built: { assetId: string; prefab: unknown }[] = [];
  const controller = createPreviewController({
    renderer,
    debounceMs,
    warn: () => {},
    build: async (assetId, prefab) => {
      built.push({ assetId, prefab });
      return build(`glb-for-${assetId}`);
    },
  });
  return { controller, renderer, built };
}

// ---------------------------------------------------------------------------
// The asset id, which is the one place a typo could reach the pack
// ---------------------------------------------------------------------------

describe("previewAssetId", () => {
  it("hangs the preview prefix off the record id, without doubling char.", () => {
    expect(previewAssetId("char.roger")).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
    expect(previewAssetId("roger")).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
    expect(previewAssetId("  Char.Roger  ")).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
  });

  it("replaces what a loader would refuse rather than red-painting the panel", () => {
    // `httpCharacterAssetSource` refuses `..`, `/` and `\`; a half-typed id becomes `_` here instead
    // of becoming a load failure, and the leading dots cannot survive as a path at all.
    expect(previewAssetId("../../etc/passwd")).toBe(`${PREVIEW_ASSET_PREFIX}etc_passwd`);
    expect(previewAssetId("Roger Dukey")).toBe(`${PREVIEW_ASSET_PREFIX}roger_dukey`);
    expect(previewAssetId("roger#1")).toBe(`${PREVIEW_ASSET_PREFIX}roger_1`);
  });

  it("names a document that has no id yet, and never an empty asset", () => {
    expect(previewAssetId("")).toBe(PREVIEW_UNNAMED_ASSET_ID);
    expect(previewAssetId("...")).toBe(PREVIEW_UNNAMED_ASSET_ID);
  });

  it("caps the id, because it becomes a cache key and a debug label", () => {
    expect(previewAssetId("r".repeat(200))).toBe(`${PREVIEW_ASSET_PREFIX}${"r".repeat(64)}`);
  });
});

// ---------------------------------------------------------------------------
// The dev-route client
// ---------------------------------------------------------------------------

/** The response shape the fetcher reads — `{ ok, status, text() }` — without involving undici. */
const reply = (status: number, payload: unknown): Response => {
  const text = typeof payload === "string" ? payload : JSON.stringify(payload);
  return { ok: status >= 200 && status < 300, status, text: async () => text } as unknown as Response;
};

/** A route that always succeeds, and the record of what it was asked for. */
function okRoute(): { asks: { url: string; init: RequestInit }[]; fetch: typeof globalThis.fetch } {
  const asks: { url: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    asks.push({ url: String(url), init: init ?? {} });
    return reply(200, {
      assetId: "char.preview_roger",
      glb: Buffer.from("glTF-bytes").toString("base64"),
      binder: { version: 1, assetId: "char.preview_roger" },
      bounds: { min: [-0.3, 0, -0.2], max: [0.3, 1.8, 0.2] },
      nodes: 20,
      triangles: 484,
      materials: 1,
    });
  }) as unknown as typeof globalThis.fetch;
  return { asks, fetch: fetchImpl };
}

/** A route that always answers `status` with `payload`, however the client spells it. */
const deadRoute = (status: number, payload: unknown): typeof globalThis.fetch =>
  (async () => reply(status, payload)) as unknown as typeof globalThis.fetch;

describe("previewBuildFetcher", () => {
  it("posts the prefab the save path would write and decodes the model back", async () => {
    const { asks, fetch } = okRoute();
    const built = await previewBuildFetcher(fetch)("char.preview_roger", { version: 1, slots: [] });

    expect(asks).toHaveLength(1);
    expect(asks[0]?.url).toBe("/__rbr2__/character-preview/build");
    expect(asks[0]?.init.method).toBe("POST");
    expect(JSON.parse(String(asks[0]?.init.body))).toEqual({
      assetId: "char.preview_roger",
      characterId: "char.preview_roger",
      prefab: { version: 1, slots: [] },
    });

    expect(new TextDecoder().decode(built.glb)).toBe("glTF-bytes");
    expect(built.binder).toEqual({ version: 1, assetId: "char.preview_roger" });
    expect(built.bounds?.max[1]).toBe(1.8);
  });

  it("carries the route's own refusal through, wording and problems both", async () => {
    const buildPrefab = previewBuildFetcher(
      deadRoute(422, { error: "charpipe refused this prefab", problems: ["slot 0: color must be #RRGGBB"] }),
    );
    const failure = await buildPrefab("char.preview_x", {}).catch((cause: unknown) => cause);

    expect(failure).toBeInstanceOf(PreviewBuildRefusedError);
    // The panel has room for one line, so the route's sentence and its problem list both have to
    // survive into the message — the designer reads this, not the network log.
    expect((failure as PreviewBuildRefusedError).message).toContain("charpipe refused this prefab");
    expect((failure as PreviewBuildRefusedError).message).toContain("color must be #RRGGBB");
    expect((failure as PreviewBuildRefusedError).status).toBe(422);
    expect((failure as PreviewBuildRefusedError).problems).toEqual(["slot 0: color must be #RRGGBB"]);
  });

  it("speaks for a route that answers in something that is not JSON", async () => {
    // A production build has no such route, and Vite answers with the SPA shell: the panel must say
    // the status rather than read `error` off `undefined`.
    const failure = await previewBuildFetcher(deadRoute(404, "<!doctype html><p>404</p>"))("char.preview_x", {}).catch(
      (cause: unknown) => cause,
    );
    expect((failure as PreviewBuildRefusedError).message).toContain("answered 404");
    expect((failure as PreviewBuildRefusedError).problems).toEqual([]);
  });

  it("refuses a 200 that carries no model", async () => {
    await expect(previewBuildFetcher(deadRoute(200, { assetId: "char.preview_x" }))("char.preview_x", {})).rejects.toThrow(
      /no model or sidecar/,
    );
  });
});

// ---------------------------------------------------------------------------
// The controller
// ---------------------------------------------------------------------------

describe("createPreviewController", () => {
  it("loads, then shows, and reports one resident asset", async () => {
    const { controller, renderer, built } = harness();
    controller.edit(edit("roger"));
    await controller.flush();

    expect(built).toHaveLength(1);
    expect(built[0]?.assetId).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
    // The swap order is load-bearing: creating the entity before its load resolves would paint the
    // placeholder and then start a second load for the same id from `maybeLoadCharacter`.
    expect(renderer.calls).toEqual([`load:${PREVIEW_ASSET_PREFIX}roger`, "entity"]);

    const status = controller.status();
    expect(status.displayedAssetId).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
    expect(status.builds).toBe(1);
    expect(status.residentAssets).toBe(1);
    expect(status.instances).toBe(1);
    expect(status.error).toBeNull();
    expect(status.busy).toBe(false);
    expect(controller.current()?.assetId).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
  });

  it("frames the camera on the built body rather than a default human", async () => {
    const { controller } = harness();
    controller.edit(edit("roger"));
    // Mid-edit the panel has nothing to frame, so it sits at the standing-human default…
    expect(controller.status().camera.target.y).toBe(1);
    await controller.flush();
    // …and once charpipe reports an AABB, the camera centres on that and backs off its height.
    expect(controller.status().camera.target.y).toBeCloseTo(0.9, 5);
    expect(controller.status().camera.distance).toBeGreaterThan(3);
  });

  it("rebuilds in place without ever holding two assets", async () => {
    const { controller, renderer } = harness();
    for (const id of ["roger", "todd", "amy"]) {
      controller.edit(edit(id));
      await controller.flush();
      expect(renderer.resident).toHaveLength(1);
    }

    // Every swap releases the asset the previous render used, and does it before its own load, so the
    // ceiling in RNDR-002 is never charged for a body that is already off screen.
    expect(renderer.released).toEqual([`${PREVIEW_ASSET_PREFIX}roger`, `${PREVIEW_ASSET_PREFIX}todd`]);
    expect(renderer.loaded).toEqual([
      `${PREVIEW_ASSET_PREFIX}roger`,
      `${PREVIEW_ASSET_PREFIX}todd`,
      `${PREVIEW_ASSET_PREFIX}amy`,
    ]);
    expect(renderer.sceneEntities).toBe(1);
    expect(controller.status().residentAssets).toBe(1);
    expect(controller.status().builds).toBe(3);
  });

  it("keeps only the last edit of a burst, not one build per keystroke", async () => {
    const renderer = new FakeRenderer();
    const built: string[] = [];
    const controller = createPreviewController({
      renderer,
      // A debounce longer than any test runs for: `flush()` is what fires the pending edit.
      debounceMs: 10_000,
      warn: () => {},
      build: async (assetId) => {
        built.push(assetId);
        return build(`glb-for-${assetId}`);
      },
    });
    for (const id of ["r", "ro", "rog", "roge", "roger"]) controller.edit(edit(id));
    expect(controller.status().busy).toBe(true);
    expect(built).toEqual([]);

    await controller.flush();
    expect(built).toEqual([`${PREVIEW_ASSET_PREFIX}roger`]);
    expect(controller.status().displayedAssetId).toBe(`${PREVIEW_ASSET_PREFIX}roger`);
    expect(controller.status().busy).toBe(false);
  });

  it("shows a message instead of a stale body when the prefab is off-schema", async () => {
    const { controller, renderer, built } = harness();
    controller.edit(edit("roger"));
    await controller.flush();
    built.length = 0;

    controller.edit(edit("roger", { valid: false, problems: ["heightMetres: expected number"] }));
    await controller.flush();

    // It never pays for a build charpipe would refuse, and it takes the old model off screen: a body
    // that does not match the form on the left is a lie about the edit.
    expect(built).toHaveLength(0);
    expect(controller.status().displayedAssetId).toBeNull();
    expect(renderer.sceneEntities).toBe(0);
    expect(renderer.released).toEqual([`${PREVIEW_ASSET_PREFIX}roger`]);
    expect(controller.status().error).toContain("char.schema.json");
  });

  it("hands charpipe's own words back when it refuses a well-formed prefab", async () => {
    const renderer = new FakeRenderer();
    const controller = createPreviewController({
      renderer,
      debounceMs: 0,
      warn: () => {},
      build: async () => {
        throw new Error("color must be #RRGGBB");
      },
    });
    controller.edit(edit("roger"));
    await controller.flush();

    expect(controller.status().displayedAssetId).toBeNull();
    expect(controller.status().error).toContain("charpipe could not build");
    expect(controller.status().error).toContain("color must be #RRGGBB");
    expect(renderer.calls).toEqual([]);
  });

  it("leaves nothing resident when three cannot load what charpipe built", async () => {
    const renderer = new FakeRenderer();
    renderer.failLoad = true;
    const { controller } = harness(renderer);
    controller.edit(edit("roger"));
    await controller.flush();

    expect(controller.status().error).toContain("three could not load the model");
    expect(controller.status().displayedAssetId).toBeNull();
    expect(renderer.sceneEntities).toBe(0);
    // Nothing to give back: the load never completed, so no asset was ever resident.
    expect(renderer.released).toEqual([]);
    expect(renderer.resident).toEqual([]);
  });

  it("clears the panel and frees the asset, and is idempotent", async () => {
    const { controller, renderer } = harness();
    controller.edit(edit("roger"));
    await controller.flush();

    controller.clear();
    controller.clear();
    expect(controller.status().displayedAssetId).toBeNull();
    expect(controller.status().error).toBeNull();
    expect(renderer.released).toEqual([`${PREVIEW_ASSET_PREFIX}roger`]);
    expect(renderer.sceneEntities).toBe(0);
  });

  it("drops queued work on abort without touching the scene graph", async () => {
    // Debounced, so there is something left to drop: with no debounce `edit` starts the build on the
    // spot, and there would be nothing queued for `abort` to take away.
    const { controller, renderer, built } = harness(new FakeRenderer(), 10_000);
    controller.edit(edit("roger"));
    controller.abort();
    await controller.flush();

    expect(built).toHaveLength(0);
    expect(renderer.calls).toEqual([]);
    expect(controller.status().busy).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// DSGN-003 - the turntable, the pose hold, and the scene lookup the hold needs
// ---------------------------------------------------------------------------

describe("turntable", () => {
  it("resets to exactly 0 degrees and holds still", () => {
    const turntable = createTurntable(0.6);
    expect(turntable.spinning()).toBe(true);

    turntable.reset();

    // The gate reads this number: 0, not "about 0" - a reset that lands on 2e-16 degrees prints "0°"
    // only because of rounding nobody asked for.
    expect(turntable.degrees()).toBe(0);
    expect(turntable.yaw()).toBe(0);
    expect(turntable.spinning()).toBe(false);
  });

  it("steps in exact 15 degree multiples, both ways, wrapping at 360", () => {
    const turntable = createTurntable(0);

    turntable.step(1);
    expect(turntable.degrees()).toBe(TURNTABLE_STEP_DEG);
    turntable.step(1);
    turntable.step(1);
    turntable.step(1);
    // Four presses is a 60 degree view. The point of stepping in degrees is that the radian round trip
    // (degrees -> radians -> degrees) does not drift: 60 is 60, not 59.99999999999999.
    expect(turntable.degrees()).toBeCloseTo(60, 9);

    // 24 presses of 15 is one full turn, and a full turn is 0, not 360.
    for (let press = 0; press < 20; press += 1) turntable.step(1);
    expect(turntable.degrees()).toBeCloseTo(0, 9);

    turntable.reset();
    turntable.step(-1);
    expect(turntable.degrees()).toBe(360 - TURNTABLE_STEP_DEG);
  });

  it("every explicit move pauses the idle spin, and the Spin control resumes it", () => {
    const turntable = createTurntable(0);
    turntable.tick(1000);
    const afterSpin = turntable.degrees();
    expect(afterSpin).toBeGreaterThan(0);

    turntable.step(1);
    const placed = turntable.degrees();
    turntable.tick(1000);
    // A second of wall clock would move a spinning turntable; a placed one does not move at all.
    expect(turntable.degrees()).toBe(placed);
    expect(turntable.spinning()).toBe(false);

    turntable.spin(true);
    turntable.tick(1000);
    expect(turntable.degrees()).not.toBe(placed);
  });

  it("turns the idle spin at the documented rate and keeps the angle inside [0, 360)", () => {
    const turntable = createTurntable(0);
    turntable.tick(2000);
    expect(turntable.degrees()).toBeCloseTo(((PREVIEW_SPIN_RAD_PER_SEC * 180) / Math.PI) * 2, 6);

    // A long enough tick would wind past a full turn; `tick` folds it, so the readout never shows 361.
    turntable.reset();
    turntable.spin(true);
    for (let second = 0; second < 40; second += 1) turntable.tick(1000);
    expect(turntable.degrees()).toBeGreaterThanOrEqual(0);
    expect(turntable.degrees()).toBeLessThan(360);
  });

  it("moves by the page's drag in degrees and pauses the spin", () => {
    const turntable = createTurntable(0);
    turntable.drag(90);
    expect(turntable.degrees()).toBe(90);
    expect(turntable.spinning()).toBe(false);
    turntable.drag(-100);
    expect(turntable.degrees()).toBeCloseTo(350, 9);
  });

  it("puts a non-finite ask on 0 rather than on NaN", () => {
    const turntable = createTurntable(Number.NaN);
    expect(turntable.degrees()).toBe(0);
    turntable.turnTo(Number.POSITIVE_INFINITY);
    expect(turntable.degrees()).toBe(0);
  });
});

describe("pose hold", () => {
  const BIPED_JOINTS: readonly string[] = [
    "armLowerL",
    "armLowerR",
    "armUpperL",
    "armUpperR",
    "head",
    "hips",
    "legLowerL",
    "legLowerR",
    "legUpperL",
    "legUpperR",
    "torso",
  ];

  it("authors every pose on all eleven joints", () => {
    for (const id of PREVIEW_POSE_IDS) {
      const pose = poseById(id);
      // A pose naming ten joints leaves the eleventh at whatever the last gait write left, which is how
      // a held pose comes back different on the second frame.
      expect(Object.keys(pose).sort()).toEqual([...BIPED_JOINTS]);
      for (const angles of Object.values(pose)) {
        expect(Number.isFinite(angles.pitch)).toBe(true);
        expect(angles.yaw).toBe(0);
        expect(angles.roll).toBe(0);
      }
    }
  });

  it("reads as three different silhouettes - a crouch flexes both knees, a walk splits the legs", () => {
    const walk = poseById("walk");
    const run = poseById("run");
    const crouch = poseById("crouch");

    // The walk and the run are the same pose read at two amplitudes.
    expect(Math.abs(run.legUpperL.pitch)).toBeGreaterThan(Math.abs(walk.legUpperL.pitch));
    // Legs split sign between left and right in both.
    expect(Math.sign(walk.legUpperL.pitch)).toBe(-Math.sign(walk.legUpperR.pitch));
    expect(Math.sign(run.legUpperL.pitch)).toBe(-Math.sign(run.legUpperR.pitch));
    // A crouch is the one pose where the legs agree and both knees are flexed hard; a split-legged
    // "crouch" would be indistinguishable from the walk at the camera angle that matters.
    expect(Math.sign(crouch.legUpperL.pitch)).toBe(Math.sign(crouch.legUpperR.pitch));
    expect(crouch.legLowerL.pitch).toBeLessThan(-1);
    expect(crouch.legLowerR.pitch).toBeLessThan(-1);
  });

  it("hands the same frozen pose to every reader", () => {
    expect(poseById("crouch")).toBe(poseById("crouch"));
    expect(Object.isFrozen(poseById("crouch"))).toBe(true);
  });

  it("holds an id until released, and reports nothing at rest", () => {
    const hold = createPoseHold();
    expect(hold.id()).toBe(null);
    expect(hold.pose()).toBe(null);

    hold.hold("run");
    // The contract the panel and the frame loop both depend on: asking twice is the same answer.
    expect(hold.id()).toBe("run");
    expect(hold.pose()).toBe(poseById("run"));

    hold.release();
    expect(hold.id()).toBe(null);
    expect(hold.pose()).toBe(null);
  });
});

describe("previewRootOf", () => {
  interface FakeObject {
    readonly name: string;
    readonly userData: { readonly entityId?: string };
    readonly children: readonly FakeObject[];
    traverse(callback: (object: FakeObject) => void): void;
  }

  function object(name: string, entityId?: string, children: readonly FakeObject[] = []): FakeObject {
    return {
      name,
      userData: entityId === undefined ? {} : { entityId },
      children,
      traverse(callback) {
        callback(this);
        for (const child of children) child.traverse(callback);
      },
    };
  }

  it("finds the instance stamped with the preview entity id through its children", () => {
    const scene = object("scene", undefined, [
      object("lights"),
      object("character.npc", "entity.npc_roger_a", [object("hips"), object("torso")]),
      object("character.preview", PREVIEW_ENTITY_ID, [object("hips")]),
    ]);

    const found = previewRootOf(scene, PREVIEW_ENTITY_ID);
    expect((found as FakeObject | null)?.name).toBe("character.preview");
  });

  it("answers null before a load has put an instance in the scene", () => {
    expect(previewRootOf(object("scene"), PREVIEW_ENTITY_ID)).toBe(null);
    // A scene with no `traverse` at all is empty, not a reason to throw on a frame.
    expect(previewRootOf({}, PREVIEW_ENTITY_ID)).toBe(null);
  });
});





