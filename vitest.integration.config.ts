import { defineConfig } from "vitest/config";

/**
 * Integration-test project (ARCH-001): cross-package wiring only.
 *
 * Canon (07 "Testing"): integration tests use real cross-package wiring with
 * mock adapters from @rbr2/testing. That rule is enforced structurally here —
 * this project is the only place allowed to import @rbr2/testing, and the
 * eslint config rejects deep imports of another package's internals.
 */
export default defineConfig({
  test: {
    name: "integration",
    environment: "node",
    include: ["test/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**"],
    reporters: ["default", ["junit", { outputfile: "artifacts/vitest-integration/junit.xml" }]],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      reportsDirectory: "coverage/integration",
      all: false,
      include: ["packages/*/src/**", "apps/*/src/**", "tools/*/src/**"],
      exclude: ["**/*.test.ts", "**/__tests__/**", "**/*.d.ts"],
    },
  },
});
