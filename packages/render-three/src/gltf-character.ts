/**
 * Committed character assets: `.glb` + binder sidecar -> cached template -> instances.
 *
 * RNDR-002's job is to make `{ kind: "mesh", meshId: "char.roger" }` draw the bytes
 * CHRP-003 committed instead of `MESH_STUB_NOTE`'s unit box, under the same sharing
 * discipline `entity-visuals.ts` already applies to primitives: one geometry/material
 * set per asset for the whole scene, one cheap `Object3D` clone per entity, everything
 * owned by the adapter's `ResourceLedger`.
 *
 * Why a clone and not a re-load: 06:386 "Animated skinned NPCs per zone" allows 24 on
 * WebGPU and 16 on WebGL2, and WS2 Q6 keeps the crowd on one shared generic body
 * precisely so a crowd is affordable (`docs/ws2/00_decisions.md`). Parsing a 32 KB glb
 * per entity would throw that away. `Object3D.clone()` shares `BufferGeometry` and
 * `Material` by reference and copies `morphTargetInfluences`, which is exactly the split
 * the binder wants: shared geometry, per-entity morph weights and attachment visibility.
 *
 * Why the loader is imported dynamically: `three/examples/jsm/loaders/GLTFLoader.js` is
 * the heaviest thing this package could pull into `apps/web`'s bundle, and no shipped
 * content record renders a character yet. A dynamic import keeps the boot chunk at its
 * RNDR-001b size and moves the cost onto a chunk only a scene with a `mesh` entity
 * fetches. This file stays the repo's only glTF importer, exactly as `tools/charpipe` is
 * its only exporter (07:25 "All Three.js code lives in render-three").
 *
 * What is deliberately absent: per-slot colour. `RenderEntity.color` is ignored for glb
 * entities because the shared channel for character look (`RenderEntity.visualState`) is
 * XWR-1, shipped by `ARCH-003`, and `packages/shared/**` is not this packet's to write.
 * Per-instance tint would mean cloning materials, which breaks the one-material-set rule
 * that makes the crowd affordable - so it waits for the field that carries `slots`.
 */

import { type BufferGeometry, type Material, type Object3D } from "three";
import type { RendererBackend } from "@rbr2/shared";

import { countRenderables, countVisibleRenderables, type ResourceLedger } from "./resources";

/** `binder.schemaVersion` charpipe writes; anything else is a format this reader has never seen. */
export const CHARACTER_BINDER_SCHEMA_VERSION = 1;

/**
 * 06_AUDIO_AND_VISUAL_STYLE.md:386 "Animated skinned NPCs per zone" - 24 WebGPU, 16
 * WebGL2. Character instances are watched against it and the adapter warns when a scene
 * exceeds it; nothing is culled. WS2 Q9 is why ("report the draw calls rather than
 * trim"), and 07:425 keeps performance checks manual. The full tier table belongs to
 * CHRP-004's `character-budget.ts`, which does not exist yet, so this is deliberately
 * the minimum needed to keep the budget loud - not a rival table.
 */
export const CHARACTER_INSTANCE_CEILING: Record<RendererBackend, number> = {
  webgpu: 24,
  webgl2: 16,
};

/** The asset-id namespace CHRP-003 committed (`char.<name>`). */
export const CHARACTER_ASSET_ID_PREFIX = "char.";

export interface CharacterBinderAttachment {
  readonly node: string;
  readonly piece: string;
  readonly defaultVisible: boolean;
}

export interface CharacterBinderMorph {
  readonly part: string;
  readonly index: number;
  readonly target: string;
  readonly defaultWeight: number;
}

export interface CharacterBinderSlot {
  readonly slot: string;
  readonly materialIndex: number;
}

export interface CharacterBinderNode {
  readonly name: string;
  readonly part: string | null;
}

/**
 * The binder sidecar as charpipe writes it: `<fileBase>_binder.json` beside the `.glb`
 * (CHRP-003 F-5). Read, never written, and never reconstructed from the model - the
 * sidecar is what names the attachment nodes and the morph targets; the glb alone cannot
 * tell an apron from a backpack.
 */
export interface CharacterBinder {
  readonly schemaVersion: number;
  readonly assetId: string;
  readonly rig: string;
  readonly tier: string;
  readonly generatedBy: string;
  readonly sha256: string;
  readonly triangles: number;
  readonly nodes: readonly CharacterBinderNode[];
  readonly slots: readonly CharacterBinderSlot[];
  readonly morphs: readonly CharacterBinderMorph[];
  readonly attachments: readonly CharacterBinderAttachment[];
  readonly sourceRecords: readonly string[];
}

