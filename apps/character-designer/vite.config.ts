import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import type * as charpipe from "@rbr2/charpipe";

/**
 * Vite config for the character designer (DSGN-001).
 *
 * Two jobs. The first is the ordinary one: a dev server on its own port so this tool can run
 * beside `pnpm dev` (apps/web keeps 5173/4173 — see `apps/web/vite.config.ts`).
 *
 * The second is the `rbr2PackRoute` plugin, and it exists because of a rule the app is not allowed
 * to work around: `packages/content/json/**` is read-only for this packet ("Save is a browser
 * download, never a write into the pack"), and pulling a record in with an `import` statement would
 * be a deep cross-package import — `@rbr2/content`'s exports map publishes only `.` and
 * `./package.json` (07 "Package boundaries"). So the two things the designer needs from the repo —
 * the character records, and `char.schema.json` to validate them with — are served to it over
 * GET-only, read-only routes. Nothing is copied into the app and nothing is written back, and
 * `pnpm build` never builds this app at all (the root script is `pnpm --filter @rbr2/web build`).
 *
 * The route prefix is restated in `src/io.ts`, the only consumer. It is duplicated as a string, not
 * shared as a module, on purpose: importing `io.ts` from this config would drag `@rbr2/content` and
 * `ajv` into the Vite config's own module graph. `io.test.ts` pins the two copies together.
 */

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CHAR_SCHEMA = join(REPO_ROOT, "packages/content/schemas/char.schema.json");
const CHARACTER_DIR = join(REPO_ROOT, "packages/content/json/characters");

/** `/__rbr2__/char.schema.json`, `/__rbr2__/characters`, `/__rbr2__/characters/<file>.json`. */
const ROUTE = "/__rbr2__/";

/** A character pack file name and nothing else: no `..`, no absolute path, no other directory. */
const SAFE_FILE = /^[a-z0-9_]+\.json$/;

interface PackResponse {
  readonly status: number;
  readonly body: string;
}

/** Character pack file names, sorted — the list order must never depend on the filesystem. */
function characterFiles(): string[] {
  if (!existsSync(CHARACTER_DIR)) return [];
  return readdirSync(CHARACTER_DIR)
    .filter((name) => SAFE_FILE.test(name))
    .sort();
}

const asJson = (status: number, value: unknown): PackResponse => ({
  status,
  body: JSON.stringify(value),
});

/**
 * Decide what one `/__rbr2__/…` path should answer. Pure and exported so `src/io.ts` and its test
 * can hold the client half of the contract in one place; the three routes are the whole surface.
 */
export function readPackRoute(pathname: string): PackResponse {
  if (pathname === `${ROUTE}char.schema.json`) {
    if (!existsSync(CHAR_SCHEMA)) {
      return asJson(404, { error: `char.schema.json not found at ${CHAR_SCHEMA}` });
    }
    return { status: 200, body: readFileSync(CHAR_SCHEMA, "utf8") };
  }

  if (pathname === `${ROUTE}characters`) {
    // A name list, not the records: the app fetches one file per pick, so a fifty-character pack
    // still costs one small request on load.
    return asJson(200, { files: characterFiles() });
  }

  const prefix = `${ROUTE}characters/`;
  const file = pathname.startsWith(prefix) ? pathname.slice(prefix.length) : "";
  if (!SAFE_FILE.test(file)) {
    return asJson(400, { error: `expected a path shaped like ${prefix}<file>.json` });
  }
  const target = join(CHARACTER_DIR, file);
  if (!existsSync(target)) return asJson(404, { error: `${file} is not in the character pack dir` });
  return { status: 200, body: readFileSync(target, "utf8") };
}

/** GET-only, read-only: the middleware has no branch that writes, and the routes are three. */
function packRouteMiddleware(req: IncomingMessage, res: ServerResponse, next: () => void): void {
  const pathname = (req.url ?? "").split("?")[0] ?? "";
  if (!pathname.startsWith(ROUTE) || (req.method ?? "GET") !== "GET") return next();
  // It owns the prefix, but not everything under it: `character-preview/` is the POST route below.
  // Handing that path to `readPackRoute` would answer a GET with "expected a path shaped like
  // /__rbr2__/characters/<file>.json", which describes no route the designer ever asked for, and the
  // build route's own 405 would never be seen.
  if (pathname.startsWith(`${ROUTE}character-preview/`)) return next();
  const answer = readPackRoute(pathname);
  res.writeHead(answer.status, {
    "content-type": "application/json; charset=utf-8",
    // The pack is edited with a text editor while this tool is open: never serve a stale record.
    "cache-control": "no-store",
  });
  res.end(answer.body);
}

