import { defineConfig } from "vitest/config";

/**
 * Unit-test project (ARCH-001).
 *
 * Gate layout comes from 08_AGENT_WORKFLOW.md "CI Gate Layout": every gate runs
 * through a `pnpm` script so the same command works locally and in CI (D-809).
 * Unit tests are pure TypeScript — no browser, no GPU, no WASM — so the
 * environment stays `node` and the suite keeps a sub-60s budget.
 *
 * Integration tests live in the root `test/` directory and run under
 * vitest.integration.config.ts; Playwright specs (none yet) will own `e2e/`.
 */
export default defineConfig({
  test: {
    name: "unit",
    environment: "node",
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/*/src/**/*.test.ts",
      "tools/*/src/**/*.test.ts",
    ],
    exclude: ["**/node_modules/**", "**/dist/**", "test/**", "e2e/**"],
    reporters: ["default", ["junit", { outputfile: "artifacts/vitest-unit/junit.xml" }]],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      reportsDirectory: "coverage/unit",
      // Report on delivered source even before every file has a test, so the
      // number is comparable between PRs instead of fluctuating with imports.
      all: true,
      include: ["packages/*/src/**", "apps/*/src/**", "tools/*/src/**"],
      exclude: ["**/*.test.ts", "**/__tests__/**", "**/*.d.ts"],
    },
  },
});
