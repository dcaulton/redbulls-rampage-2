/**
 * RNDR-002: committed character assets — `.glb` + binder sidecar → cached template → instances.
 *
 * Two decisions about how these tests are built, because neither is obvious from the file:
 *
 * **`./gltf-loader` is stubbed.** The unit project runs `environment: "node"` (`vitest.config.ts`)
 * with `types: []` (`tsconfig.base.json`), so a test here can neither read
 * `assets/characters/roger/roger_body_base.glb` off disk nor stand up an asset server.
 * `gltf-loader.ts` is the seam that exists for exactly this ("Tests stub this module instead of
 * standing up an asset server"), so the stub replaces `GLTFLoader` with a class that decodes a
 * JSON *model spec* out of the bytes it is handed. The byte path stays under test rather than
 * being waved through: the assertions check what `parseGltfScene` actually copied into the
 * `ArrayBuffer` it passed to `parse()`, not what a fixture happened to hand the source.
 *
 * **The renderer-level assertions live in this package.** The packet's acceptance test — spawn
 * two `char.*` entities, step frames, dispose — cannot live under `test/`: `eslint.config.js`
 * admits `@rbr2/shared|testing|game-core|cutscene|content|ui` to `test/**` and deliberately not
 * `@rbr2/render-three`, and `eslint.config.js` is RNDR-002 No-touch. Driving `ThreeRenderer`
 * from inside its own package asserts the same thing at the same seam, and
 * `docs/packets/RNDR-002.md` records the substitution rather than the boundary being bent.
 *
 * The fixtures mirror the committed sidecar (`assets/characters/roger/roger_binder.json`):
 * `torso`/`head` carrying morph targets and `attach_cap`/`attach_apron`/`attach_backpack` with
 * the apron off by default — the cap-and-backpack-on-apron-off state the packet's manual smoke
 * check wants to see.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from "three";
import type { RenderEntity, RendererBackend } from "@rbr2/shared";

import { type BackendLoaderMap, type BackendRenderStats, type BackendRenderer } from "./backend-port";
import { DEFAULT_CAMERA_STATE } from "./camera-rig";
import { CHARACTER_VISUAL_ANCHOR_NAME } from "./character-visuals";
import { CharacterAssetLibrary, type CharacterAssetSource } from "./gltf-character";
import {
  CHARACTER_BINDER_SCHEMA_VERSION,
  CharacterAssetLoadError,
  CharacterBinderError,
  CharacterSlotTinter,
  bindCharacter,
  characterAssetPaths,
  characterSlotNames,
  httpCharacterAssetSource,
  parseCharacterBinder,
  parseGltfScene,
  type CharacterAsset,
  type CharacterAssetBundle,
  type CharacterBinder,
} from "./gltf-character";
import { countVisibleRenderables, ResourceLedger } from "./resources";
import { ThreeRenderer, type ThreeRendererOptions } from "./render-three";

vi.mock("./gltf-loader", () => ({ GLTFLoader: loaderStub.FakeGLTFLoader }));

const loaderStub = vi.hoisted(() => {
  interface NodeSpec {
    readonly name: string;
    readonly geometry?: string;
    readonly material?: string;
    readonly morphs?: number;
  }

  const parses: Uint8Array[] = [];
  let constructions = 0;
  let failure: Error | null = null;
  let spec: readonly NodeSpec[] | null = null;

  function build(nodes: readonly NodeSpec[]): { scene: Object3D } {
    const geometries = new Map<string, BoxGeometry>();
    const materials = new Map<string, MeshStandardMaterial>();
    const scene = new Group();
    for (const node of nodes) {
      const geometryKey = node.geometry ?? node.name;
      const materialKey = node.material ?? node.name;
      const geometry = geometries.get(geometryKey) ?? new BoxGeometry(1, 1, 1);
      geometries.set(geometryKey, geometry);
      const material = materials.get(materialKey) ?? new MeshStandardMaterial();
      materials.set(materialKey, material);
      const mesh = new Mesh(geometry, material);
      mesh.name = node.name;
      if (node.morphs) mesh.morphTargetInfluences = new Array<number>(node.morphs).fill(0);
      scene.add(mesh);
    }
    return { scene };
  }

  class FakeGLTFLoader {
    constructor() {
      constructions += 1;
    }

    parse(
      data: ArrayBuffer,
      _path: string,
      onLoad: (gltf: { scene: Object3D }) => void,
      onError?: (error: unknown) => void,
    ): void {
      parses.push(new Uint8Array(data));
      if (failure !== null) {
        onError?.(failure);
        return;
      }
      if (spec === null) throw new Error("no model spec was configured for this character load");
      onLoad(build(spec));
    }
  }

  return {
    FakeGLTFLoader,
    /**
     * The bytes for a model, and the answer the stub will build when those bytes come back.
     * Setting both together is deliberate: the only way to hand `parseGltfScene` bytes is to
     * also say what they mean, so no test can produce a model out of thin air.
     */
    bytes(nodes: readonly NodeSpec[]): Uint8Array {
      spec = nodes;
      return new TextEncoder().encode(JSON.stringify({ nodes }));
    },
    model(nodes: readonly NodeSpec[]): void {
      spec = nodes;
    },
    failWith(error: Error | null): void {
      failure = error;
    },
    get parses(): readonly Uint8Array[] {
      return parses;
    },
    get constructions(): number {
      return constructions;
    },
    reset(): void {
      parses.length = 0;
      constructions = 0;
      failure = null;
      spec = null;
    },
  };
});

/**
 * The body hierarchy `charpipe` writes, narrowed to one mesh per named node. The committed
 * glb has more nodes and 484 triangles; the difference is invisible to everything under test
 * except the node and draw-call counts, which are therefore asserted against this fixture.
 */
const BODY_NODES = [
  { name: "torso", morphs: 2 },
  { name: "head", morphs: 2 },
  { name: "attach_cap" },
  { name: "attach_apron" },
  { name: "attach_backpack" },
] as const;

interface ModelNode {
  readonly name: string;
  readonly morphs?: number;
}

/** The committed sidecar's shape (`assets/characters/roger/roger_binder.json`), minus `bounds`. */
function rogerBinder(assetId = "char.roger"): CharacterBinder {
  return {
    schemaVersion: CHARACTER_BINDER_SCHEMA_VERSION,
    assetId,
    rig: "biped_v1",
    tier: "named",
    generatedBy: "@rbr2/charpipe",
    sha256: "59a1293930730f5bad2ef7ce685cea921a972fd784e6b23005b931dcced165bc",
    triangles: 484,
    nodes: BODY_NODES.map((node) => ({ name: node.name, part: node.name })),
    slots: [
      { slot: "skin", materialIndex: 0 },
      { slot: "jersey", materialIndex: 1 },
      { slot: "cap", materialIndex: 3 },
      { slot: "backpack", materialIndex: 5 },
      { slot: "apron", materialIndex: 6 },
    ],
    morphs: [
      { part: "torso", index: 0, target: "squash", defaultWeight: 0 },
      { part: "torso", index: 1, target: "stretch", defaultWeight: 0.25 },
      { part: "head", index: 0, target: "blink", defaultWeight: 0 },
      { part: "head", index: 1, target: "mouth_open", defaultWeight: 0.5 },
    ],
    attachments: [
      { node: "attach_cap", piece: "cap", defaultVisible: true },
      { node: "attach_apron", piece: "apron", defaultVisible: false },
      { node: "attach_backpack", piece: "backpack", defaultVisible: true },
    ],
    sourceRecords: [assetId],
  };
}

function binderWith(overrides: Partial<CharacterBinder>, assetId = "char.roger"): CharacterBinder {
  return { ...rogerBinder(assetId), ...overrides };
}

/** A body with one mesh per named node, for tests that only need a scene to check a binder against. */
function bodyOf(...names: string[]): Group {
  const body = new Group();
  for (const name of names) {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    mesh.name = name;
    if (name === "torso" || name === "head") mesh.morphTargetInfluences = [0, 0];
    body.add(mesh);
  }
  return body;
}

