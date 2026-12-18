# `apps/web` — the game shell

`@rbr2/web` is the **composition root**. It is the only package that is allowed to know that concrete
adapters exist, and in practice it is one long constructor function followed by a loop. Everything a
player sees on screen is assembled here, from interfaces defined elsewhere.

- Runs it: [`pnpm dev` / `pnpm preview`](../../docs/RUNNING.md)
- What actually appears: [docs/STATE_OF_THE_GAME.md](../../docs/STATE_OF_THE_GAME.md)
- Structure and the two loops: [docs/ARCHITECTURE.md](../../docs/ARCHITECTURE.md)

## Files

| File | Lines | Role |
| --- | --- | --- |
| `src/boot.ts` | 751 | `boot(deps)`: builds bus → save → heat → HUD → capability detect → renderer → cutscene manager → physics → gated systems, then returns a `GameHandle` whose `start()` owns the fixed loop and the per-frame render callback. Every dependency is overridable — this file *is* the test surface |
| `src/main.ts` | 188 | The only file that touches `document`/`location`: grabs `#game-canvas` / `#ui-root` / `#debug-root` / `#boot-status`, parses URL flags, calls `boot()`, renders the fatal screen on failure |
| `src/capability.ts` | 135 | `detectRenderer`: probes WebGPU/WebGL2, decides the backend, produces the diagnostics list the error screen prints. A `?renderer=` request is authoritative — it refuses to substitute |
| `src/boot-quality.ts` | 75 | Chooses and persists the quality tier; `?quality=auto` ignores the remembered preference |
| `src/renderer-setup.ts` | 133 | `playerRenderEntity()` and the physics system adapter — the shim that turns a `PhysicsBinding` transform into a render descriptor each tick |
| `src/dev-flags.ts` | 158 | Pure parse of `?renderer=` (alias `?backend=`), `?quality=`, `?debug=`. An unparseable value produces a printed note, never a silent behaviour change |
| `src/fatal-screen.ts` | 52 | Fills `#error-screen` / `#error-detail` / `#error-diags` when boot throws |
| `src/boot.test.ts` | 1,339 | The whole boot contract, in `node`, against fake adapters |
| `src/fatal-screen.test.ts` | 64 | Error-screen rendering |
| `index.html` | 43 | The DOM the app owns: `#app-root`, `#game-canvas`, `#ui-root`, `#debug-root`, `#stub-notice`, `#boot-screen`, `#error-screen` |

Dependencies: `@rbr2/{shared,game-core,physics-rapier,render-three,ui,cutscene,content}` — the admitted
adapter list, enforced by [eslint.config.js](../../eslint.config.js).

## URL flags

| Flag | Values | Effect |
| --- | --- | --- |
| `?renderer=` | `webgpu`, `webgl2`, `auto` | Forces a backend. If the machine cannot provide it, boot **fails loudly** on the error screen rather than quietly booting the other one |
| `?backend=` | same | Legacy spelling (ARCH-001); `?renderer=` wins if both are present, and the disagreement is noted |
| `?quality=` | `high`, `medium`, `low`, `auto` | Requests a tier and remembers it; `auto` = decide from detection and ignore the save |
| `?debug=` | `0` / `1` | Default for the debug overlay panel — a saved `settings.showDebugOverlay` still wins |

A mistyped value never changes behaviour silently: it falls back to "not requested" and prints a note in
the boot log.

## Vite notes

[apps/web/vite.config.ts](vite.config.ts) sets `publicDir: "public"` (that directory has no files in it
today), `assetsInlineLimit: 0`, and no `publicDir` pointing at the repo's `assets/` — which is precisely
why the committed character `.glb` files are unreachable from this app. Fixing that is a one-line config
change plus a loader, and it is the first character-runtime step in
[docs/STATE_OF_THE_GAME.md](../../docs/STATE_OF_THE_GAME.md).

`pnpm build` runs `tsc --noEmit -p tsconfig.json && vite build`, so a type error fails the build before
Vite ever bundles.

## What is *not* here

No input handling, no content-pack loading into the world, no score/authority/prank producers, no audio,
no character-model loading. Those are not oversights to apologise for in code comments — each one is
listed with its owning package in
[docs/STATE_OF_THE_GAME.md](../../docs/STATE_OF_THE_GAME.md) and in
[PACKETS.md "Debt carried forward"](../../PACKETS.md), and they are the Wave 3 work list.
