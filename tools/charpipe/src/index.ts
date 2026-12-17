/**
 * Public surface of `@rbr2/charpipe`.
 *
 * The barrel exists so tests and a later `rbr2 char` verb can import one place rather
 * than reaching into modules. Nothing here runs at import time: `cli.ts` gates its
 * entry point behind a comparison of `process.argv[1]` against `import.meta.url`, so
 * importing `runCli` does not start a build.
 *
 * Note what is *not* re-exported for callers to use freely — `@rbr2/engine` is not a
 * dependency of this package at all, which is the import-boundary rule
 * (`docs/gate-criteria.md:106`) enforced by `package.json` rather than by convention.
 */

export * from './geometry.js';
export * from './builder.js';
export * from './gltf.js';
// Explicit rather than `export *`: both `builder` and `binder` declare a type named
// `BinderAttachment`, and they describe different things — the prefab's intent versus
// the sidecar's record. The sidecar's is aliased so both stay reachable.
export {
  buildBinder,
  writeBinder,
  checkBinderAgainstGltf,
  type BinderSidecar,
  type BinderNode,
  type BinderSlot,
  type BinderMorph,
  type BinderAttachment as BinderSidecarAttachment,
} from './binder.js';
export {
  parseArgs,
  runCli,
  buildRecord,
  finishAsset,
  assetPaths,
  checkAssetPair,
  formatReport,
  exitCodeOf,
  type Args,
  type AssetOutput,
  type RunReport,
} from './cli.js';