/**
 * One bundle's bytes and its sidecar. Telling the stub what the bytes mean is part of building
 * them: the only way the library can produce a hierarchy is by handing those exact bytes back
 * to the loader, which is what makes the byte path assertable.
 */
function bundleFor(assetId = "char.roger", nodes: readonly ModelNode[] = BODY_NODES): CharacterAssetBundle {
  return { glb: loaderStub.bytes(nodes), binder: rogerBinder(assetId) };
}

/**
 * A source that answers from a map. A key mapped to `null` is "asked for, not deployed" (the
 * box fallback); a key missing from the map is a test bug and says so, instead of taking the
 * same silent branch as a genuinely absent asset.
 */
function fakeSource(bundles: Record<string, CharacterAssetBundle | null>): {
  source: CharacterAssetSource;
  requested: string[];
} {
  const requested: string[] = [];
  return {
    requested,
    source: {
      async fetchCharacter(assetId: string): Promise<CharacterAssetBundle | null> {
        requested.push(assetId);
        if (!(assetId in bundles)) throw new Error(`this test's source was never told about ${assetId}`);
        return bundles[assetId] ?? null;
      },
    },
  };
}

function libraryFor(source: CharacterAssetSource): {
  library: CharacterAssetLibrary;
  ledger: ResourceLedger;
  warnings: string[];
} {
  const ledger = new ResourceLedger();
  const warnings: string[] = [];
  const library = new CharacterAssetLibrary({ source, ledger, warn: (message) => warnings.push(message) });
  return { library, ledger, warnings };
}

function meshNamed(root: Object3D, name: string): Mesh {
  const found = root.getObjectByName(name);
  if (!(found instanceof Mesh)) throw new Error(`expected a mesh named ${name} under ${root.name}`);
  return found;
}

function influencesOf(root: Object3D, name: string): number[] {
  const influences = meshNamed(root, name).morphTargetInfluences;
  if (!influences) throw new Error(`${name} carries no morph influences`);
  return influences;
}

function instanceOf(library: CharacterAssetLibrary, assetId: string): Object3D {
  const instance = library.createInstance(assetId);
  if (!instance) throw new Error(`${assetId} is resident but produced no instance`);
  return instance;
}

function bytesAt(index: number): number[] {
  const view = loaderStub.parses[index];
  if (!view) throw new Error(`the stub loader was never handed parse number ${index + 1}`);
  return [...view];
}

function bytesOf(bytes: ArrayBuffer | Uint8Array): number[] {
  return [...(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes))];
}

/** What an entity currently draws: the placeholder box, or the instance tagged with its id. */
function visualOf(renderer: ThreeRenderer, entityId: string): Object3D {
  const graph = renderer.sceneGraph();
  const entityRoot = graph.getObjectByName("rbr2.entities");
  const upgraded = entityRoot?.children.find((child) => child.userData.entityId === entityId);
  const found = upgraded ?? graph.getObjectByName(`entity:${entityId}`);
  if (!found) throw new Error(`nothing in the scene graph is drawing ${entityId}`);
  return found;
}

function characterEntity(entityId: string, meshId: string, x = 0): RenderEntity {
  return {
    entityId,
    primitive: { kind: "mesh", meshId },
    transform: { position: { x, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  };
}

/** A backend that lets entity calls run without a canvas, a GPU, or a real renderer. */
function characterRig(source?: CharacterAssetSource, backend: RendererBackend = "webgl2"): {
  renderer: ThreeRenderer;
  warnings: string[];
} {
  const fake: BackendRenderer = {
    backend,
    resize: () => {},
    render: () => {},
    info: (): BackendRenderStats => ({ drawCalls: null, triangles: null }),
    dispose: () => {},
  };
  const warnings: string[] = [];
  const options: ThreeRendererOptions = {
    backends: { [backend]: async () => fake } as BackendLoaderMap,
    characterSource: source,
    warn: (message) => warnings.push(message),
  };
  return { renderer: new ThreeRenderer(backend, "high", options), warnings };
}

/**
 * Waits for an asynchronous character load to land. The adapter starts the load inside
 * `createOrUpdateEntity` and upgrades the entity in a continuation that crosses a dynamic
 * `import()` of the stubbed loader, so a test needs the outcome, not a tick count.
 */
async function until(condition: () => boolean, waitingFor: string): Promise<void> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`timed out waiting for ${waitingFor}`);
}

function recordingFetch(payloads: Record<string, { ok: boolean; status?: number; body?: unknown }>): {
  fetchImpl: typeof globalThis.fetch;
  urls: string[];
} {
  const urls: string[] = [];
  const fetchImpl = async (input: RequestInfo | URL): Promise<Response> => {
    const url = String(input);
    urls.push(url);
    const payload = payloads[url];
    if (payload === undefined) throw new Error(`this test's fetch was never told about ${url}`);
    return {
      ok: payload.ok,
      status: payload.status ?? (payload.ok ? 200 : 404),
      statusText: payload.ok ? "OK" : "Not Found",
      json: async () => payload.body,
      arrayBuffer: async () => {
        const bytes = payload.body;
        if (!(bytes instanceof Uint8Array)) throw new Error(`${url} carries no binary body`);
        const buffer = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(buffer).set(bytes);
        return buffer;
      },
    } as unknown as Response;
  };
  return { fetchImpl, urls };
}

beforeEach(() => {
  loaderStub.reset();
});

