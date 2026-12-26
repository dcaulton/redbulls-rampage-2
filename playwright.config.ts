import { defineConfig } from "@playwright/test";

/**
 * SMOKE-001 — the browser smoke gate (08:446 "Playwright smoke passes on WebGL2 fallback").
 *
 * Two decisions in this file are load-bearing and both came out of running it:
 *
 * 1. **The browser is the host's Chrome, not a Playwright download.** This workspace has no
 *    browser binaries (`pnpm exec playwright install` was never run here and the download host is
 *    not reachable from every machine that runs these gates). Google Chrome on the developer box
 *    and Google Chrome on `ubuntu-latest` are both real Chrome, so `channel` names the installed
 *    one and the gate has nothing to fetch. `RBR2_E2E_CHANNEL=` (empty) falls back to whatever
 *    Chromium Playwright itself owns, and `tools/ci/README.md#e2e` carries the one-line install.
 *
 * 2. **Software GL is required, not optional.** There is no GPU here or on a CI runner, and
 *    `?renderer=webgl2` (apps/web/src/dev-flags.ts) is an *authoritative* request: boot refuses to
 *    substitute another backend and shows the 07:399 error screen. So the flags below exist to give
 *    Chrome a WebGL2 context via SwiftShader — and if they ever stop working, the smoke goes red on
 *    "no WebGL2", which is the answer the gate exists to give. Chrome M137+ disables SwiftShader
 *    for web content unless `--enable-unsafe-swiftshader` says otherwise; without it the app boots
 *    to a fatal screen and the gate would be measuring nothing.
 *
 * The server is `vite preview` over `apps/web/dist` — the built artifact, not the dev server. A
 * smoke test that only ever passes unbundled would miss exactly the class of failure this gate is
 * for (WASM inlining, chunk loading, minified property access on `__rbr2__`). The designer app is the
 * one exception, and the second `webServer` entry below carries the reason it has to be `vite dev`.
 */

const PORT = Number(process.env.RBR2_E2E_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const CHANNEL = process.env.RBR2_E2E_CHANNEL ?? "chrome";

/**
 * The designer's own port (DSGN-003, D-766).
 *
 * 4174 is `apps/character-designer/vite.config.ts`'s `preview.port`, which this gate does **not** use —
 * see the second `webServer` entry for why the designer is driven from `vite dev`. Its dev server's own
 * default is 5174, so the gate is the only thing that wants 4174 and a developer running
 * `pnpm --filter @rbr2/character-designer dev` beside it is never fighting for the port.
 */
const DESIGNER_PORT = Number(process.env.RBR2_E2E_DESIGNER_PORT ?? 4174);
/** What `e2e/designer-smoke.spec.ts` pins as its own `baseURL`, since `use.baseURL` above is the game's. */
export const DESIGNER_URL = `http://127.0.0.1:${DESIGNER_PORT}`;

const CHROME_ARGS = [
  // Containers and CI runners have no user-namespace sandbox for Chrome's setuid helper.
  "--no-sandbox",
  // /dev/shm is 64 MB on a CI runner; Rapier's WASM heap and the GL context both want more.
  "--disable-dev-shm-usage",
  // WebGL2 through ANGLE's software backend — see note 2 above.
  "--use-gl=angle",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  "--ignore-gpu-blocklist",
];

export default defineConfig({
  testDir: "./e2e",
  outputDir: "artifacts/playwright",
  // Boot is WASM + GL + a content pack over a preview server. 90s is generous once, so a slow
  // machine is never the reason a developer doubts the result.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // One worker: every spec boots the whole app in a real browser, and the debug-overlay tick
  // assertions are timing assertions. Two browsers on one CPU makes them lie.
  fullyParallel: false,
  workers: 1,
  // No retries. A flaky smoke gate is worse than a red one, because red gets read.
  retries: 0,
  reporter: [
    ["list"],
    ["junit", { outputFile: "artifacts/playwright/junit.xml" }],
    ["html", { outputFolder: "artifacts/playwright-report", open: "never" }],
  ],

  use: {
    baseURL: BASE_URL,
    headless: true,
    viewport: { width: 1280, height: 720 },
    ...(CHANNEL === "" ? {} : { channel: CHANNEL }),
    screenshot: "only-on-failure",
    // Video stays off deliberately. Playwright renders video with its own ffmpeg binary, which is a
    // download — and a workspace that names the host's Chrome precisely so that it needs no
    // downloads (note 1 above) cannot assume one, least of all on a CI runner that has to install it
    // too. A trace records the same timeline and more (DOM, network, console, per-action) with no
    // extra binary. For a one-off investigation: `pnpm exec playwright install ffmpeg`, flip this to
    // "retain-on-failure", and add the same install step to ci.yml or CI goes red.
    video: "off",
    trace: "retain-on-failure",
    launchOptions: { args: CHROME_ARGS },
  },

  webServer: [
    {
      // `exec vite preview` rather than the `preview` script with `--` in front of the flags: pnpm
      // forwards trailing arguments on its own, and once `--` reaches vite's CLI the flags stop being
      // flags — the server then comes up on vite's default `localhost` bind, Playwright's URL probe
      // never succeeds, and the gate hangs instead of failing. This form is the one that actually
      // binds 127.0.0.1, which is what BASE_URL above points at.
      command: `pnpm --filter @rbr2/web exec vite preview --port ${PORT} --strictPort --host 127.0.0.1`,
      url: BASE_URL,
      // Reuse only off CI: locally it makes the loop fast; in CI a reused server would mean the gate
      // tested whatever build happened to be sitting there.
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      // DSGN-003's designer gate, and the one place this config does not want a built artifact.
      //
      // `vite dev`, not `vite preview`: the page paints by POSTing its prefab to
      // `/__rbr2__/character-preview/build` (DSGN-002), and that route loads charpipe through the dev
      // server's `ssrLoadModule` inside `configureServer` — Vite 6's `PreviewServer` has no
      // `ssrLoadModule`, so a preview build serves the page without the route that fills it and the
      // gate would assert `binder failed` no matter how healthy the app is. The designer is dev-only
      // (07:25: `pnpm build` never builds this app), and ALIVE-6's witness opens `pnpm dev` too, so the
      // gate drives the same server a human does.
      command: `pnpm --filter @rbr2/character-designer exec vite dev --port ${DESIGNER_PORT} --strictPort --host 127.0.0.1`,
      url: DESIGNER_URL,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: "ignore",
      stderr: "pipe",
    },
  ],
});
