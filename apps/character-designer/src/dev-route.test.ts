/**
 * DSGN-002 — the dev-server half of the live preview, which `preview.test.ts` cannot reach.
 *
 * Two things are only true at build time. The first is that the dev server can get hold of charpipe
 * at all: its barrel re-exports `./geometry.js`, `./builder.js` and friends
 * (`tools/charpipe/src/index.ts:14`), and Node's ESM resolver will not answer a `.js` specifier with
 * the `.ts` file behind it — a plain `import("@rbr2/charpipe")` fails with `ERR_MODULE_NOT_FOUND`.
 * That is why the route loads it through `server.ssrLoadModule` with `ssr.noExternal` set, and it is
 * pinned here rather than discovered by someone opening the designer onto an empty canvas.
 *
 * The second is what the route answers. `buildPreviewAsset` is the whole decision table — the
 * middleware around it only reads a body and writes a status — so most of it is called directly, with
 * the charpipe loader injected, which needs neither a port nor a GPU. The last block goes over the
 * wire anyway: the pack route and this one share the `/__rbr2__/` prefix, and which of them claims a
 * request is decided by the server's middleware order rather than by either route.
 *
 * The prefab is the committed `char.roger` record, read off disk: this file is about whether the real
 * pipeline accepts the real pack, so a fixture of our own invention would prove less.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildPreviewAsset, type PreviewAnswer, type PreviewCharpipe } from "../vite.config";
import { PREVIEW_BUILD_ROUTE } from "./preview";

const VITE_CONFIG = fileURLToPath(new URL("../vite.config.ts", import.meta.url));
/**
 * The app directory, which is what `pnpm dev` runs `vite` from and therefore what `root` is there.
 * `vite.config.ts` says `root: "."`, and Vite resolves that against the process cwd rather than the
 * config file — so without pinning it here the server would run with the monorepo root, where
 * `node_modules/@rbr2/charpipe` is not linked, and the SSR load below would fail for a reason that
 * has nothing to do with the route.
 */
const APP_DIR = fileURLToPath(new URL("../", import.meta.url));
const ROGER_PACK = fileURLToPath(
  new URL("../../../packages/content/json/characters/roger.json", import.meta.url),
);

/** Generous: the first `ssrLoadModule` of a workspace package optimises it from cold. */
const SLACK_MS = 60_000;

interface PackRecord {
  readonly id: string;
  readonly prefab: unknown;
}

function roger(): { readonly characterId: string; readonly prefab: Record<string, unknown> } {
  const pack = JSON.parse(readFileSync(ROGER_PACK, "utf8")) as { characters: PackRecord[] };
  const record = pack.characters[0];
  if (record === undefined) throw new Error(`${ROGER_PACK} holds no character record`);
  return { characterId: record.id, prefab: record.prefab as Record<string, unknown> };
}

/** Unwrap the success arm; every 200 assertion below wants the fields, not the union. */
function built(answer: PreviewAnswer): Extract<PreviewAnswer, { status: 200 }>["body"] {
  if (answer.status !== 200) {
    throw new Error(`expected a build, got ${String(answer.status)}: ${JSON.stringify(answer.body)}`);
  }
  return answer.body;
}

/** The refusal arm's text, joined for a substring check. */
function problems(answer: PreviewAnswer): string {
  if (answer.status === 200) throw new Error("expected a refusal, got a build");
  return `${answer.body.error ?? ""} ${(answer.body.problems ?? []).join(" ")}`.trim();
}

let server: ViteDevServer | undefined;

const charpipe = (): Promise<PreviewCharpipe> => {
  if (server === undefined) throw new Error("the dev server is not up");
  // `ssrLoadModule` is untyped — it hands back `Record<string, any>` — so the shape charpipe must
  // answer to is stated here, and `buildPreviewAsset` re-checks the three functions it calls.
  return server.ssrLoadModule("@rbr2/charpipe") as Promise<PreviewCharpipe>;
};