describe("characterAssetPaths", () => {
  it("maps an asset id onto the tree CHRP-003 committed", () => {
    expect(characterAssetPaths("char.roger")).toEqual({
      glb: "roger/roger_body_base.glb",
      binder: "roger/roger_binder.json",
    });
  });

  it("refuses an id that could walk out of the character root", () => {
    expect(() => characterAssetPaths("npc.roger")).toThrow(/must start with "char\./);
    expect(() => characterAssetPaths("char.")).toThrow(/lower-case/);
    expect(() => characterAssetPaths("char.Roger")).toThrow(/lower-case/);
    expect(() => characterAssetPaths("char.roger/../core")).toThrow(/lower-case/);
  });
});

describe("parseCharacterBinder", () => {
  it("accepts the sidecar charpipe writes for the asset being loaded", () => {
    const binder = parseCharacterBinder("char.roger", rogerBinder());
    expect(binder.attachments.map((attachment) => [attachment.node, attachment.defaultVisible])).toEqual([
      ["attach_cap", true],
      ["attach_apron", false],
      ["attach_backpack", true],
    ]);
    expect(binder.morphs.map((morph) => `${morph.part}.${morph.index}=${morph.target}`)).toEqual([
      "torso.0=squash",
      "torso.1=stretch",
      "head.0=blink",
      "head.1=mouth_open",
    ]);
  });

  it("accepts a character with nothing to attach", () => {
    expect(parseCharacterBinder("char.roger", binderWith({ attachments: [] })).attachments).toEqual([]);
  });

  it("refuses another character's sidecar rather than dress one character in another's attachments", () => {
    expect(() => parseCharacterBinder("char.roger", rogerBinder("char.takemichi"))).toThrow(
      /does not match the asset being loaded/,
    );
  });

  it("refuses a schema this reader has never seen", () => {
    expect(() => parseCharacterBinder("char.roger", binderWith({ schemaVersion: 2 }))).toThrow(
      /schemaVersion 2 is not 1/,
    );
  });

  it("refuses a sidecar that describes no nodes", () => {
    expect(() => parseCharacterBinder("char.roger", binderWith({ nodes: [] }))).toThrow(/nodes is empty/);
  });

  it("lists every problem in one error, so one log line is enough to fix the sidecar", () => {
    let caught: unknown;
    try {
      // Deliberately the wrong shapes: the reader reports what it found, it does not repair it.
      const broken = { ...rogerBinder("char.roger"), schemaVersion: 0, attachments: "cap" };
      parseCharacterBinder("char.roger", broken as unknown as CharacterBinder);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CharacterBinderError);
    expect((caught as CharacterBinderError).problems).toEqual([
      "schemaVersion 0 is not 1",
      "attachments is not an array",
    ]);
  });
});

describe("bindCharacter", () => {
  const FULL_BODY = ["torso", "head", "attach_cap", "attach_apron", "attach_backpack"];

  it("resolves the sidecar against the model into the settings every instance copies", () => {
    const binding = bindCharacter("char.roger", bodyOf(...FULL_BODY), rogerBinder());
    expect(binding.attachments).toEqual([
      { node: "attach_cap", visible: true },
      { node: "attach_apron", visible: false },
      { node: "attach_backpack", visible: true },
    ]);
    expect(binding.morphs).toEqual([
      { part: "torso", index: 0, weight: 0 },
      { part: "torso", index: 1, weight: 0.25 },
      { part: "head", index: 0, weight: 0 },
      { part: "head", index: 1, weight: 0.5 },
    ]);
  });

  it("refuses a sidecar whose attachment node the model does not have", () => {
    const body = bodyOf("torso", "head", "attach_cap", "attach_apron");
    expect(() => bindCharacter("char.roger", body, rogerBinder())).toThrow(
      /attachment node "attach_backpack" is not in the model/,
    );
  });

  it("refuses a morph whose part is not in the model", () => {
    const binder = binderWith({ morphs: [{ part: "left_ear", index: 0, target: "twitch", defaultWeight: 0 }] });
    expect(() => bindCharacter("char.roger", bodyOf(...FULL_BODY), binder)).toThrow(
      /names part "left_ear" which is not in the model/,
    );
  });

  it("refuses a morph on a part that carries no morph targets", () => {
    const binder = binderWith({ morphs: [{ part: "attach_cap", index: 0, target: "brim_flop", defaultWeight: 0 }] });
    expect(() => bindCharacter("char.roger", bodyOf(...FULL_BODY), binder)).toThrow(
      /part "attach_cap" has no morph targets/,
    );
  });

  it("refuses a morph index past the end of the part's targets", () => {
    const binder = binderWith({ morphs: [{ part: "torso", index: 5, target: "laugh", defaultWeight: 0 }] });
    expect(() => bindCharacter("char.roger", bodyOf(...FULL_BODY), binder)).toThrow(
      /morph index 5 for "laugh" is out of range \(2 target\(s\) on "torso"\)/,
    );
  });

  it("collects every mismatch in one error instead of reporting one per reload", () => {
    let caught: unknown;
    try {
      bindCharacter(
        "char.roger",
        bodyOf("torso", "head"),
        binderWith({
          attachments: [{ node: "attach_wig", piece: "wig", defaultVisible: true }],
          morphs: [{ part: "left_ear", index: 0, target: "twitch", defaultWeight: 0 }],
        }),
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(CharacterAssetLoadError);
    expect((caught as CharacterAssetLoadError).reason).toBe(
      'sidecar does not match the model: attachment node "attach_wig" is not in the model; ' +
        'morph target "twitch" names part "left_ear" which is not in the model',
    );
  });

  it("warns about model nodes the sidecar never mentions, and still binds", () => {
    const body = bodyOf(...FULL_BODY);
    const undeclared = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    undeclared.name = "attach_mystery_box";
    body.add(undeclared);
    const warnings: string[] = [];
    const binding = bindCharacter("char.roger", body, rogerBinder(), (message) => warnings.push(message));
    expect(warnings).toEqual(['char.roger: model node "attach_mystery_box" is not in the sidecar']);
    expect(binding.attachments).toHaveLength(3);
  });
});

describe("httpCharacterAssetSource", () => {
  const GLB_URL = "/assets/characters/roger/roger_body_base.glb";
  const SIDECAR_URL = "/assets/characters/roger/roger_binder.json";

  function payloadsFor(bundle: CharacterAssetBundle): Record<string, { ok: boolean; body?: unknown }> {
    return {
      [GLB_URL]: { ok: true, body: bundle.glb },
      [SIDECAR_URL]: { ok: true, body: bundle.binder },
    };
  }

  it("asks for both halves of one asset, and nothing else", async () => {
    const bundle = bundleFor();
    const { fetchImpl, urls } = recordingFetch(payloadsFor(bundle));
    const source = httpCharacterAssetSource({ baseUrl: "/assets/characters", fetchImpl });
    const loaded = await source.fetchCharacter("char.roger");
    if (!loaded) throw new Error("expected the source to return the bundle it was handed");
    expect(urls).toEqual([GLB_URL, SIDECAR_URL]);
    expect(loaded.binder).toEqual(bundle.binder);
    expect(bytesOf(loaded.glb)).toEqual(bytesOf(bundle.glb));
  });

  it("accepts the base url with or without a trailing slash", async () => {
    const bundle = bundleFor();
    const first = recordingFetch(payloadsFor(bundle));
    await httpCharacterAssetSource({ baseUrl: "/assets/characters", fetchImpl: first.fetchImpl }).fetchCharacter("char.roger");
    const second = recordingFetch(payloadsFor(bundle));
    await httpCharacterAssetSource({ baseUrl: "/assets/characters/", fetchImpl: second.fetchImpl }).fetchCharacter("char.roger");
    expect(second.urls).toEqual(first.urls);
  });

  it("answers 404 with null rather than throwing, because an undeployed asset is the box fallback", async () => {
    const bundle = bundleFor();
    const missingModel = { ...payloadsFor(bundle), [GLB_URL]: { ok: false } };
    const missingSidecar = { ...payloadsFor(bundle), [SIDECAR_URL]: { ok: false } };
    const noModel = httpCharacterAssetSource({
      baseUrl: "/assets/characters",
      fetchImpl: recordingFetch(missingModel).fetchImpl,
    });
    const noSidecar = httpCharacterAssetSource({
      baseUrl: "/assets/characters",
      fetchImpl: recordingFetch(missingSidecar).fetchImpl,
    });
    await expect(noModel.fetchCharacter("char.roger")).resolves.toBeNull();
    await expect(noSidecar.fetchCharacter("char.roger")).resolves.toBeNull();
  });

  it("rejects on a 500, because a broken deployment is not a missing asset", async () => {
    const bundle = bundleFor();
    const brokenModel = { ...payloadsFor(bundle), [GLB_URL]: { ok: false, status: 500 } };
    const brokenSidecar = { ...payloadsFor(bundle), [SIDECAR_URL]: { ok: false, status: 500 } };
    const modelDown = httpCharacterAssetSource({
      baseUrl: "/assets/characters",
      fetchImpl: recordingFetch(brokenModel).fetchImpl,
    });
    const sidecarDown = httpCharacterAssetSource({
      baseUrl: "/assets/characters",
      fetchImpl: recordingFetch(brokenSidecar).fetchImpl,
    });
    await expect(modelDown.fetchCharacter("char.roger")).rejects.toThrow(/model GET 500 for roger\/roger_body_base\.glb/);
    await expect(sidecarDown.fetchCharacter("char.roger")).rejects.toThrow(/binder GET 500 for roger\/roger_binder\.json/);
  });

  it("takes a path layout from the caller, because no packet owns the asset root", async () => {
    const bundle = bundleFor();
    const { fetchImpl, urls } = recordingFetch({
      "/cdn/v1/roger.json": { ok: true, body: bundle.binder },
      "/cdn/v1/roger.bin": { ok: true, body: bundle.glb },
    });
    const source = httpCharacterAssetSource({
      baseUrl: "/cdn/v1",
      fetchImpl,
      paths: (assetId) => ({ glb: `${assetId.slice(5)}.bin`, binder: `${assetId.slice(5)}.json` }),
    });
    await source.fetchCharacter("char.roger");
    expect(urls).toEqual(["/cdn/v1/roger.bin", "/cdn/v1/roger.json"]);
  });
});

describe("parseGltfScene", () => {
  it("names the template after the asset, so an inspector can tell it from an instance", async () => {
    const template = await parseGltfScene("char.roger", loaderStub.bytes(BODY_NODES));
    expect(template.name).toBe("char.roger:template");
    expect(meshNamed(template, "attach_apron")).toBeInstanceOf(Mesh);
  });

  it("hands the loader exactly the bytes it was given, copied tight", async () => {
    const bytes = loaderStub.bytes(BODY_NODES);
    // A `Uint8Array` sliced out of a wider pool buffer — what a Node `Buffer` hands over.
    const pool = new Uint8Array(bytes.byteLength + 64);
    pool.set(bytes, 32);
    await parseGltfScene("char.roger", pool.subarray(32, 32 + bytes.byteLength));
    expect(bytesAt(0)).toEqual([...bytes]);
  });

  it("refuses a model with nothing to draw rather than render air", async () => {
    await expect(parseGltfScene("char.roger", loaderStub.bytes([]))).rejects.toThrow(
      /the model contains no renderable nodes/,
    );
  });
});

describe("CharacterAssetLibrary cache", () => {
  it("fetches an asset once and serves every later request from the cache", async () => {
    const bundle = bundleFor();
    const { source, requested } = fakeSource({ "char.roger": bundle });
    const { library, ledger } = libraryFor(source);

    const first = await library.load("char.roger");
    const second = await library.load("char.roger");

    expect(second).toBe(first);
    expect(requested).toEqual(["char.roger"]);
    expect(loaderStub.constructions).toBe(1);
    expect(bytesAt(0)).toEqual(bytesOf(bundle.glb));
    expect(library.stats).toMatchObject({ assets: 1, loads: 1, cacheHits: 1, failures: 0 });
    expect(library.loadedIds()).toEqual(["char.roger"]);
    expect(first.template.name).toBe("char.roger:template");
    // The fixture's five nodes are five draw calls on the template: the apron is only hidden
    // per instance, so `drawCalls` is what one fresh instance costs once it is.
    expect(first.nodeCount).toBe(5);
    expect(first.drawCalls).toBe(5);
    expect(first.geometries).toHaveLength(5);
    expect(first.materials).toHaveLength(5);
    for (const geometry of first.geometries) expect(ledger.owns(geometry)).toBe(true);
    for (const material of first.materials) expect(ledger.owns(material)).toBe(true);
  });

  it("joins a load already in flight, so two generics in one frame cost one round-trip", async () => {
    bundleFor();
    let settle: ((bundle: CharacterAssetBundle | null) => void) | undefined;
    const { library } = libraryFor({
      fetchCharacter: () => new Promise<CharacterAssetBundle | null>((resolve) => (settle = resolve)),
    });

    const first = library.load("char.roger");
    const second = library.load("char.roger");
    expect(library.stats).toMatchObject({ loads: 1, cacheHits: 1 });

    settle?.(bundleFor());
    expect(await second).toBe(await first);
    expect(loaderStub.constructions).toBe(1);
  });

  it("keeps one entry per asset id, so a shared body is loaded per asset, not per record", async () => {
    loaderStub.model(BODY_NODES);
    const { source, requested } = fakeSource({
      "char.roger": { glb: loaderStub.bytes(BODY_NODES), binder: rogerBinder("char.roger") },
      "char.monitor": { glb: loaderStub.bytes(BODY_NODES), binder: rogerBinder("char.monitor") },
    });
    const { library } = libraryFor(source);

    await library.load("char.roger");
    await library.load("char.roger");
    await library.load("char.monitor");

    expect(requested).toEqual(["char.roger", "char.monitor"]);
    expect(library.loadedIds()).toEqual(["char.roger", "char.monitor"]);
    expect(library.stats).toMatchObject({ assets: 2, loads: 2, cacheHits: 1, failures: 0 });
  });

  it("treats an asset the source does not have as a failure, and never as a cached answer", async () => {
    const { source } = fakeSource({ "char.roger": null });
    const { library } = libraryFor(source);

    await expect(library.load("char.roger")).rejects.toThrow(/no committed model\/sidecar for this asset id/);
    expect(library.isLoaded("char.roger")).toBe(false);
    expect(library.stats).toMatchObject({ assets: 0, loads: 1, failures: 1 });

    await expect(library.load("char.roger")).rejects.toThrow(CharacterAssetLoadError);
    expect(library.stats).toMatchObject({ loads: 2, failures: 2 });
  });

  it("surfaces a bad sidecar as the binder's own error, before the model is even parsed", async () => {
    const { source } = fakeSource({ "char.roger": { glb: loaderStub.bytes(BODY_NODES), binder: { assetId: "char.other" } } });
    const { library } = libraryFor(source);

    await expect(library.load("char.roger")).rejects.toThrow(CharacterBinderError);
    expect(loaderStub.constructions).toBe(0);
    expect(library.stats.failures).toBe(1);
  });

  it("names the reason when the source or the loader fails, instead of silently keeping the box", async () => {
    const { library } = libraryFor({
      async fetchCharacter() {
        throw new Error("503 from the asset server");
      },
    });
    await expect(library.load("char.roger")).rejects.toThrow(/could not be loaded: 503 from the asset server/);

    bundleFor();
    loaderStub.failWith(new Error("not a glb"));
    const unreadable = libraryFor(fakeSource({ "char.roger": bundleFor() }).source).library;
    await expect(unreadable.load("char.roger")).rejects.toThrow(/could not be loaded: not a glb/);
  });
});

describe("CharacterAssetLibrary instances", () => {
  async function resident(): Promise<{
    library: CharacterAssetLibrary;
    ledger: ResourceLedger;
    warnings: string[];
  }> {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    return libraryFor(source);
  }

  it("gives each entity its own clone over one shared set of resources", async () => {
    const { library, ledger } = await resident();
    const asset = await library.load("char.roger");
    const first = instanceOf(library, "char.roger");
    const second = instanceOf(library, "char.roger");

    expect(first).not.toBe(asset.template);
    expect(second).not.toBe(first);
    expect(first.name).toBe("char.roger:instance");
    expect(meshNamed(first, "torso").geometry).toBe(meshNamed(second, "torso").geometry);
    expect(meshNamed(first, "torso").geometry).toBe(asset.geometries[0]);
    expect(countVisibleRenderables(first)).toBe(4);
    // Five geometries and five materials for the whole crowd: the second instance adopted
    // nothing, which is the difference between two NPCs and two hundred.
    expect(asset.geometries).toHaveLength(5);
    expect(asset.materials).toHaveLength(5);
    expect(ledger.owns(meshNamed(second, "head").geometry)).toBe(true);
    expect(library.stats.instances).toEqual({ "char.roger": 2 });
    expect(library.instanceCount("char.roger")).toBe(2);
  });

  it("applies the binder per instance, so one Roger's apron is not the crowd's wardrobe", async () => {
    const { library } = await resident();
    await library.load("char.roger");
    const first = instanceOf(library, "char.roger");
    const second = instanceOf(library, "char.roger");
    meshNamed(first, "attach_apron").visible = true;
    influencesOf(first, "torso")[1] = 1;

    expect(meshNamed(second, "attach_apron").visible).toBe(false);
    expect(meshNamed(second, "attach_cap").visible).toBe(true);
    expect(meshNamed(second, "attach_backpack").visible).toBe(true);
    expect(influencesOf(second, "torso")).toEqual([0, 0.25]);
    expect(influencesOf(second, "head")).toEqual([0, 0.5]);
  });

  it("hands an asset an instance cannot produce after the asset is gone", () => {
    const { source } = fakeSource({ "char.roger": null });
    const { library } = libraryFor(source);
    expect(library.createInstance("char.roger")).toBeNull();
  });

  it("reports instances gone without unloading the asset the next one will need", async () => {
    const { library, ledger } = await resident();
    const asset = await library.load("char.roger");
    instanceOf(library, "char.roger");
    instanceOf(library, "char.roger");

    expect(library.releaseInstance("char.roger")).toBe(1);
    expect(library.releaseInstance("char.roger")).toBe(0);
    expect(library.releaseInstance("char.roger")).toBe(0);
    expect(library.stats.instances).toEqual({});
    expect(library.isLoaded("char.roger")).toBe(true);
    expect(ledger.owns(meshNamed(asset.template, "torso").geometry)).toBe(true);
  });

  it("refuses to free an asset while an instance is still in the scene graph", async () => {
    const { library, ledger, warnings } = await resident();
    await library.load("char.roger");
    const instance = instanceOf(library, "char.roger");

    expect(library.release("char.roger")).toBe(false);
    expect(warnings).toEqual(["not unloading char.roger: 1 instance(s) still in the scene graph"]);
    expect(library.isLoaded("char.roger")).toBe(true);
    expect(ledger.owns(meshNamed(instance, "torso").geometry)).toBe(true);
  });

  it("gives the bytes back once every instance is gone, and then has nothing to free", async () => {
    const { library, ledger } = await resident();
    const asset = await library.load("char.roger");
    const shared = meshNamed(asset.template, "torso").geometry;
    instanceOf(library, "char.roger");
    library.releaseInstance("char.roger");

    expect(library.release("char.roger")).toBe(true);
    expect(library.release("char.roger")).toBe(false);
    expect(library.isLoaded("char.roger")).toBe(false);
    expect(library.createInstance("char.roger")).toBeNull();
    expect(ledger.owns(shared)).toBe(false);
    expect(library.stats).toMatchObject({ assets: 0, loads: 1, cacheHits: 0 });
  });

  it("unloads only the idle assets when asked to trim", async () => {
    loaderStub.model(BODY_NODES);
    const { source } = fakeSource({
      "char.roger": { glb: loaderStub.bytes(BODY_NODES), binder: rogerBinder("char.roger") },
      "char.monitor": { glb: loaderStub.bytes(BODY_NODES), binder: rogerBinder("char.monitor") },
    });
    const { library, warnings } = libraryFor(source);
    await library.load("char.roger");
    await library.load("char.monitor");
    instanceOf(library, "char.monitor");

    expect(library.releaseIdle()).toBe(1);
    expect(library.loadedIds()).toEqual(["char.monitor"]);
    expect(library.instanceCount("char.monitor")).toBe(1);
    expect(warnings).toEqual(["not unloading char.monitor: 1 instance(s) still in the scene graph"]);
  });

  it("frees everything at teardown even with instances still outstanding", async () => {
    const { library, ledger } = await resident();
    const asset = await library.load("char.roger");
    const instance = instanceOf(library, "char.roger");
    const shared = meshNamed(instance, "torso").geometry;
    expect(shared).toBe(asset.geometries[0]);

    library.dispose();

    expect(library.loadedIds()).toEqual([]);
    expect(library.instanceCount("char.roger")).toBe(0);
    expect(ledger.owns(shared)).toBe(false);
  });
});

describe("ThreeRenderer character entities", () => {
  it("draws a placeholder capsule for a char.* entity, then the glb as soon as the asset lands", async () => {
    const { source, requested } = fakeSource({ "char.roger": bundleFor() });
    const { renderer, warnings } = characterRig(source);

    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 0));
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_b", "char.roger", 2));

    const placeholder = visualOf(renderer, "entity.npc_roger_a") as Mesh;
    expect(placeholder.name).toBe("entity:entity.npc_roger_a");
    // PLY-005 P5-4: before the asset lands the entity draws the default player stance standing on its own
    // transform, not a unit box straddling it — and the node carries the entity's transform with no lift, so
    // the instance `attachInstance` places at that same pose does not jump when it swaps in.
    expect(placeholder.geometry.type).toBe("CapsuleGeometry");
    expect(placeholder.userData.entityId).toBeUndefined();
    expect(renderer.stats.characterInstances).toBe(0);

    renderer.update({ tick: 1, alpha: 0, camera: DEFAULT_CAMERA_STATE });
    await until(() => renderer.stats.characterInstances === 2, "both entities to upgrade");

    expect(requested).toEqual(["char.roger"]);
    expect(renderer.stats.characterAssets).toBe(1);
    // Two entities, one asset, eight draws: five nodes each minus the apron the binder hides.
    expect(renderer.stats.characterDrawCalls).toBe(8);

    const first = visualOf(renderer, "entity.npc_roger_a");
    const second = visualOf(renderer, "entity.npc_roger_b");
    expect(first.name).toBe("char.roger:instance");
    expect(first.userData.entityId).toBe("entity.npc_roger_a");
    expect(meshNamed(first, "torso").geometry).toBe(meshNamed(second, "torso").geometry);
    expect(meshNamed(first, "attach_apron").visible).toBe(false);
    expect(countVisibleRenderables(first)).toBe(4);
    expect(first.position.x).toBe(0);
    expect(second.position.x).toBe(2);
    expect(warnings).toEqual([]);
    renderer.dispose();
  });

  it("never constructs a glb loader for a scene with no character in it", () => {
    const { source } = fakeSource({});
    const { renderer } = characterRig(source);
    renderer.createOrUpdateEntity({
      entityId: "entity.crate",
      primitive: { kind: "box", size: { x: 1, y: 1, z: 1 } },
      transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
    });

    expect(loaderStub.constructions).toBe(0);
    expect(renderer.stats.characterAssets).toBe(0);
    expect(renderer.stats.characterInstances).toBe(0);
    expect(visualOf(renderer, "entity.crate")).toBeInstanceOf(Mesh);
  });

  it("keeps the boxes and warns once per asset when the character is not deployed", async () => {
    const { source } = fakeSource({ "char.roger": null });
    const { renderer, warnings } = characterRig(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_b", "char.roger"));

    await until(() => warnings.length > 0, "the fallback warning");
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/^character asset char\.roger is not available .*no committed model\/sidecar.*; drawing placeholder boxes$/);
    expect(visualOf(renderer, "entity.npc_roger_a")).toBeInstanceOf(Mesh);
    expect(visualOf(renderer, "entity.npc_roger_b")).toBeInstanceOf(Mesh);
    expect(renderer.stats.characterInstances).toBe(0);
    expect(renderer.stats.sceneRenderables).toBeGreaterThan(0);
  });

  it("falls back with one warning when no character source is configured at all", async () => {
    const { renderer, warnings } = characterRig();
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_b", "char.roger"));

    await until(() => warnings.length > 0, "the missing-source warning");
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(warnings).toEqual([
      "character asset char.roger is not available (no character asset source is configured); drawing placeholder boxes",
    ]);
    expect(loaderStub.constructions).toBe(0);
    expect(renderer.stats.characterAssets).toBe(0);
  });

  it("reports a crowd over the WebGL2 cap without culling anyone", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer, warnings } = characterRig(source, "webgl2");
    for (let index = 0; index < 17; index += 1) {
      renderer.createOrUpdateEntity(characterEntity(`entity.npc_${index}`, "char.roger"));
    }

    await until(() => renderer.stats.characterInstances === 17, "all seventeen instances");
    expect(warnings.filter((line) => line.includes("character instances exceed"))).toEqual([
      "17 character instances exceed the webgl2 cap of 16 (06:394); nothing culled",
    ]);
    expect(renderer.stats.characterDrawCalls).toBe(68);
    renderer.dispose();
  });

  it("keeps the asset resident when one entity despawns, and frees it only when it is idle", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer, warnings } = characterRig(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_b", "char.roger"));
    await until(() => renderer.stats.characterInstances === 2, "both instances");

    renderer.removeEntity("entity.npc_roger_a");
    expect(renderer.stats.entities).toBe(1);
    expect(renderer.stats.characterInstances).toBe(1);
    expect(renderer.stats.characterAssets).toBe(1);
    expect(visualOf(renderer, "entity.npc_roger_b").name).toBe("char.roger:instance");

    expect(renderer.disposeCharacterAsset("char.roger")).toBe(false);
    expect(warnings).toEqual(["not unloading char.roger: 1 instance(s) still in the scene graph"]);

    renderer.removeEntity("entity.npc_roger_b");
    expect(renderer.stats.characterInstances).toBe(0);
    expect(renderer.stats.characterAssets).toBe(1);
    expect(renderer.disposeCharacterAsset("char.roger")).toBe(true);
    expect(renderer.stats.characterAssets).toBe(0);
    renderer.dispose();
  });

  it("reclaims character resources at teardown even with instances still in the graph", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = characterRig(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    await until(() => renderer.stats.characterInstances === 1, "the instance");

    let disposals = 0;
    const shared = meshNamed(visualOf(renderer, "entity.npc_roger_a"), "torso").geometry;
    shared.dispose = () => {
      disposals += 1;
    };

    renderer.dispose();
    expect(disposals).toBe(1);
  });
});
/**
 * RNDR-005 R5-6: the same adapter with `characterVisualPlacement: "camera-rig"` — the option `apps/web`
 * passes, and the one that moves a resolved `char.*` visual from `rbr2.entities` to `rbr2.camera-rig`.
 *
 * This is a second helper rather than a parameter on {@link characterRig} because the packet's acceptance
 * test (g) is that the *default* placement did not move: every test above has to keep running against
 * `characterVisualPlacement` absent, and a defaulted argument would let a future edit flip them all.
 */
