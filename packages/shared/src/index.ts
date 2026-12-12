/**
 * @rbr2/shared — common types, IDs, event contracts, adapter interfaces.
 *
 * Dependency rule (07 "Package dependency rules"): shared depends on nothing
 * internal. It must not import game-core, render-three, physics-rapier, ui or audio.
 */

// Specifiers here carry the `.ts` extension on purpose: `pnpm content:validate`
// and `pnpm assets:validate` execute TypeScript directly through Node's type
// stripper, whose resolver is plain ESM and never adds extensions. `export *` is a
// value-level re-export, so it survives stripping and has to resolve at runtime —
// extensionless here makes every CLI that imports @rbr2/shared die with
// ERR_MODULE_NOT_FOUND. (Relative `import type` lines inside this package may stay
// extensionless: the type stripper erases them before resolution.)
export * from "./geometry.ts";
export * from "./ids.ts";
export * from "./events.ts";
export * from "./renderer.ts";
export * from "./physics.ts";
export * from "./audio.ts";
export * from "./input.ts";
export * from "./cutscene.ts";
export * from "./save.ts";
export * from "./boot.ts";
