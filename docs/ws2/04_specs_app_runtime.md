# 04 — App and runtime specs

## `DSGN-001` — Designer v1a: parameter editing, JSON I/O, silhouette preview

**Objective.** First version of the monorepo character designer: edit a `prefab`, see its black silhouette, save
and load JSON. No 3D yet — the silhouette is exactly the 06:195 readability input, and it keeps Three.js out of the
app (07:25).

**Owned paths.** `apps/character-designer/**` (package.json, tsconfig, vite config, `src/{main,state,forms,silhouette,
schema,io}.ts`, `src/*.test.ts`, `index.html`), `pnpm-workspace.yaml` entry if the app is not auto-included,
`docs/packets/DSGN-001.md`, `PACKETS.md`.

**No-touch paths.** `apps/web/**`, every `packages/**`, `tools/**`, `packages/content/schemas/**` (read-only),
`packages/content/json/**` (read-only; saving exports to the browser's download, not into the pack), `docs/context/**`.

**Acceptance — the four confirmed controls** (mapping to be ratified, see Q1), each bound 1:1 to a schema field:
1. **Proportions** — one slider per `proportions` key (metres, min/max from the schema), with a total-height readout.
2. **Colour / material blocks** — one row per `slots[]` entry: name (closed select), `<input type="color">`,
   optional roughness/metalness. Add slot, remove slot, no free-text names.
3. **Morph targets** — four fixed sliders 0..1 (`squash`, `stretch`, `blink`, `mouth_open`), not add/remove.
4. **Outfit pieces** — attachment list (cap/hair/apron/backpack) with `visible` toggles + `part`/`socket` selects,
   plus an outfit table (`name`, `wornWhen`, piece set).

**Acceptance — plumbing required for expansion.**
- Tier selector (`named` / `generic`); `generic` reveals the `variation` block and hides `variation` for `named`.
- Load a record JSON from disk (file input) and from a `--record` dev flag; Save = download the record with an
  updated `prefab`; "Validate" button surfaces AJV messages with JSON-pointer paths.
- **Silhouette preview**: a deterministic SVG from `proportions` + visible attachments + outfit piece set.
  Same prefab ⇒ identical SVG bytes; assert on 2 fixtures.
- Guard rails: numbers are clamped to schema ranges; every rejected value is explained, never silently dropped.
- Every control is a plain DOM element (repo convention: UI-001 is vanilla TS), no framework dependency added.
- `lint`, `typecheck` (17-18 projects), `test` pass; `pnpm build` for `apps/web` untouched.

**Dependencies.** `CHAR-002`.

**Requests.** CCR-4 (ownership row), CCR-1 (07 dev-app note), XWR-3 (preview comes from `@rbr2/render-three` only).

---

## `DSGN-002` — Designer v1b: live glTF preview through the renderer

**Objective.** Add real 3D preview without putting Three.js in the designer: rebuild via `charpipe` on demand and
render the resulting glb through the Renderer's own loader (RNDR-002).

**Owned paths.** `apps/character-designer/src/{preview.ts,preview.test.ts}`, `apps/character-designer/src/main.ts`
(the preview mount only), `docs/packets/DSGN-002.md`, `PACKETS.md`.

**No-touch paths.** `packages/render-three/**` (consumed, never written), `tools/charpipe/**` (consumed),
`apps/web/**`, `packages/content/**`, `docs/context/**`.

**Acceptance.**
- "Preview" builds the current prefab through the `charpipe` API (in-process import, not a shell-out) and renders
  it with `@rbr2/render-three`'s character loader: turntable orbit, flat background, one key light.
- Slot tints, morph values and attachment/outfit visibility in the preview match the edited parameters 1:1.
- A malformed prefab shows the validation error instead of a blank canvas (no silent failure).
- Preview dispose path releases geometries/materials through the existing `ResourceLedger` contract.
- Works in the Chromium WebGL2 fallback path (the CI smoke browser) — the preview must not require WebGPU.
- Existing DSGN-001 tests unchanged; new tests cover build→load→dispose.

**Dependencies.** `DSGN-001`, `CHRP-002`, and RNDR-002's loader API (interface only; can start once the export
signature is agreed).

---

## `RNDR-002` — Renderer glTF character path

**Objective.** Make `{ kind: "mesh", meshId: "char.roger" }` draw a committed glb instead of `MESH_STUB_NOTE`'s
unit box: one load per asset, rigid clone per entity, binder-driven slots/attachments/morph defaults, tier caps.