function rigRenderer(source?: CharacterAssetSource): {
  renderer: ThreeRenderer;
  warnings: string[];
} {
  const backend: RendererBackend = "webgl2";
  const fake: BackendRenderer = {
    backend,
    resize: () => {},
    render: () => {},
    info: (): BackendRenderStats => ({ drawCalls: null, triangles: null }),
    dispose: () => {},
  };
  const warnings: string[] = [];
  const options: ThreeRendererOptions = {
    backends: { [backend]: async () => fake } as BackendLoaderMap,
    characterSource: source,
    characterVisualPlacement: "camera-rig",
    warn: (message) => warnings.push(message),
  };
  return { renderer: new ThreeRenderer(backend, "high", options), warnings };
}

/** The rig anchor, asserted rather than cast: a missing anchor should read as "no anchor". */
function anchorOf(renderer: ThreeRenderer): Group {
  const found = renderer.sceneGraph().getObjectByName(CHARACTER_VISUAL_ANCHOR_NAME);
  if (!(found instanceof Group)) {
    throw new Error(`${CHARACTER_VISUAL_ANCHOR_NAME} is not mounted in the scene graph`);
  }
  return found;
}

/** The camera, which the anchor is expected to share a translation with. */
function cameraOf(renderer: ThreeRenderer): Object3D {
  const found = renderer.sceneGraph().getObjectByName("rbr2.camera");
  if (!found) throw new Error("rbr2.camera is not in the scene graph");
  return found;
}