/** Serves the read-only pack routes under `vite dev` and `vite preview`. */
export function rbr2PackRoute(): Plugin {
  return {
    name: "rbr2-pack-route",
    configureServer(server) {
      server.middlewares.use(packRouteMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(packRouteMiddleware);
    },
  };
}

// ---------------------------------------------------------------------------
// DSGN-002: the live-preview build route
// ---------------------------------------------------------------------------

/**
 * `POST /__rbr2__/character-preview/build`, asked for by `src/preview.ts`.
 *
 * Why a route rather than an import: `@rbr2/charpipe` is a Node package. Its CLI runs under
 * `node --experimental-strip-types` (tools/charpipe/package.json:15) and its modules are written
 * against the filesystem, so bundling it into the designer would mean shimming `node:fs` or
 * maintaining a second copy of the pipeline — the exact thing DSGN-002 forbids. So the pipeline
 * runs where it already runs, in the dev server, on request, and the answer comes back as JSON.
 *
 * Nothing is written to disk. `finishAsset` builds the `.glb` bytes and the sidecar text in memory
 * and only *derives* the paths it could have written them to (cli.ts:249), which is what lets the
 * preview show the real artefact without a dev-tool ever writing into `packages/content/json`
 * ("Save is a browser download, never a write into the pack"). `PREVIEW_OUT_ROOT` is passed to that
 * path arithmetic and is never created.
 */
const PREVIEW_BUILD_ROUTE = `${ROUTE}character-preview/build`;

/**
 * The only asset ids this route will build. `previewAssetId` (src/preview.ts) generates them, and
 * the gate here is what makes "a preview asset can never collide with a committed `char.*` asset"
 * true of the server as well as of the client that asks nicely.
 */
const PREVIEW_ASSET = /^char\.preview_[a-z0-9._-]+$/;

/** A prefab is a few kilobytes. A body bigger than this is not a prefab and will not be read. */
const MAX_PREVIEW_BODY_BYTES = 512 * 1024;

/**
 * The pipeline package, spelled once. `ssr.noExternal` and the SSR loader below have to agree on this
 * string: if they drift, Vite quietly treats charpipe as external, hands it to Node, and Node cannot
 * read the package's exports map (it points at `./src/index.ts`) — which reads as a broken designer.
 */
const CHARPIPE_MODULE = "@rbr2/charpipe";

/** Never created, never written: `finishAsset` only formats path strings out of it. */
const PREVIEW_OUT_ROOT = join(REPO_ROOT, "node_modules/.character-preview");

/**
 * The slice of charpipe this route needs.
 *
 * It is loaded through `server.ssrLoadModule`, not `import()`, and that is not a stylistic choice:
 * charpipe's barrel (`tools/charpipe/src/index.ts:14`) re-exports `./geometry.js`, `./builder.js`
 * and friends, and Node's ESM resolver will not map a `.js` specifier onto the `.ts` file behind it
 * — `import("@rbr2/charpipe")` from the dev server dies with `ERR_MODULE_NOT_FOUND` on
 * `src/geometry.js`, which is verified by `dev-route.test.ts`. Vite's SSR loader does that mapping
 * (it has to, to bundle a TS-first repo), and `ssr.noExternal` below is what stops it from handing
 * the package back to Node. A type-only namespace import is still how the shape is described: it
 * costs no runtime import.
 */
export type PreviewCharpipe = Pick<
  typeof charpipe,
  "buildAsset" | "finishAsset" | "checkAssetPair"
>;

export interface PreviewBuilt {
  readonly assetId: string;
  /** base64 of the `.glb`, byte-identical to what `rbr2-charpipe` would write. */
  readonly glb: string;
  /** The v1 binder sidecar, parsed — `render-three`'s `parseCharacterBinder` wants an object. */
  readonly binder: unknown;
  /** The body AABB, taken from that sidecar. Absent only if a build reported no bounds. */
  readonly bounds?: { readonly min: [number, number, number]; readonly max: [number, number, number] };
  readonly nodes: number;
  readonly triangles: number;
  readonly materials: number;
}

/**
 * The two arms are discriminated on purpose: with `status: number` on the refusal arm, `200` would be
 * a member of both, and the narrowing helpers in `dev-route.test.ts` could not tell a build from a
 * refusal without a cast. These three codes are the whole table below.
 */
export type PreviewAnswer =
  | { readonly status: 200; readonly body: PreviewBuilt }
  | {
      readonly status: 400 | 422 | 500;
      readonly body: { readonly error: string; readonly problems?: readonly string[] };
    };

/** One line for the panel. Node and charpipe both throw Errors; nothing here wants a stack. */
function reasonOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/** Read a request body with a ceiling on it. Resolves with text; rejects with a readable reason. */
function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer | string) => {
      const bytes = typeof chunk === "string" ? Buffer.from(chunk, "utf8") : chunk;
      size += bytes.length;
      if (size > limit) {
        req.destroy();
        reject(new Error(`body is over ${String(limit)} bytes`));
        return;
      }
      chunks.push(bytes);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * The shallow checks, and only these. `char.schema.json` is the client's job — it validates on
 * every keystroke with the same ajv the save path uses. Past that, `buildAsset` is the authority and
 * it throws: an undeclared slot, a colour that is not `#RRGGBB` (`tools/charpipe/src/builder.ts:270`).
 * It *clamps* undersized dimensions rather than refusing them (`:460`), which is why nothing here
 * measures anything — a gate that disagreed with the pipeline's clamps would be a second opinion
 * nobody asked for. Its message becomes a line under the canvas instead of a stack trace.
 */
function prefabShaped(prefab: unknown): string[] {
  const problems: string[] = [];
  if (typeof prefab !== "object" || prefab === null || Array.isArray(prefab)) {
    return ["the request carries no prefab object"];
  }
  const record = prefab as Record<string, unknown>;
  const proportions = record["proportions"];
  if (typeof proportions !== "object" || proportions === null) {
    problems.push("`proportions` is missing");
  } else if (typeof (proportions as Record<string, unknown>)["heightMetres"] !== "number") {
    problems.push("`proportions.heightMetres` is not a number");
  }
  const slots = record["slots"];
  if (!Array.isArray(slots) || slots.length === 0) problems.push("`slots` is missing or empty");
  return problems;
}

/**
 * The built body's AABB, read out of the sidecar rather than measured a second time.
 *
 * charpipe writes `bounds` into every binder (binder.ts:62) and `render-three` reads the same
 * numbers back when it builds the asset, so framing the camera on them keeps the panel's view
 * honest about the bytes it was handed. Read rather than trusted: a sidecar without them sends
 * `frameFor` to its standing-human default instead of reading `undefined[0]`.
 */
function sidecarBounds(
  binder: unknown,
): { readonly min: [number, number, number]; readonly max: [number, number, number] } | undefined {
  const read = (value: unknown): [number, number, number] | undefined =>
    Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === "number")
      ? [value[0] as number, value[1] as number, value[2] as number]
      : undefined;
  const raw = (binder as { bounds?: { min?: unknown; max?: unknown } } | null | undefined)?.bounds;
  const min = read(raw?.min);
  const max = read(raw?.max);
  return min === undefined || max === undefined ? undefined : { min, max };
}

