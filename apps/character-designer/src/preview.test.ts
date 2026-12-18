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
  PREVIEW_UNNAMED_ASSET_ID,
  PreviewBuildRefusedError,
  createPreviewController,
  previewAssetId,
  previewBuildFetcher,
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



