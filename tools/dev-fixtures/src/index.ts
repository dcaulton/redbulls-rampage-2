/**
 * @rbr2/dev-fixtures — dev-only content packs and debug zones.
 *
 * Must never be reachable from a production build. The CI gate
 * `tools/ci/forbid-dev-fixtures.mjs` fails the build if dist/ references it.
 */

export const DEV_FIXTURES_PACKAGE = "@rbr2/dev-fixtures";

export const DEBUG_ZONE_ID = "zone.debug_grid";