/** Run the pipeline once. Everything it can refuse is returned, not thrown. */
export async function buildPreviewAsset(
  body: string,
  loadCharpipe: () => Promise<PreviewCharpipe>,
): Promise<PreviewAnswer> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body) as unknown;
  } catch {
    return { status: 400, body: { error: "the request body is not JSON" } };
  }
  const request = (parsed ?? {}) as Record<string, unknown>;
  const assetId = request["assetId"];
  if (typeof assetId !== "string" || !PREVIEW_ASSET.test(assetId)) {
    return { status: 400, body: { error: "assetId must be a preview asset id, shaped `char.preview_*`" } };
  }
  const problems = prefabShaped(request["prefab"]);
  if (problems.length > 0) {
    return { status: 422, body: { error: `${assetId} is not a buildable prefab`, problems } };
  }

  // Loaded per request rather than at config time: the designer's page must still open when
  // charpipe is mid-edit and will not load, and a config that imports it statically would take
  // `vite dev` down with it. Failure is an answer, not a stack trace.
  const prefab = request["prefab"] as Record<string, unknown>;
  let charpipe: PreviewCharpipe;
  try {
    charpipe = await loadCharpipe();
  } catch (cause) {
    return {
      status: 500,
      body: { error: `@rbr2/charpipe did not load: ${reasonOf(cause)}`, problems: [reasonOf(cause)] },
    };
  }
  // `ssrLoadModule` is untyped, so the only thing between a renamed charpipe export and a
  // `TypeError: charpipe.finishAsset is not a function` is this check — and a renamed export is a
  // broken toolchain, not a bad prefab, so it has to say so rather than answer 422.
  const missing = (["buildAsset", "finishAsset", "checkAssetPair"] as const).filter(
    (name) => typeof charpipe[name] !== "function",
  );
  if (missing.length > 0) {
    return {
      status: 500,
      body: { error: `@rbr2/charpipe loaded without ${missing.join(" and ")}`, problems: missing },
    };
  }
  let output: ReturnType<PreviewCharpipe["finishAsset"]>;
  try {
    output = charpipe.finishAsset(
      charpipe.buildAsset({
        assetId,
        // The pair of names this would have used on disk is never written. The id still has to be
        // the preview's own, because `parseCharacterBinder` refuses an asset whose sidecar
        // disagrees about which asset it describes.
        fileBase: assetId.replace(/^char\./, ""),
        sourceRecords: [typeof request["characterId"] === "string" ? request["characterId"] : assetId],
        prefab: prefab as unknown as Parameters<PreviewCharpipe["buildAsset"]>[0]["prefab"],
      }),
      PREVIEW_OUT_ROOT,
    );
  } catch (cause) {
    return {
      status: 422,
      body: {
        error: "charpipe refused this prefab",
        problems: [reasonOf(cause)],
      },
    };
  }

  // The pipeline's own agreement check: it re-reads the container it just emitted and holds the
  // sidecar against it. A refusal here is a bug in the pipeline rather than in the prefab, and it
  // belongs on the panel rather than behind a half-drawn model.
  const issues = charpipe.checkAssetPair(output).map((issue) => issue.message);
  if (issues.length > 0) {
    return { status: 500, body: { error: "the built model and its sidecar disagree", problems: issues } };
  }

  const slots = prefab["slots"];
  const binder = JSON.parse(output.binder) as unknown;
  const bounds = sidecarBounds(binder);
  return {
    status: 200,
    body: {
      assetId,
      glb: Buffer.from(output.glb).toString("base64"),
      binder,
      // The sidecar's AABB, which is what `render-three` reads for the same asset — framing on it
      // keeps the camera honest about what is on screen. Absent means `frameFor` falls back to its
      // standing-human default rather than reading `undefined[0]`.
      ...(bounds === undefined ? {} : { bounds }),
      nodes: output.nodes,
      triangles: output.triangles,
      materials: Array.isArray(slots) ? slots.length : 0,
    },
  };
}