/** Thrown for a sidecar this reader cannot trust - a malformed or mismatched binder, never a missing file. */
export class CharacterBinderError extends Error {
  constructor(
    readonly assetId: string,
    readonly problems: readonly string[],
  ) {
    super(`character binder for ${assetId} is not readable: ${problems.join("; ")}`);
    this.name = "CharacterBinderError";
  }
}

/**
 * Validates a parsed sidecar and returns it typed.
 *
 * The strictness is about identity, not style: a binder whose `assetId` is not the asset
 * being loaded, or whose `schemaVersion` this reader has never seen, would apply one
 * character's attachment visibility to another character's geometry. An empty
 * `attachments` array is legitimate - an asset with no attachments has one.
 */
export function parseCharacterBinder(assetId: string, value: unknown): CharacterBinder {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new CharacterBinderError(assetId, ["sidecar is not a JSON object"]);
  }
  const raw = value as Record<string, unknown>;
  const problems: string[] = [];

  const sidecarId = typeof raw.assetId === "string" ? raw.assetId : "";
  if (sidecarId !== assetId) {
    problems.push(`sidecar assetId ${JSON.stringify(sidecarId)} does not match the asset being loaded`);
  }
  if (raw.schemaVersion !== CHARACTER_BINDER_SCHEMA_VERSION) {
    problems.push(`schemaVersion ${String(raw.schemaVersion)} is not ${CHARACTER_BINDER_SCHEMA_VERSION}`);
  }
  const nodes = requireArray(raw, "nodes", problems);
  const slots = requireArray(raw, "slots", problems);
  const morphs = requireArray(raw, "morphs", problems);
  const attachments = requireArray(raw, "attachments", problems);
  const sourceRecords = requireArray(raw, "sourceRecords", problems);
  if (nodes.length === 0) problems.push("nodes is empty");
  if (problems.length > 0) throw new CharacterBinderError(assetId, problems);

  return {
    schemaVersion: CHARACTER_BINDER_SCHEMA_VERSION,
    assetId: sidecarId,
    rig: typeof raw.rig === "string" ? raw.rig : "unknown",
    tier: typeof raw.tier === "string" ? raw.tier : "unknown",
    generatedBy: typeof raw.generatedBy === "string" ? raw.generatedBy : "unknown",
    sha256: typeof raw.sha256 === "string" ? raw.sha256 : "",
    triangles: typeof raw.triangles === "number" ? raw.triangles : 0,
    nodes: nodes as readonly CharacterBinderNode[],
    slots: slots as readonly CharacterBinderSlot[],
    morphs: morphs as readonly CharacterBinderMorph[],
    attachments: attachments as readonly CharacterBinderAttachment[],
    sourceRecords: sourceRecords as readonly string[],
  };
}

function requireArray(raw: Record<string, unknown>, key: string, problems: string[]): unknown[] {
  const value = raw[key];
  if (Array.isArray(value)) return value;
  problems.push(`${key} is ${value === undefined ? "missing" : "not an array"}`);
  return [];
}

/** Where one character asset lives: the model and its sidecar, as siblings of one manifest entry. */
export interface CharacterAssetPaths {
  readonly glb: string;
  readonly binder: string;
}

/**
 * `char.<name>` -> `<name>/<name>_body_base.glb` + `<name>/<name>_binder.json`.
 *
 * This is the tree CHRP-003 committed and the rule its F-1/F-5 recorded: one directory
 * per *asset* (not per record - CHAR-004's four generics share one body), and the sidecar
 * named by the converter rather than by the packet's prose. The paths are relative to the
 * character asset root, and this module deliberately does not decide where that root is
 * served from: no packet owns the `apps/web` -> `public/` copy, so callers supply the
 * base (`httpCharacterAssetSource`).
 */
export function characterAssetPaths(assetId: string): CharacterAssetPaths {
  if (!assetId.startsWith(CHARACTER_ASSET_ID_PREFIX)) {
    throw new CharacterBinderError(assetId, [
      `asset id must start with "${CHARACTER_ASSET_ID_PREFIX}" - the character asset namespace`,
    ]);
  }
  const base = assetId.slice(CHARACTER_ASSET_ID_PREFIX.length);
  if (base.length === 0 || !/^[a-z0-9_]+$/.test(base)) {
    throw new CharacterBinderError(assetId, ["asset suffix must be lower-case [a-z0-9_]"]);
  }
  return { glb: `${base}/${base}_body_base.glb`, binder: `${base}/${base}_binder.json` };
}