beforeAll(async () => {
  // The app's own config, so `ssr.noExternal`, the pack route and the build route are the ones that
  // actually run. Port 0 keeps clear of whatever else is listening, and `hmr: false` means no file
  // watcher running beside vitest's.
  server = await createServer({
    configFile: VITE_CONFIG,
    root: APP_DIR,
    logLevel: "silent",
    server: { port: 0, hmr: false },
  });
  await server.listen();
}, SLACK_MS);

afterAll(async () => {
  await server?.close();
  server = undefined;
});

describe("the character-preview build route", () => {
  it("answers the exact path src/preview.ts asks for", () => {
    // The path is stated twice on purpose — a config that imported the client would pull the
    // browser's render stack into the Vite config — so this pins the copies together, the way
    // io.test.ts pins the pack routes.
    expect(PREVIEW_BUILD_ROUTE).toBe("/__rbr2__/character-preview/build");
    const config = readFileSync(VITE_CONFIG, "utf8");
    expect(config).toContain('const ROUTE = "/__rbr2__/";');
    expect(config).toContain("const PREVIEW_BUILD_ROUTE = `${ROUTE}character-preview/build`;");
  });

  it("can load charpipe through the dev server's SSR loader", async () => {
    const pipeline = await charpipe();
    expect(typeof pipeline.buildAsset).toBe("function");
    expect(typeof pipeline.finishAsset).toBe("function");
    expect(typeof pipeline.checkAssetPair).toBe("function");
  }, SLACK_MS);

  it("builds the committed record into a glb and a sidecar that agree", async () => {
    const { characterId, prefab } = roger();
    const slots = Array.isArray(prefab["slots"]) ? prefab["slots"] : [];
    const body = built(
      await buildPreviewAsset(
        JSON.stringify({ assetId: "char.preview_roger", characterId, prefab }),
        charpipe,
      ),
    );

    expect(body.assetId).toBe("char.preview_roger");
    // The four bytes every glTF container starts with, seen through base64 — proof the route handed
    // back the real container rather than something that merely has a `glb` field.
    expect(Buffer.from(body.glb, "base64").subarray(0, 4).toString("latin1")).toBe("glTF");
    expect((body.binder as { assetId?: string }).assetId).toBe("char.preview_roger");
    expect(body.nodes).toBeGreaterThan(0);
    expect(body.triangles).toBeGreaterThan(0);
    expect(body.materials).toBe(slots.length);
    // `render-three` reads this AABB to frame the camera; absent, the panel falls back to a
    // standing-human default, which would be a silent lie about what is on screen.
    expect(body.bounds?.min).toHaveLength(3);
    expect(body.bounds?.max).toHaveLength(3);
  }, SLACK_MS);

  it("refuses an id that could collide with a committed asset", async () => {
    const { characterId, prefab } = roger();
    const answer = await buildPreviewAsset(
      JSON.stringify({ assetId: "char.roger", characterId, prefab }),
      charpipe,
    );
    expect(answer.status).toBe(400);
    expect(problems(answer)).toContain("char.preview_");
  }, SLACK_MS);

  it("refuses an unwearable prefab before loading charpipe", async () => {
    let loaded = false;
    const load = async (): Promise<PreviewCharpipe> => {
      loaded = true;
      return charpipe();
    };
    const answer = await buildPreviewAsset(
      JSON.stringify({
        assetId: "char.preview_empty",
        prefab: { version: 1, tier: "named", rig: "biped_v1", proportions: { heightMetres: 1.75 }, slots: [] },
      }),
      load,
    );
    expect(answer.status).toBe(422);
    expect(problems(answer)).toContain("slots");
    // The cheap gate runs first: a keystroke that empties a slot list must not pay for a pipeline.
    expect(loaded).toBe(false);
  }, SLACK_MS);

  it("answers charpipe's own refusal as a problem, not a stack", async () => {
    // Past the shape gate and into charpipe's, so the panel's problem list is the pipeline's words
    // and not ours: a colour the builder cannot parse is thrown at `builder.ts:270`. A too-small
    // dimension would not do — charpipe clamps those (`Math.max(MIN_DIMENSION_METRES, …)`, :460)
    // rather than refusing them, which is why the gate above checks shape and not measurement.
    const { characterId, prefab } = roger();
    const broken = structuredClone(prefab) as { slots: { color: string }[] };
    const first = broken.slots[0];
    if (first === undefined) throw new Error("the committed record declares no slots");
    first.color = "#zzzzzz";
    const answer = await buildPreviewAsset(
      JSON.stringify({ assetId: "char.preview_broken", characterId, prefab: broken }),
      charpipe,
    );
    expect(answer.status).toBe(422);
    expect(problems(answer)).toContain("color must be #RRGGBB");
  }, SLACK_MS);

  it("says so when charpipe will not load at all", async () => {
    // charpipe mid-edit: the designer must still open, and the panel must say what is wrong rather
    // than hang the request or draw a half model.
    const { characterId, prefab } = roger();
    const answer = await buildPreviewAsset(
      JSON.stringify({ assetId: "char.preview_roger", characterId, prefab }),
      async () => {
        throw new Error("charpipe is mid-edit");
      },
    );
    expect(answer.status).toBe(500);
    expect(problems(answer)).toContain("mid-edit");
  }, SLACK_MS);

  it("rejects a body that is not JSON", async () => {
    const answer = await buildPreviewAsset("{ not json", charpipe);
    expect(answer.status).toBe(400);
    expect(problems(answer)).toContain("not JSON");
  }, SLACK_MS);
});

