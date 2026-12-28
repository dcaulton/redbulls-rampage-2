/**
 * @rbr2/dev-fixtures — dev-only content packs and debug zones.
 *
 * Must never be reachable from a production build, and two gates that actually run already hold that:
 *   - `eslint.config.js` gives `apps/web/src/**` `@rbr2/shared` plus the `ADMITTED_ROOT_EXPORTS` allow-list
 *     (`:90-99`) — this package is not on it, so importing it there is a `no-restricted-imports` error at
 *     CI's Lint gate;
 *   - no app or package declares this one in `dependencies`, so pnpm links it into no one's `node_modules`
 *     and the `pnpm build` graph cannot resolve it.
 * There is no `dist/` scanner, and CLEAN-001 removed the comment that claimed one. If a later packet wants
 * belt-and-braces on the built artifact, it needs `.github/workflows/ci.yml` — see that packet's findings.
 */

export const DEV_FIXTURES_PACKAGE = "@rbr2/dev-fixtures";

export const DEBUG_ZONE_ID = "zone.debug_grid";
