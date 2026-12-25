// ESLint flat config — ARCH-001.
//
// Beyond normal code hygiene, this file is the enforcement point for the
// package-boundary rules in docs/context/07_TECH_ARCHITECTURE.md
// ("Dependency rule", "Package boundaries", "Forbidden patterns") and the
// ownership rules in 08_AGENT_WORKFLOW.md (D-811/D-813: packages/shared is
// Architecture-owned; nothing may work around a missing interface).
//
// Layer rules, from the most isolated outward:
//   packages/shared    no @rbr2/* imports at all (leaf contract package)
//   packages/**        @rbr2/shared only — so game-core cannot reach Three.js
//                      or Rapier internals even by accident
//   tools/**           @rbr2/shared only
//   apps/web/src       @rbr2/shared plus the ADMITTED_ROOT_EXPORTS below (the
//                      concrete adapters the composition root is allowed to
//                      name); test dirs additionally @rbr2/testing
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";

const SHARED_ONLY = {
  patterns: [
    {
      // `no-restricted-imports` has no `allow` key (flat-config schema rejects the
      // whole rule config, so lint dies before linting). Exclusions are `!`-prefixed
      // entries inside `group`, matched ignore-style where `*` never crosses `/`.
      // `@rbr2/*/*` is listed because `@rbr2/*` alone would not match a deep import
      // like `@rbr2/game-core/src/ internals` — reaching past the root export is
      // precisely the boundary break this rule exists to catch.
      group: ["@rbr2/*", "@rbr2/*/*", "!@rbr2/shared"],
      message:
        "Package boundary violation (07 'Dependency rule'): only @rbr2/shared may be imported here. Missing interface? File a change request — do not reach into another package.",
    },
    {
      group: ["**/packages/**", "**/apps/**", "**/tools/**"],
      message:
        "Cross-package relative import is forbidden (07 'Package boundaries'). Import through the @rbr2/<name> root export.",
    },
  ],
};

const NO_TESTING_IMPORT = {
  patterns: [
    {
      group: ["@rbr2/testing"],
      message:
        "@rbr2/testing must never be imported by production code (07: the testing package is dev/test only and must not ship).",
    },
  ],
};

/*
 * Root exports beyond @rbr2/shared that apps/web — and the tests that drive it —
 * are allowed to *name*. Each entry is a grant with a packet behind it:
 * `@rbr2/physics-rapier` from GRND-001b (the shell builds the Rapier world),
 * `@rbr2/game-core` from CORE-001b (the shell consumes the fixed loop, the event
 * bus, the heat system, the save adapter and the debug-overlay formatter — the
 * things ARCH-001 left as placeholders here), and `@rbr2/render-three` from
 * RNDR-001b (the shell mounts the Three.js adapter and retires ARCH-001's
 * PlaceholderRenderer — 07 "apps/web wires together: renderer backend selection"), and
 * `@rbr2/ui` from UI-001 (07 "Boot sequence" step 3 "UI mount": the shell mounts the HUD into
 * `#ui-root` and hands it nothing but the bus — the HUD imports no game system, and no game
 * system imports it), and `@rbr2/cutscene` from CUT-001 (07 "Cutscenes": the cutscene runtime is a
 * leaf engine package, but the shell is the one that constructs the manager, gates the simulation
 * systems with `createSimulationGate`, and drives `advance()` from the frame callback — the same
 * composition-root job it already does for the loop and the HUD), and `@rbr2/content` from CUT-001 (the
 * shell is what hands the shipped cutscene records to the runtime — `main.ts` passes `SHIPPED_CUTSCENES`
 * to `boot()`. Naming the data package here pulls JSON and nothing else: `@rbr2/content` is declared
 * behaviour-free in its own header, so the schema validator cannot ride into the browser with it).
 *
 * `@rbr2/input` joins the list from INP-001: 07 "Boot sequence" step 2 is the input stage, and
 * `packages/shared/src/input.ts` hands listener lifecycle to `apps/web` ("Attach/detach DOM listeners"), so
 * the shell is the only thing that may construct the adapter, attach it, drive `beginTick()` from the fixed
 * loop and detach it. Naming its root export pulls the adapter and the binding table and nothing else — the
 * browser seam (`packages/input/src/event-source.ts`) is not exported, so a listener spec or an `Event`
 * factory cannot leak into the shell and be driven by hand.
 *
 * `@rbr2/audio` joins the list from AUD-001: 07 "Boot sequence" step 2 is "input mapping + audio unlock", and
 * `packages/shared/src/audio.ts` puts the whole autoplay problem in the shell's lap — `unlock()` "Must be called
 * from a user gesture (browser autoplay policy)", which is a DOM listener, which is a composition-root job. The
 * shell constructs the adapter inertly, hands it to the gesture gate, and disposes it; nothing else may. Naming
 * the root export pulls the adapter, the bus table and the URL rule — the WebAudio node shapes are structural
 * types, and every browser global in the package is read at call time rather than at import, so this grant adds
 * no path for a DOM global to reach the shell's module scope.
 *
 * The `!` exemptions match the bare package name only, so a deep import such as
 * `@rbr2/game-core/src/core/heat` is still caught by the deep-pattern entry
 * (`@rbr2/` plus two wildcards), and vendor internals (`@dimforge/rapier3d-compat`,
 * `three`) stay reachable only from the package that owns them.
 */
