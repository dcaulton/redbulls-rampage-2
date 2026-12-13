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
//   apps/web/src       @rbr2/shared only; test dirs additionally @rbr2/testing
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
    // user-gesture gate, save adapter selection"), so GRND-001b admits the ROOT
    // EXPORT of @rbr2/physics-rapier here. Vendor internals stay out of reach:
    // `@dimforge/rapier3d-compat` remains importable only from
    // packages/physics-rapier, and deep `@rbr2/physics-rapier/...` imports are
    // still caught by the `@rbr2/*/*` pattern. Test doubles stay banned below.
    files: ["apps/web/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              ...SHARED_ONLY.patterns[0],
              group: [...SHARED_ONLY.patterns[0].group, "!@rbr2/physics-rapier"],
              message:
                "Composition-root boundary (07 'Dependency rule'): apps/web may import @rbr2/shared and the root export of a concrete adapter package. Vendor internals, deep package imports, and test doubles stay forbidden.",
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
              group: ["@rbr2/*", "@rbr2/*/*", "!@rbr2/shared", "!@rbr2/testing"],
              message:
                "Tests may import @rbr2/shared and @rbr2/testing only; deep-importing another package's internals hides real boundary breakage.",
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
              group: ["@rbr2/*", "@rbr2/*/*", "!@rbr2/shared", "!@rbr2/testing"],
              message:
                "Root integration tests import @rbr2/shared and @rbr2/testing by name; app internals are the one allowed relative exception (apps/web is a bin, not a library).",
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