**Workstream.** Renderer (`packages/render-three/**`). Scheduled here because WS2 needs it, but it must be filed as
an XWR and approved by the human first (08:82 cross-workstream rule).

**Owned paths.** `packages/render-three/src/gltf-character.ts` (new), `packages/render-three/src/gltf-character.test.ts`,
`packages/render-three/src/{entity-visuals.ts,resources.ts,render-three.ts}` (the `mesh` branch + cache seams),
`packages/render-three/package.json` only if the loader import changes the dep set, `docs/packets/RNDR-002.md`,
`PACKETS.md`.

**No-touch paths.** `packages/shared/**` (state channel is XWR-1), `apps/**`, `tools/**`, `packages/content/**`,
`assets/**` (read-only input), `docs/context/**`, `packages/physics-rapier/**`.

**Acceptance.**
- `meshId` that matches a binder asset loads `<out>/<name>_body_base.glb` + binder once; the geometry and base
  materials are cached on the adapter (same discipline as `VisualResources`), and each entity gets a cheap
  hierarchy clone.
- Attachments follow `binder.attachments[].defaultVisible`, so Roger starts with cap + backpack and **no apron**.
- Morph influences initialise from the binder; nothing drives them in v1 (that is XWR-1).
- Missing asset ⇒ the unit box plus one loud `console.warn` naming the id (forward-compatible stub retained).
- `entity.color` is **ignored** for glb entities (documented); per-slot tint arrives with XWR-1's state channel.
- Stats exposure: `characterAssets`, `characterInstances`, `characterDrawCalls` added to the adapter's existing
  stats object; `BudgetMonitor` still measures the scene unchanged.
- Dispose frees cloned materials and detaches subtrees through `ResourceLedger` — asserted in teardown tests.
- Unit tests: bind→clone→dispose, attachment visibility, missing-asset fallback, cache hit count.
- No boot change: `apps/web` spawns no content characters yet, so `pnpm test:e2e` stays green without edits.

**Dependencies.** `CHRP-003` (committed glb + binder), `CHAR-003`. Blocks `CHRP-004`.

**Requests.** `ARCH-003` (W2-0) supplies `RenderEntity.visualState`; `RNDR-002` consumes it, it does not file it again.
XWR-3 (export `loadCharacterAsset` for the designer), CCR-1 (07 render notes: glb path, slot tint ignored in v1).

---

## `CHRP-004` — Mobile-readiness constants + post-v0.1 stubs

**Objective.** Land the reducibility rule as code and prose, without shipping mobile: one budget table that
`qualityTier` can switch on, and an explicit list of behaviours later packets must implement or stub.

**Owned paths.** `packages/render-three/src/character-budget.ts` + `.test.ts` (**borrowed; Renderer sign-off
required**), `docs/ws2/mobile.md`, `docs/packets/CHRP-004.md`, `PACKETS.md`.

**No-touch paths.** `packages/input/**` (owned nowhere today — XWR-4), `packages/ui/**`, `apps/**`,
`packages/content/**`, `assets/**`, `docs/context/**`.

**Acceptance.**
- `CHARACTER_TIER_BUDGET` exported with three rows:

| Dimension | WebGPU | WebGL2 | Mobile (proposal) |
| --- | --- | --- | --- |
| `maxCharacterInstancesPerZone` | 24 | 16 | 8 |
| `maxDistinctAssets` | 2 | 2 | 2 |
| `drawDistanceMetres` | 40 | 32 | 18 |
| `morphTargets` | on | on | off |
| `attachmentPieces` | all | all | cap/hair only |
| `updateHz` | 60 | 60 | 30 |

- First two columns cite 06:394's skinned-NPC caps (24/16); the mobile column is explicitly marked **proposal**,
  needs human tuning, and is never treated as canon.
- Tests pin the table shape and that `qualityTier: "low"` selects the mobile row when an `isMobile` flag says so
  (the flag itself is Architecture's, XWR-4).
- `docs/ws2/mobile.md` carries the behaviour list (touch mapping to `DEFAULT_BINDINGS` action ids, culling order
  named > generic, halved morph rate, same asset set, no separate mobile assets).
- No runtime reads the table yet; no test asserts a behaviour that does not exist.

**Dependencies.** `RNDR-002`.

**Requests.** XWR-4 (touch action mapping + `isMobile` flag, post-v0.1), CCR-2 (06 gains a mobile column), Q7.