/** One character asset's two committed files, already fetched. */
export interface CharacterAssetBundle {
  readonly glb: ArrayBuffer | Uint8Array;
  readonly binder: unknown;
}

/**
 * Where the bytes come from. Production reads them over HTTP; tests hand over fixtures
 * and the committed files; a designer preview can hand over bytes it just built with
 * `charpipe` with no network at all. Keeping this an interface is what lets the loader
 * exist before anyone has decided where `assets/**` is served from.
 */
export interface CharacterAssetSource {
  /** Resolve one asset, or `null` for "this asset is not here" - the box fallback, not an error. */
  fetchCharacter(assetId: string): Promise<CharacterAssetBundle | null>;
}

/** A character asset that could not be made usable: absent bytes, an unreadable sidecar, an unparsable glb. */
export class CharacterAssetLoadError extends Error {
  constructor(
    readonly assetId: string,
    readonly reason: string,
  ) {
    super(`character asset ${assetId} could not be loaded: ${reason}`);
    this.name = "CharacterAssetLoadError";
  }
}

export interface HttpCharacterAssetSourceOptions {
  /** Base the CHRP-003 tree is served from, with or without a trailing slash - e.g. `/assets/characters`. */
  readonly baseUrl: string;
  /** `fetch` to use. Defaults to `globalThis.fetch`; a non-browser caller must supply one. */
  readonly fetchImpl?: typeof globalThis.fetch;
  /** Path layout. Defaults to `characterAssetPaths`; overridable so a manifest-driven caller can supply its own. */
  readonly paths?: (assetId: string) => CharacterAssetPaths;
}

/**
 * The HTTP `CharacterAssetSource`: two sibling GETs per asset.
 *
 * A 404 on either half resolves to `null` - an asset that is not deployed is the normal
 * degradation 07:190 covers ("a missing asset falls back"), so it must reach the box path
 * rather than throw. Any other failure (offline, 500, unreadable JSON) rejects, because
 * that is a broken deployment rather than an absent asset.
 */
export function httpCharacterAssetSource(options: HttpCharacterAssetSourceOptions): CharacterAssetSource {
  const base = options.baseUrl.endsWith("/") ? options.baseUrl : `${options.baseUrl}/`;
  const paths = options.paths ?? characterAssetPaths;
  return {
    async fetchCharacter(assetId: string): Promise<CharacterAssetBundle | null> {
      const load = options.fetchImpl ?? globalThis.fetch;
      if (!load) {
        throw new CharacterAssetLoadError(assetId, "no fetch implementation available");
      }
      const layout = paths(assetId);
      const glbResponse = await load(`${base}${layout.glb}`);
      if (glbResponse.status === 404) return null;
      if (!glbResponse.ok) {
        throw new CharacterAssetLoadError(assetId, `model GET ${glbResponse.status} for ${layout.glb}`);
      }
      const glb = await glbResponse.arrayBuffer();
      const binderResponse = await load(`${base}${layout.binder}`);
      if (binderResponse.status === 404) return null;
      if (!binderResponse.ok) {
        throw new CharacterAssetLoadError(assetId, `binder GET ${binderResponse.status} for ${layout.binder}`);
      }
      return { glb, binder: await binderResponse.json() };
    },
  };
}

/**
 * One loaded asset: the cached template nothing renders, plus the resources every
 * instance of it shares.
 *
 * `template` is never added to a scene graph. Rendering it directly would mean one
 * character per asset, and morph weights and attachment visibility - which are
 * per-entity - would be shared too.
 */
export interface CharacterAsset {
  readonly assetId: string;
  readonly binder: CharacterBinder;
  readonly template: Object3D;
  /** Renderables in the template, visible or not - the hierarchy's real node count. */
  readonly nodeCount: number;
  /** What one fresh instance costs: attachments the binder hides are not draw calls. */
  readonly drawCalls: number;
  readonly geometries: readonly BufferGeometry[];
  readonly materials: readonly Material[];
}

/** Per-instance settings resolved once at load, so cloning stays a loop over names. */
interface InstanceBinding {
  readonly attachments: readonly { readonly node: string; readonly visible: boolean }[];
  readonly morphs: readonly { readonly part: string; readonly index: number; readonly weight: number }[];
}