/**
 * The server as the browser sees it. Only a listening server has a middleware order, and the two
 * `/__rbr2__/` routes are mounted by two different plugins, so "who answers this path" is a question
 * the direct calls above cannot ask.
 */
async function ask(method: "GET" | "POST", path: string, body?: string): Promise<Response> {
  if (server === undefined) throw new Error("the dev server is not up");
  const local = server.resolvedUrls?.local[0];
  if (local === undefined) throw new Error("the dev server did not report a local url");
  return await fetch(new URL(path, local), {
    method,
    body,
    headers: body === undefined ? {} : { "content-type": "application/json" },
  });
}

describe("the same server, over the wire", () => {
  it("builds a real POST and refuses to let it be cached", async () => {
    const { characterId, prefab } = roger();
    const response = await ask(
      "POST",
      PREVIEW_BUILD_ROUTE,
      JSON.stringify({ assetId: "char.preview_roger", characterId, prefab }),
    );
    expect(response.status).toBe(200);
    // A preview is derived state: a cached response would show the previous edit's body.
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { assetId: string; glb: string };
    expect(body.assetId).toBe("char.preview_roger");
    expect(Buffer.from(body.glb, "base64").subarray(0, 4).toString("latin1")).toBe("glTF");
  }, SLACK_MS);

  it("answers a GET with its own 405, not the pack route's shape error", async () => {
    // The pack route owns the `/__rbr2__/` prefix and mounts first. If it claimed this path, the
    // panel would be told to use a path shaped like `/__rbr2__/characters/<file>.json` — a route
    // nobody asked for — and this route's 405 would never be seen.
    const response = await ask("GET", PREVIEW_BUILD_ROUTE);
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
    expect(await response.text()).toContain("accepts POST only");
  }, SLACK_MS);

  it("leaves the pack routes alone", async () => {
    const listing = await ask("GET", "/__rbr2__/characters");
    expect(listing.status).toBe(200);
    const files = (await listing.json()) as { files: string[] };
    expect(files.files).toContain("roger.json");

    // Declining the preview path must not have cost the pack route the rest of its prefix: an
    // off-shape path under it is still the pack route's problem to explain.
    const nonsense = await ask("GET", "/__rbr2__/nonsense");
    expect(nonsense.status).toBe(400);
    expect(await nonsense.text()).toContain("/__rbr2__/characters/");
  }, SLACK_MS);

  it("rejects a body that is not JSON from the socket", async () => {
    const response = await ask("POST", PREVIEW_BUILD_ROUTE, "{ not json");
    expect(response.status).toBe(400);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).toContain("not JSON");
  }, SLACK_MS);
});