function previewBuildMiddleware(loadCharpipe: () => Promise<PreviewCharpipe>) {
  return (req: IncomingMessage, res: ServerResponse, next: () => void): void => {
    const pathname = (req.url ?? "").split("?")[0] ?? "";
    if (pathname !== PREVIEW_BUILD_ROUTE) return next();
    if ((req.method ?? "GET") !== "POST") {
      res.writeHead(405, { "content-type": "application/json; charset=utf-8", allow: "POST" });
      res.end(JSON.stringify({ error: `${PREVIEW_BUILD_ROUTE} accepts POST only` }));
      return;
    }
    void readBody(req, MAX_PREVIEW_BODY_BYTES)
      .then((body) => buildPreviewAsset(body, loadCharpipe))
      .catch(
        (cause: unknown): PreviewAnswer => ({
          status: 400,
          body: { error: reasonOf(cause) },
        }),
      )
      .then((answer) => {
        res.writeHead(answer.status, {
          "content-type": "application/json; charset=utf-8",
          // A preview is derived state: caching it would show last edit's body after this one.
          "cache-control": "no-store",
        });
        res.end(JSON.stringify(answer.body));
      });
  };
}

/** The dev-only build route. `vite dev` only — a production build has no server to add it to. */
export function rbr2CharacterPreviewBuild(): Plugin {
  return {
    name: "rbr2-character-preview-build",
    configureServer(server) {
      server.middlewares.use(
        previewBuildMiddleware(() => server.ssrLoadModule(CHARPIPE_MODULE) as Promise<PreviewCharpipe>),
      );
    },
  };
}

export default defineConfig({
  root: ".",
  plugins: [rbr2PackRoute(), rbr2CharacterPreviewBuild()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2023",
    sourcemap: true,
  },
  server: {
    port: 5174,
    strictPort: false,
  },
  // Only the preview route loads anything through Vite's SSR pipeline, and it needs this one
  // package processed by Vite rather than handed to Node — see `PreviewCharpipe`.
  ssr: {
    noExternal: [CHARPIPE_MODULE],
  },
  preview: {
    port: 4174,
  },
});