interface CachedAsset {
  readonly asset: CharacterAsset;
  readonly binding: InstanceBinding;
}

export interface CharacterAssetLibraryOptions {
  readonly source: CharacterAssetSource;
  /** The adapter's ledger: an asset's geometry/material set is shared, so it is cache-owned, never instance-owned. */
  readonly ledger: ResourceLedger;
  readonly warn?: (message: string) => void;
}

export interface CharacterAssetLibraryStats {
  readonly assets: number;
  /** Source round-trips actually made - the number that must stay at 1 per asset. */
  readonly loads: number;
  /** Loads served from the cache, including calls that joined a load already in flight. */
  readonly cacheHits: number;
  readonly failures: number;
  /** Live instances the adapter is holding per asset id. */
  readonly instances: Readonly<Record<string, number>>;
}

/**
 * The character asset cache.
 *
 * One `CharacterAsset` per asset id per adapter, one source round-trip per asset (a
 * second `load()` for an in-flight id joins the same promise, which is what lets two
 * generics spawn in the same frame without fetching twice), and one `Object3D` clone per
 * entity. Instances are counted here rather than in the scene graph so `release()` can
 * refuse to pull geometry out from under a live entity.
 */
export class CharacterAssetLibrary {
  private readonly source: CharacterAssetSource;
  private readonly ledger: ResourceLedger;
  private readonly warn: (message: string) => void;

  private readonly cache = new Map<string, CachedAsset>();
  private readonly inFlight = new Map<string, Promise<CharacterAsset>>();
  private readonly instances = new Map<string, number>();

  private loads = 0;
  private cacheHits = 0;
  private failures = 0;

  constructor(options: CharacterAssetLibraryOptions) {
    this.source = options.source;
    this.ledger = options.ledger;
    this.warn = options.warn ?? ((message: string) => console.warn(`[render-three] ${message}`));
  }

  /** Asset ids currently resident, in load order. */
  loadedIds(): string[] {
    return [...this.cache.keys()];
  }

  isLoaded(assetId: string): boolean {
    return this.cache.has(assetId);
  }

  get(assetId: string): CharacterAsset | undefined {
    return this.cache.get(assetId)?.asset;
  }

  /** Live instances the adapter reports for one asset id. */
  instanceCount(assetId: string): number {
    return this.instances.get(assetId) ?? 0;
  }

  get stats(): CharacterAssetLibraryStats {
    const instances: Record<string, number> = {};
    for (const [assetId, count] of this.instances) {
      if (count > 0) instances[assetId] = count;
    }
    return {
      assets: this.cache.size,
      loads: this.loads,
      cacheHits: this.cacheHits,
      failures: this.failures,
      instances,
    };
  }

  /**
   * Load one asset, or join the load already running for it.
   *
   * Rejects with `CharacterAssetLoadError` when the bytes are missing or unusable; the
   * adapter turns that into the box fallback plus one warning, and a caller that wants to
   * know up front (`loadCharacterAsset`, DSGN-002's preview) gets the reason.
   */
  load(assetId: string): Promise<CharacterAsset> {
    const cached = this.cache.get(assetId);
    if (cached) {
      this.cacheHits += 1;
      return Promise.resolve(cached.asset);
    }
    const running = this.inFlight.get(assetId);
    if (running) {
      this.cacheHits += 1;
      return running;
    }
    this.loads += 1;
    const load = this.loadNow(assetId).finally(() => this.inFlight.delete(assetId));
    this.inFlight.set(assetId, load);
    return load;
  }

  private async loadNow(assetId: string): Promise<CharacterAsset> {
    let bundle: CharacterAssetBundle | null;
    try {
      bundle = await this.source.fetchCharacter(assetId);
    } catch (error) {
      this.failures += 1;
      throw new CharacterAssetLoadError(assetId, describeError(error));
    }
    if (!bundle) {
      this.failures += 1;
      throw new CharacterAssetLoadError(assetId, "no committed model/sidecar for this asset id");
    }

    let binder: CharacterBinder;
    try {
      binder = parseCharacterBinder(assetId, bundle.binder);
    } catch (error) {
      this.failures += 1;
      throw error instanceof CharacterBinderError ? error : new CharacterAssetLoadError(assetId, describeError(error));
    }

    const template = await parseGltfScene(assetId, bundle.glb).catch((error: unknown) => {
      this.failures += 1;
      throw new CharacterAssetLoadError(assetId, describeError(error));
    });

    const binding = bindCharacter(assetId, template, binder, this.warn);
    const asset = this.adoptResources(assetId, template, binder);
    this.cache.set(assetId, { asset, binding });
    return asset;
  }