const ADMITTED_ROOT_EXPORTS = [
  "!@rbr2/physics-rapier",
  "!@rbr2/game-core",
  "!@rbr2/cutscene",
  "!@rbr2/content",
  "!@rbr2/render-three",
  "!@rbr2/ui",
  "!@rbr2/input",
  "!@rbr2/audio",
];

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/coverage/**",
      "**/artifacts/**",
      "**/.vite/**",
      "**/playwright-report/**",
      "**/test-results/**",
    ],
  },

  eslint.configs.recommended,
  ...tseslint.configs.recommended,

  {
    // Everything that is code in this repo.
    files: ["**/*.{ts,mts,cts,js,mjs,cjs}"],
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "no-console": ["error", { allow: ["warn", "error"] }],
      eqeqeq: ["error", "always"],
    },
  },

  {
    // Contract package: a leaf. It must keep importing nothing, so that every
    // other package can depend on it without cycles.
    files: ["packages/shared/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@rbr2/*"],
              message:
                "@rbr2/shared must stay dependency-free (07 'Contract package': imports nothing).",
            },
            SHARED_ONLY.patterns[1],
          ],
        },
      ],
    },
  },

  {
    files: ["packages/*/src/**/*.ts"],
    rules: { "no-restricted-imports": ["error", SHARED_ONLY] },
  },

  {
    // Dev tooling: contract types only, never package internals.
    files: ["tools/*/src/**/*.ts"],
    rules: { "no-restricted-imports": ["error", SHARED_ONLY] },
  },

  {
    // CI helper scripts (skip-gate.mjs and friends): emitting the skip/audit
    // report to stdout is their whole purpose, so console is the interface here,
    // not a debug leftover. The validator CLIs stay under the normal rule because
    // they write reports through process.stdout.write deliberately.
    files: ["tools/**/*.mjs"],
    rules: { "no-console": "off" },
  },

  {
    // Composition root. It is the one place allowed to *name* a concrete adapter
    // (07: "apps/web wires together: renderer backend selection, audio
    // user-gesture gate, save adapter selection"), so the ADMITTED_ROOT_EXPORTS
    // list grants the ROOT EXPORT of each adapter package here — physics-rapier
    // from GRND-001b, game-core from CORE-001b. Vendor internals stay out of
    // reach: `@dimforge/rapier3d-compat` remains importable only from
    // packages/physics-rapier, and deep `@rbr2/<name>/...` imports are still
    // caught by the `@rbr2/*/*` pattern. Test doubles stay banned below.
    files: ["apps/web/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              ...SHARED_ONLY.patterns[0],
              group: [...SHARED_ONLY.patterns[0].group, ...ADMITTED_ROOT_EXPORTS],
              message:
                "Composition-root boundary (07 'Dependency rule'): apps/web may import @rbr2/shared and the root export of an admitted adapter package. Vendor internals, deep package imports, and test doubles stay forbidden.",
            },
            SHARED_ONLY.patterns[1],
            ...NO_TESTING_IMPORT.patterns,
          ],
        },
      ],
    },
  },

  {
    files: ["apps/**/*.{test,spec}.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              // `@rbr2/game-core` joins this list for CORE-001b: `boot.test.ts`
              // asserts the shell really installed game-core's bus and its loop,
              // which is an `instanceof` / `systemCount()` assertion, not a
              // behavioural guess. `@rbr2/ui` joins it for UI-001 for the same
              // reason: the boot test asserts a HUD really mounted, took events off
              // the bus and detached on dispose. Root export only — internals stay
              // banned (07:320).
              group: ["@rbr2/*", "@rbr2/*/*", "!@rbr2/shared", "!@rbr2/testing", "!@rbr2/game-core", "!@rbr2/ui"],
              message:
                "Tests may import @rbr2/shared, @rbr2/testing, @rbr2/game-core and @rbr2/ui only; deep-importing another package's internals hides real boundary breakage.",
            },
          ],
        },
      ],
    },
  },

  {
    files: ["test/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              // Same reason as above: the integration project's job (07 "Testing")
              // is asserting that real cross-package wiring is wired, so it names
              // the package under test — here the real save adapter, the real heat
              // system, (UI-001) the real `mountHud`, and (CUT-001) the real
              // `CutsceneManager` + `createSimulationGate`: the pause acceptance is about
              // those two meeting, and a double stub of both would prove nothing.
              // `@rbr2/content` joins it for CUT-001 because the timeline under test is the *shipped
              // record*: `packages/cutscene` may not import the pack (07 "Dependency rule"), so the
              // content-JSON-to-parser seam is only visible from this project.
              //
              // `@rbr2/input` joins it for INP-001 for a sharper reason than convenience: the packet's parity
              // gate has to drive the same sequence through `KeyboardMouseInput` and through `MockInput` in
              // one file, `@rbr2/testing` is importable *only* from this project, and `packages/input/src/**`
              // may import only `@rbr2/shared`. Nowhere else can both sides be named, so the parity assertion
              // lives here and the adapter's own behaviour stays in `packages/input`.
              group: [
                "@rbr2/*",
                "@rbr2/*/*",
                "!@rbr2/shared",
                "!@rbr2/testing",
                "!@rbr2/game-core",
                "!@rbr2/cutscene",
                "!@rbr2/content",
                "!@rbr2/ui",
                "!@rbr2/input",
              ],
              message:
                "Root integration tests import @rbr2/shared, @rbr2/testing, @rbr2/game-core, @rbr2/cutscene, @rbr2/content, @rbr2/ui and @rbr2/input by name; app internals are the one allowed relative exception (apps/web is a bin, not a library).",
            },
            {
              group: ["**/packages/**", "**/tools/**"],
              message:
                "Do not deep-import package internals from root tests — use the @rbr2/<name> root export.",
            },
          ],
        },
      ],
    },
  },

  {
    files: ["tools/ci/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: { process: "readonly", console: "readonly" },
    },
  },
);
