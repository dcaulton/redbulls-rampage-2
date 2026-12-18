import { existsSync, readdirSync, readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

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

export default defineConfig({
  root: ".",
  plugins: [rbr2PackRoute()],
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
  preview: {
    port: 4174,
  },
});