/** What the anchor is drawing for an entity — the rig-placed instance. */
function rigVisualOf(renderer: ThreeRenderer, entityId: string): Object3D {
  const found = anchorOf(renderer).children.find((child) => child.userData.entityId === entityId);
  if (!found) throw new Error(`nothing under the anchor is drawing ${entityId}`);
  return found;
}

/** A node's world translation, with the graph's matrices refreshed the way a render pass would. */
function worldTranslationOf(renderer: ThreeRenderer, node: Object3D): { x: number; y: number; z: number } {
  renderer.sceneGraph().updateMatrixWorld(true);
  const elements = node.matrixWorld.elements;
  return { x: elements[12] ?? 0, y: elements[13] ?? 0, z: elements[14] ?? 0 };
}

/** A character at the origin and a box entity further along the same ray, for the raycast A/B. */
function characterAndCrate(renderer: ThreeRenderer): void {
  renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 0));
  renderer.createOrUpdateEntity({
    entityId: "entity.crate",
    primitive: { kind: "box", size: { x: 1, y: 1, z: 1 } },
    transform: { position: { x: 0, y: 0, z: 10 }, rotation: { x: 0, y: 0, z: 0, w: 1 } },
  });
}

describe("ThreeRenderer character visuals on the camera rig", () => {
  it("hangs the instance off the anchor and leaves a non-character entity in the entity root", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer, warnings } = rigRenderer(source);
    characterAndCrate(renderer);

    await until(() => renderer.stats.characterInstances === 1, "the character instance");

    const instance = rigVisualOf(renderer, "entity.npc_roger_a");
    expect(instance.name).toBe("char.roger:instance");
    expect(instance.parent).toBe(anchorOf(renderer));

    // The placeholder the instance replaced is gone from the entity root, and only it is gone: the crate
    // was never a `char.*` entity, so placement mode has no claim on it (acceptance test (d)).
    const entityRoot = renderer.sceneGraph().getObjectByName("rbr2.entities");
    expect(entityRoot?.children.map((child) => child.name)).toEqual(["entity:entity.crate"]);
    expect(anchorOf(renderer).children).toHaveLength(1);

    const report = renderer.characterVisualReport();
    expect(report.placement).toBe("camera-rig");
    expect(report.source).toBe(true);
    expect(report.instances).toBe(1);
    expect(report.rigInstanceCount).toBe(1);
    expect(report.fallbacks).toEqual([]);
    expect(warnings).toEqual([]);
    renderer.dispose();
  });

  it("is not something the scene query can hit once the character rides the anchor", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const world = characterRig(source);
    characterAndCrate(world.renderer);
    await until(() => world.renderer.stats.characterInstances === 1, "the world-placed instance");

    // Baseline: with the instance in `rbr2.entities` the probe hits the body first — the near body that
    // was shortening the occlusion arm. The body parts are co-located, so the nearest one answers with its
    // own node name; what matters here is the arm length: 9.5 m to the body, 19.5 m to the crate.
    const worldHit = world.renderer.raycastScene({ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 1 }, 40);
    expect(worldHit?.entityId).toBe("torso");
    expect(worldHit?.distance).toBeCloseTo(9.5, 6);
    world.renderer.dispose();

    const { source: rigSource } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = rigRenderer(rigSource);
    characterAndCrate(renderer);
    await until(() => renderer.stats.characterInstances === 1, "the rig-placed instance");

    // Same world pose (the anchor is still at the origin — no frame has moved the camera), so the only
    // thing that changed is which roots the probe walks.
    const rigHit = renderer.raycastScene({ x: 0, y: 0, z: -10 }, { x: 0, y: 0, z: 1 }, 40);
    expect(rigHit?.entityId).toBe("entity.crate");
    expect(rigHit?.distance).toBeCloseTo(19.5, 6);
    expect(worldTranslationOf(renderer, rigVisualOf(renderer, "entity.npc_roger_a"))).toEqual({
      x: 0,
      y: 0,
      z: 0,
    });
    renderer.dispose();
  });

  it("holds a rig character at its sampled pose while the camera travels", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = rigRenderer(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 4));
    await until(() => renderer.stats.characterInstances === 1, "the instance");

    const instance = rigVisualOf(renderer, "entity.npc_roger_a");
    expect(worldTranslationOf(renderer, instance)).toEqual({ x: 4, y: 0, z: 0 });

    renderer.update({
      tick: 2,
      alpha: 0,
      camera: { ...DEFAULT_CAMERA_STATE, target: { x: 12, y: 1, z: -6 }, distance: 9, yaw: 0.75 },
    });

    // The anchor took the camera's translation and the character's *world* pose did not move: that is the
    // whole contract, and what acceptance test (f) and the `?cam=` smoke check come down to.
    const anchor = worldTranslationOf(renderer, anchorOf(renderer));
    expect(anchor).toEqual(worldTranslationOf(renderer, cameraOf(renderer)));
    const held = worldTranslationOf(renderer, instance);
    expect(held.x).toBeCloseTo(4, 9);
    expect(held.y).toBeCloseTo(0, 9);
    expect(held.z).toBeCloseTo(0, 9);

    // And the report says so rather than making a caller walk the graph to find out.
    const report = renderer.characterVisualReport();
    if (report.anchor === null) throw new Error("a mounted rig reported no anchor");
    expect(report.anchor.x).toBeCloseTo(anchor.x, 9);
    expect(report.anchor.y).toBeCloseTo(anchor.y, 9);
    expect(report.anchor.z).toBeCloseTo(anchor.z, 9);
    renderer.dispose();
  });

  it("counts rig-parented instances in the draw-call proxy the budget is checked on", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = rigRenderer(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 0));
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_b", "char.roger", 2));
    await until(() => renderer.stats.characterInstances === 2, "both instances");

    // Five nodes each minus the apron the binder hides — the same eight the world-placed adapter reports
    // (acceptance test (h)): changing a parent must not make a draw call vanish from the budget.
    expect(countVisibleRenderables(anchorOf(renderer))).toBe(8);
    expect(renderer.stats.sceneRenderables).toBe(8);
    expect(renderer.stats.characterDrawCalls).toBe(8);
    renderer.dispose();
  });

  it("leaves exactly one instance under the anchor across remove and re-add", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = rigRenderer(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 4));
    await until(() => renderer.stats.characterInstances === 1, "the first instance");

    renderer.removeEntity("entity.npc_roger_a");
    expect(anchorOf(renderer).children).toHaveLength(0);
    expect(renderer.characterVisualReport().instances).toBe(0);
    expect(renderer.characterVisualReport().rigInstanceCount).toBe(0);

    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 6));
    await until(() => renderer.stats.characterInstances === 1, "the re-added instance");
    const anchor = anchorOf(renderer);
    expect(anchor.children).toHaveLength(1);
    expect(anchor.children[0]?.userData.entityId).toBe("entity.npc_roger_a");
    expect(worldTranslationOf(renderer, rigVisualOf(renderer, "entity.npc_roger_a")).x).toBeCloseTo(6, 9);
    renderer.dispose();
  });

  it("childless the anchor and reports nothing riding it once the adapter is disposed", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = rigRenderer(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger", 4));
    await until(() => renderer.stats.characterInstances === 1, "the instance");
    // Held across `dispose()`, which takes the anchor out of the scene graph with everything else — the
    // assertion is that the rig let go of the instance, not that the group survived anywhere.
    const anchor = anchorOf(renderer);
    expect(anchor.children).toHaveLength(1);

    renderer.dispose();
    expect(anchor.children).toHaveLength(0);
    expect(renderer.characterVisualReport().instances).toBe(0);
    expect(renderer.characterVisualReport().rigInstanceCount).toBe(0);
    expect(renderer.characterVisualReport().anchor).toBeNull();
  });

  it("names a no-source fallback in the report and keeps the box in the entity root", async () => {
    const { renderer, warnings } = rigRenderer();
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));

    await until(() => renderer.characterVisualReport().fallbacks.length > 0, "the no-source fallback");

    const report = renderer.characterVisualReport();
    expect(report.placement).toBe("camera-rig");
    expect(report.source).toBe(false);
    expect(report.instances).toBe(0);
    expect(report.rigInstanceCount).toBe(0);
    expect(report.fallbacks).toEqual([
      {
        entityId: "entity.npc_roger_a",
        assetId: "char.roger",
        reason: "no-source",
        detail: "no character asset source is configured",
      },
    ]);
    // A fallback has no reason to ride the camera, so it stays where RNDR-002 put it (acceptance (k)) —
    // and boot still gets a named entry to fold into its degradation line.
    expect(visualOf(renderer, "entity.npc_roger_a")).toBeInstanceOf(Mesh);
    expect(anchorOf(renderer).children).toHaveLength(0);
    expect(loaderStub.constructions).toBe(0);
    expect(warnings).toHaveLength(1);
    renderer.dispose();
  });

  it("names the asset rather than an error when a rig scene asks for an undeployed character", async () => {
    const { source } = fakeSource({ "char.roger": null });
    const { renderer, warnings } = rigRenderer(source);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_b", "char.roger"));

    await until(() => renderer.characterVisualReport().fallbacks.length === 2, "both fallback entries");

    const report = renderer.characterVisualReport();
    expect(report.source).toBe(true);
    expect(report.placement).toBe("camera-rig");
    expect(report.fallbacks.map((entry) => [entry.entityId, entry.assetId, entry.reason])).toEqual([
      ["entity.npc_roger_a", "char.roger", "missing"],
      ["entity.npc_roger_b", "char.roger", "missing"],
    ]);
    // One warning per asset id however many entities named it (Q6's one-generic-body rule).
    expect(warnings).toHaveLength(1);
    expect(anchorOf(renderer).children).toHaveLength(0);
    renderer.dispose();
  });

  it("splits a transport failure from a sidecar failure in the fallback reason", async () => {
    const transport: CharacterAssetSource = {
      async fetchCharacter(): Promise<CharacterAssetBundle> {
        throw new Error("the CDN returned a truncated glb");
      },
    };
    const { renderer } = rigRenderer(transport);
    renderer.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    await until(() => renderer.characterVisualReport().fallbacks.length > 0, "the load fallback");
    expect(
      renderer.characterVisualReport().fallbacks.map((entry) => [entry.assetId, entry.reason]),
    ).toEqual([["char.roger", "load"]]);
    renderer.dispose();

    // A sidecar that describes a different asset is a binder failure, not a transport one: the bytes
    // arrived, the contract did not. `parseCharacterBinder` rejects with the typed error the adapter
    // classifies, so the reason is read off the failure's class rather than its wording.
    const { source } = fakeSource({
      "char.roger": { glb: bundleFor().glb, binder: rogerBinder("char.someone_else") },
    });
    const { renderer: bound } = rigRenderer(source);
    bound.createOrUpdateEntity(characterEntity("entity.npc_roger_a", "char.roger"));
    await until(() => bound.characterVisualReport().fallbacks.length > 0, "the binder fallback");
    expect(
      bound.characterVisualReport().fallbacks.map((entry) => [entry.assetId, entry.reason]),
    ).toEqual([["char.roger", "binder"]]);
    bound.dispose();
  });
});