  /**
   * Build one entity's `Object3D` from the cached template.
   *
   * The instance shares the asset's geometry and materials by reference, so freeing it
   * is the caller's `Object3D` bookkeeping only - nothing GPU-owned is touched here. The
   * asset must stay resident until every instance is dropped, which is what the instance
   * count guards.
   */
  createInstance(assetId: string): Object3D | null {
    const entry = this.cache.get(assetId);
    if (!entry) return null;
    this.instances.set(assetId, this.instanceCount(assetId) + 1);
    const instance = entry.asset.template.clone(true);
    instance.name = `${assetId}:instance`;
    applyInstanceBinding(instance, entry.binding);
    return instance;
  }

  /**
   * Report one instance as gone, from the adapter's `removeEntity`.
   *
   * Deliberately does not free anything: instances are cheap clones and the next one may
   * arrive in the same frame. Returns the count still live.
   */
  releaseInstance(assetId: string): number {
    const live = Math.max(0, this.instanceCount(assetId) - 1);
    if (live === 0) this.instances.delete(assetId);
    else this.instances.set(assetId, live);
    return live;
  }

  /**
   * Free one asset's GPU resources.
   *
   * Refuses while instances are live - a `dispose()`d geometry still in the scene graph
   * renders as nothing and cannot be recovered. Release the instances first (the adapter
   * does that as entities are removed), or let `dispose()` handle the whole lot at teardown.
   */
  release(assetId: string): boolean {
    const live = this.instanceCount(assetId);
    if (live > 0) {
      this.warn(`not unloading ${assetId}: ${live} instance(s) still in the scene graph`);
      return false;
    }
    const entry = this.cache.get(assetId);
    if (!entry) return false;
    this.cache.delete(assetId);
    for (const geometry of entry.asset.geometries) this.ledger.releaseResource(geometry);
    for (const material of entry.asset.materials) this.ledger.releaseResource(material);
    return true;
  }

  /** Free every resident asset with no live instances; returns how many went. */
  releaseIdle(): number {
    let freed = 0;
    for (const assetId of this.loadedIds()) {
      if (this.release(assetId)) freed += 1;
    }
    return freed;
  }

  /** Adapter teardown: free everything, live instances or not. */
  dispose(): void {
    for (const assetId of this.loadedIds()) {
      const entry = this.cache.get(assetId);
      if (!entry) continue;
      this.cache.delete(assetId);
      for (const geometry of entry.asset.geometries) this.ledger.releaseResource(geometry);
      for (const material of entry.asset.materials) this.ledger.releaseResource(material);
    }
    this.instances.clear();
    this.inFlight.clear();
  }

  private adoptResources(assetId: string, template: Object3D, binder: CharacterBinder): CharacterAsset {
    const geometries: BufferGeometry[] = [];
    const materials: Material[] = [];
    template.traverse((object) => {
      const mesh = object as Object3D & { geometry?: BufferGeometry; material?: Material | Material[] };
      if (mesh.geometry && !geometries.includes(mesh.geometry)) {
        geometries.push(this.ledger.adopt(mesh.geometry));
      }
      const material = mesh.material;
      if (!material) return;
      for (const single of Array.isArray(material) ? material : [material]) {
        if (!materials.includes(single)) materials.push(this.ledger.adopt(single));
      }
    });
    return {
      assetId,
      binder,
      template,
      nodeCount: countRenderables(template),
      drawCalls: countVisibleRenderables(template),
      geometries,
      materials,
    };
  }
}

/**
 * Parse a committed `.glb` into a scene subtree.
 *
 * `GLTFLoader.parse` takes bytes rather than a URL, which is what lets
 * `CharacterAssetSource` own the fetching: a test can hand over a fixture with no server,
 * and production can read from anywhere. The loader is imported here rather than at
 * module scope so a scene with no `mesh` entity never pays for it in the boot chunk.
 */