/**
 * CHAR-006: `RenderEntity.visualState.slots` reaching a glTF body without repainting the asset.
 *
 * The contract lets two entities naming one asset wear two colours; the asset cache shares one material set
 * per asset and `Object3D.clone()` shares `Material` by reference. Both hold only with a clone at the point
 * of use, so these tests hold that clone to three things: it paints the named slot and nothing else, it
 * belongs to one instance rather than to the asset, and it dies with the entity that asked for it.
 *
 * The fixture's slot/material pairing is positional and a little odd — `rogerBinder` names `cap` at
 * `materialIndex: 3`, which in `BODY_NODES` is the `attach_apron` mesh — so the assertions below follow the
 * pairing, which is what the tinter reads, rather than the names.
 */
describe("per-instance slot tint (CHAR-006)", () => {
  /** The player's gold and the monitor's navy, as `apps/web`'s role table paints them. */
  const PLAYER_GOLD = 0xf2c230;
  const AUTHORITY_NAVY = 0x2f6fb0;
  const SKIN = 0xc9a27a;

  async function rogerAsset(): Promise<{ library: CharacterAssetLibrary; asset: CharacterAsset }> {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { library } = libraryFor(source);
    return { library, asset: await library.load("char.roger") };
  }

  /** The material one mesh of a loaded body is wearing, narrowed to the field tinting touches. */
  function wornBy(root: Object3D, name: string): MeshStandardMaterial {
    const material = meshNamed(root, name).material;
    if (Array.isArray(material)) throw new Error(`${name} wears a material array`);
    return material as MeshStandardMaterial;
  }

  function hexOf(root: Object3D, name: string): number {
    return wornBy(root, name).color.getHex();
  }

  it("pairs a sidecar's slot records with the materials they name, by index", () => {
    const materials = [0, 1, 2, 3, 4].map(() => new MeshStandardMaterial());
    expect(characterSlotNames(rogerBinder(), materials)).toEqual(["skin", "jersey", null, "cap", null]);
    // `backpack`(5) and `apron`(6) name materials this model does not have — a sidecar regenerated against an
    // older body. Recording `null` keeps the list positional: shifting those two down a place would silently
    // rename every later slot, which is a wrong colour on the wrong part rather than a missing one.
    expect(characterSlotNames(rogerBinder(), [])).toEqual([]);
  });

  it("carries the pairing on the asset, and instances wear those exact material objects", async () => {
    const { library, asset } = await rogerAsset();
    expect(asset.slotNames).toEqual(["skin", "jersey", null, "cap", null]);
    const instance = instanceOf(library, "char.roger");
    // Identity, not equality: the tinter looks a slot up by the material object, which is why only a clone of
    // one of these is allowed to change what a character looks like.
    expect(asset.materials).toContain(wornBy(instance, "torso"));
    expect(asset.materials).toContain(wornBy(instance, "head"));
  });

  it("paints two entities on one shared body with two colours while sharing everything else", async () => {
    const { library, asset } = await rogerAsset();
    const tinter = new CharacterSlotTinter();
    const shared = asset.materials[1] as MeshStandardMaterial;
    const sharedHex = shared.color.getHex();

    const player = instanceOf(library, "char.roger");
    const monitor = instanceOf(library, "char.roger");
    tinter.apply(player, asset, { jersey: PLAYER_GOLD });
    tinter.apply(monitor, asset, { jersey: AUTHORITY_NAVY });

    expect(hexOf(player, "head")).toBe(PLAYER_GOLD);
    expect(hexOf(monitor, "head")).toBe(AUTHORITY_NAVY);
    // The asset's own material — what every fresh instance and every other consumer reads — is untouched.
    expect(shared.color.getHex()).toBe(sharedHex);
    expect(tinter.tintedMaterialCount).toBe(2);
    // A slot the sidecar does not name stays shared, and a tint never clones geometry.
    expect(wornBy(monitor, "attach_backpack")).toBe(wornBy(player, "attach_backpack"));
    expect(meshNamed(player, "head").geometry).toBe(meshNamed(monitor, "head").geometry);
  });
  it("re-applies the same look without stacking clones or flickering it off", async () => {
    const { library, asset } = await rogerAsset();
    const tinter = new CharacterSlotTinter();
    const instance = instanceOf(library, "char.roger");
    const shared = asset.materials[1] as MeshStandardMaterial;

    tinter.apply(instance, asset, { jersey: PLAYER_GOLD });
    const clone = wornBy(instance, "head");
    expect(clone).not.toBe(shared);
    const freed = vi.spyOn(clone, "dispose");

    // `createOrUpdateEntity` re-describes an entity whenever the shell sends it, so `apply` runs on bodies
    // that are already wearing the wanted colour. Their material now reports the clone, which is not in
    // `asset.materials` — a lookup that trusted the live material would answer "no slot here" and strip the
    // tint, so the second describe would undo the first and the colour would blink with the frame rate.
    tinter.apply(instance, asset, { jersey: PLAYER_GOLD });
    tinter.apply(instance, asset, { jersey: PLAYER_GOLD });
    expect(wornBy(instance, "head")).toBe(clone);
    expect(hexOf(instance, "head")).toBe(PLAYER_GOLD);
    expect(tinter.tintedMaterialCount).toBe(1);
    expect(freed).not.toHaveBeenCalled();

    // A changed colour is one clone replaced by one clone, not a second clone left behind.
    tinter.apply(instance, asset, { jersey: AUTHORITY_NAVY });
    expect(hexOf(instance, "head")).toBe(AUTHORITY_NAVY);
    expect(tinter.tintedMaterialCount).toBe(1);
    expect(freed).toHaveBeenCalledTimes(1);

    // Withdrawing the slot from the map is deliberately not a no-op: that is how a changed look unwinds.
    tinter.apply(instance, asset, {});
    expect(wornBy(instance, "head")).toBe(shared);
    expect(tinter.tintedMaterialCount).toBe(0);
  });

  it("frees one instance's clones on release, and every leftover on clear", async () => {
    const { library, asset } = await rogerAsset();
    const tinter = new CharacterSlotTinter();
    const kept = instanceOf(library, "char.roger");
    const dropped = instanceOf(library, "char.roger");
    tinter.apply(kept, asset, { jersey: PLAYER_GOLD, skin: SKIN });
    tinter.apply(dropped, asset, { jersey: PLAYER_GOLD, skin: SKIN });
    expect(tinter.tintedMaterialCount).toBe(4);

    const droppedClone = wornBy(dropped, "head");
    const freed = vi.spyOn(droppedClone, "dispose");
    tinter.release(dropped);
    expect(wornBy(dropped, "head")).toBe(asset.materials[1]);
    expect(freed).toHaveBeenCalledTimes(1);
    // Release is per subtree: the body next to it keeps both of its colours.
    expect(hexOf(kept, "head")).toBe(PLAYER_GOLD);
    expect(hexOf(kept, "torso")).toBe(SKIN);
    expect(tinter.tintedMaterialCount).toBe(2);

    // `clear` is teardown cover for instances that went away without a `release()` — it frees, it does not
    // restore, because at teardown there is no body left to put the shared material back on.
    const leftover = wornBy(kept, "torso");
    const alsoFreed = vi.spyOn(leftover, "dispose");
    tinter.clear();
    expect(alsoFreed).toHaveBeenCalled();
    expect(tinter.tintedMaterialCount).toBe(0);
  });
  it("paints the tint a descriptor asked for once its body lands, and frees it with the entity", async () => {
    const { source } = fakeSource({ "char.roger": bundleFor() });
    const { renderer } = characterRig(source);

    /** The jersey a drawn entity is wearing, or `null` while it is still the placeholder box. */
    const jerseyOf = (entityId: string): number | null => {
      const head = visualOf(renderer, entityId).getObjectByName("head");
      if (!(head instanceof Mesh) || Array.isArray(head.material)) return null;
      return (head.material as MeshStandardMaterial).color.getHex();
    };

    // A `char.*` descriptor is sent on the frame the entity appears and its glb resolves some frames later, so
    // the colour is queued with the descriptor and applied at the upgrade — this is that hand-off.
    renderer.createOrUpdateEntity({
      ...characterEntity("entity.roger", "char.roger", 0),
      visualState: { slots: { jersey: PLAYER_GOLD } },
    });
    renderer.createOrUpdateEntity({
      ...characterEntity("entity.monitor", "char.roger", 2),
      visualState: { slots: { jersey: AUTHORITY_NAVY } },
    });
    await until(() => jerseyOf("entity.roger") === PLAYER_GOLD, "the player's jersey");
    expect(jerseyOf("entity.monitor")).toBe(AUTHORITY_NAVY);

    // Removing one body takes its clone with it — an entity that is gone cannot be re-tinted, and a clone
    // wired to a detached mesh is a colour nobody can see and nothing else can free.
    const gone = visualOf(renderer, "entity.roger").getObjectByName("head") as Mesh;
    const freed = vi.spyOn(gone.material as MeshStandardMaterial, "dispose");
    renderer.removeEntity("entity.roger");
    expect(freed).toHaveBeenCalledTimes(1);
    expect(jerseyOf("entity.monitor")).toBe(AUTHORITY_NAVY);

    // `dispose()` covers the clone that outlived its entity's removal: teardown does not walk entities.
    const remaining = visualOf(renderer, "entity.monitor").getObjectByName("head") as Mesh;
    const alsoFreed = vi.spyOn(remaining.material as MeshStandardMaterial, "dispose");
    renderer.dispose();
    expect(alsoFreed).toHaveBeenCalled();
  });

  it("loads a body declaring far more triangles than the committed one — nothing filters by poly count", async () => {
    // CHAR-006's exit gate is that the loader stayed fidelity-open: the retired triangle-count rejection must
    // stay retired, so a heavier body is something this package reports and draws, never something it refuses.
    // `binder.triangles` is carried as data; no path in this package reads it as a bound (`character-budget.ts`
    // counts instances, not triangles), which is what "stats-only" means here.
    const { source } = fakeSource({
      "char.roger": { glb: loaderStub.bytes(BODY_NODES), binder: binderWith({ triangles: 484_000 }, "char.roger") },
    });
    const { library, warnings } = libraryFor(source);

    const asset = await library.load("char.roger");
    expect(asset.binder.triangles).toBe(484_000);
    expect(asset.nodeCount).toBe(BODY_NODES.length);
    expect(instanceOf(library, "char.roger").children).toHaveLength(BODY_NODES.length);
    expect(warnings.filter((line) => /triangle|polygon|poly\b/i.test(line))).toEqual([]);
  });
});