export async function parseGltfScene(assetId: string, bytes: ArrayBuffer | Uint8Array): Promise<Object3D> {
  const { GLTFLoader } = await import("./gltf-loader");
  const loader = new GLTFLoader();
  // Copy into a fresh ArrayBuffer: `parse` wants the plain `ArrayBuffer` its signature
  // asks for (not a view that may be wider than the model), and the copy must be tight —
  // a Node `Buffer`'s `slice()` is a *view* onto shared pool memory, so `.buffer` there
  // can hand the loader bytes belonging to someone else. A caller holding a `Uint8Array`
  // it might reuse must not have its bytes read out from under it either.
  const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
  const buffer = new ArrayBuffer(view.byteLength);
  new Uint8Array(buffer).set(view);
  const gltf = await new Promise<{ scene: Object3D }>((resolve, reject) => {
    loader.parse(buffer, "", (result) => resolve(result as { scene: Object3D }), (error) => reject(error));
  });
  if (!gltf.scene) {
    throw new CharacterAssetLoadError(assetId, "the model has no scene");
  }
  // charpipe's output is deterministic, so a hand-edited or wrong-model byte is the only
  // way to end up with a scene that has nothing to draw. Fail rather than render air.
  if (countRenderables(gltf.scene) === 0) {
    throw new CharacterAssetLoadError(assetId, "the model contains no renderable nodes");
  }
  gltf.scene.name = `${assetId}:template`;
  return gltf.scene;
}

/**
 * Check the sidecar against the parsed model and resolve what each instance must set.
 *
 * The cross-check is the point. The binder's node names are the only thing connecting a
 * `slot`/`attachment`/`morph` record to a node in the file, and a sidecar regenerated
 * against an older model - or copied between two characters - would otherwise apply
 * visibility to nodes that are not there and quietly render a headless Roger. A missing
 * node or morph target is a hard error; an unused one is only a warning, because charpipe
 * is free to record more than this renderer uses.
 */
export function bindCharacter(
  assetId: string,
  template: Object3D,
  binder: CharacterBinder,
  warn: (message: string) => void = () => {},
): InstanceBinding {
  const problems: string[] = [];
  const attachments: { node: string; visible: boolean }[] = [];
  const morphs: { part: string; index: number; weight: number }[] = [];

  for (const attachment of binder.attachments) {
    const node = template.getObjectByName(attachment.node);
    if (!node) {
      problems.push(`attachment node ${JSON.stringify(attachment.node)} is not in the model`);
      continue;
    }
    attachments.push({ node: attachment.node, visible: attachment.defaultVisible });
  }

  for (const morph of binder.morphs) {
    const node = template.getObjectByName(morph.part);
    if (!node) {
      problems.push(`morph target ${JSON.stringify(morph.target)} names part ${JSON.stringify(morph.part)} which is not in the model`);
      continue;
    }
    const influences = (node as Object3D & { morphTargetInfluences?: number[] }).morphTargetInfluences;
    if (!influences || influences.length === 0) {
      problems.push(`part ${JSON.stringify(morph.part)} has no morph targets but the binder declares ${JSON.stringify(morph.target)}`);
      continue;
    }
    if (morph.index >= influences.length) {
      problems.push(
        `morph index ${morph.index} for ${JSON.stringify(morph.target)} is out of range (${influences.length} target(s) on ${JSON.stringify(morph.part)})`,
      );
      continue;
    }
    morphs.push({ part: morph.part, index: morph.index, weight: morph.defaultWeight });
  }

  if (problems.length > 0) {
    throw new CharacterAssetLoadError(assetId, `sidecar does not match the model: ${problems.join("; ")}`);
  }

  const declared = new Set(binder.nodes.map((node) => node.name));
  template.traverse((object) => {
    if (object === template) return;
    if (!declared.has(object.name)) {
      warn(`${assetId}: model node ${JSON.stringify(object.name)} is not in the sidecar`);
    }
  });

  return { attachments, morphs };
}

/**
 * Apply the binder's per-instance defaults to one clone.
 *
 * Attachment visibility is per-node, and morph weights are per-mesh - both are copied by
 * `Object3D.clone()`, so setting them here (rather than on the template) is what keeps
 * one Roger's apron from deciding the crowd's wardrobe.
 */
export function applyInstanceBinding(root: Object3D, binding: InstanceBinding): void {
  for (const attachment of binding.attachments) {
    const node = root.getObjectByName(attachment.node);
    if (node) node.visible = attachment.visible;
  }
  for (const morph of binding.morphs) {
    const node = root.getObjectByName(morph.part);
    const influences = (node as Object3D & { morphTargetInfluences?: number[] } | undefined)?.morphTargetInfluences;
    if (influences && morph.index < influences.length) {
      influences[morph.index] = morph.weight;
    }
  }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
