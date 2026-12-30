# Wave 7 sequence

Build order. A packet may start once its "needs" column is merged (or, for `VIS-001`, immediately).
All implementation branches are cut from newest `main` after this plan merges. Never stack packet
work on another packet's branch.

| # | Packet | Needs | Owns | Exit gate |
|---|--------|-------|------|-----------|
| 1 | `DEV-001` | — | `apps/web/src/debug-panel.ts` (new), `apps/web/src/styles.css` (`.debug-root` and new classes), `apps/web/src/boot.ts` (write path + `debugFirePrank`), `apps/web/src/main.ts` (attach) | Panel is draggable, position persists across reload, heat/score/prank controls change state the overlay text reflects on the next frame, existing `boot.test.ts` overlay assertions stay green |
| 2 | `AUTH-004` | `DEV-001` | `apps/web/src/renderer-setup.ts` (authority state cue), `apps/web/src/boot.ts` (force path if needed), debug panel status line | Authority state is visible on the entity or in a screen label; panel can force patrol / suspicious / chase and the cue updates |
| 3 | `PRNK-005` | `DEV-001` | `apps/web/src/prank-wiring.ts` and/or `apps/web/src/fire-alarm-wiring.ts`, debug panel fire button | Firing `prank.fire_alarm` from the panel produces a named, visible effect (not only a log line or heat change) |
| 4 | `CRWD-004` | `DEV-001` | `apps/web/src/renderer-setup.ts` (crowd presence cue), debug panel crowd line | Crowd count is visible; panel distinguishes "none authored" from "N present" |
| 5 | `VIS-001` | — | `apps/web/src/renderer-setup.ts`, `apps/web/src/boot.ts` (confirm asset source path) | Player and authority render as glTF when the asset resolves; capsule path is labelled fallback in the panel |

---

## DEV-001 — Parkable debug panel

**Objective.** Turn `#debug-root` into a parkable floating panel the developer can move, and give it
controls that drive heat, score, and a prank without gameplay.

**Current state (measured).**
- `#debug-root` is styled in `apps/web/src/styles.css` as `position: absolute; top: 8px; left: 8px;
  white-space: pre; pointer-events: none`. It has no max-height, no overflow, and a z-index below the
  HUD (`.ui-root` is 55). On a normal window the long overlay line runs off the right edge and sits
  under the score/heat chips.
- `apps/web/src/boot.ts` `renderOverlay` ends with `deps.debugRoot.textContent = overlayText`.
- Tests in `apps/web/src/boot.test.ts` assert on that text via a helper that reads the root's
  `textContent`. Those assertions must stay green.

**What to build.**
- New file `apps/web/src/debug-panel.ts` exporting:
  - `attachDebugPanel(root: HTMLElement, controls: DebugPanelControls): void`
  - `writeDebugOverlay(root: HTMLElement, text: string): void`
- `attachDebugPanel` is called from `apps/web/src/main.ts` after `boot()` returns, only on the real
  DOM. It:
  - Creates a drag handle as the first child.
  - Moves any existing text into a `<pre id="debug-text" class="debug-text">`.
  - Appends a control strip and a status line.
  - Wires drag (mousedown on handle, mousemove/mouseup on window). Persists `{x, y}` to
    `localStorage` under the key `rbr2.debugPanel.position`. On attach, restores and clamps so the
    panel cannot start with its top-left outside the viewport.
  - No-ops if `root.querySelector` is missing (headless test doubles) or if `#debug-text` already
    exists.
- `writeDebugOverlay` writes to `#debug-text` when that child exists; otherwise sets
  `root.textContent`. `boot.ts` `renderOverlay` calls this instead of assigning `textContent`
  directly.
- CSS changes in `apps/web/src/styles.css`:
  - `.debug-root`: `position: fixed; z-index: 70; max-width: min(42rem, calc(100vw - 16px));
    max-height: min(70vh, calc(100vh - 16px)); overflow: auto; pointer-events: auto;` plus a border
    and stronger background so it reads as a panel.
  - New `.debug-handle`, `.debug-text`, `.debug-controls`, `.debug-status` rules. Handle is
    `cursor: grab`. Controls are a flex row of small inputs/buttons that inherit the monospace font.
- `GameHandle` in `boot.ts` gains an optional `debugFirePrank?(prankId: string): string`. The
  implementation calls `prankExecutor.start(...)` then `prankExecutor.finishActive()`, and returns a
  short status (`fired …` or `refused: …`). This is debug-only. The production start path remains the
  interaction prompt (D-743). Do not export the executor itself.
- Controls passed from `main.ts`:
  - Heat set: `clearHeat("debug.set")` then `addHeat(value, "debug.set")` if value > 0. Clamp 0–3.
  - Heat clear: `clearHeat("debug.clear")`.
  - Score award: `score.award(points, "debug.award")`. Refuse 0 / non-finite (the score system already
    does).
  - Prank fire: `handle.debugFirePrank(selectedId)` for `prank.fire_alarm` and `prank.pull_my_finger`.
  - Status line: `patrol.snapshot()` (`live` + `state`) and `crowd.snapshot().live`, refreshed on a
    short interval (500 ms is fine; no bus subscription required in this packet).

**No-touch.**
- `packages/game-core/**` (formatter stays; do not change `formatDebugOverlay`).
- `packages/shared/**`.
- `packages/ui/**`.
- Any content JSON.

**Exit gate.**
- `pnpm vitest run apps/web/src/boot.test.ts` green (overlay text assertions unchanged).
- Manual: on a 1280×720 window the panel is fully visible, can be dragged, survives reload in the new
  position, and a heat set of 2.0 is reflected in the overlay line on the next frame.

**Falsifier.** The panel's initial position is under the HUD or past the right edge, or a control
changes heat/score without the overlay line updating.

---

## AUTH-004 — Readable authority state

**Objective.** Make the authority's current state visible without reading source, and forceable from
the debug panel.

**Current state.**
- `packages/game-core/src/authorities/state-machine.ts` implements patrol → suspicious → chase →
  catch → BUSTED → return.
- `apps/web/src/boot.ts` constructs a `PatrolRouteSystem` and exposes it as `handle.patrol`.
  `snapshot()` returns `{ live, state, position, entityId, ... }`.
- There is no on-screen cue that distinguishes patrol from chase. The overlay text is the only
  signal, and it is currently hard to read (DEV-001 fixes the container).

**What to build.**
- In `apps/web/src/renderer-setup.ts` (or a small new module it calls), when `patrol.snapshot().live`
  is true, attach a simple cue to the authority entity: a short state label ("patrol" / "suspicious"
  / "chase") rendered as a DOM element positioned near the entity, or as a coloured marker the
  renderer already supports. Prefer a DOM label if the renderer has no text primitive; do not add a
  new shared contract.
- Extend the debug panel (the control strip from DEV-001) with a select + "force" button for
  `patrol` / `suspicious` / `chase`. Implementation preference:
  1. If the patrol system or state machine already exposes a method that changes state, call it.
  2. Otherwise emit the event the machine already handles for that transition, from `apps/web`.
  3. If neither exists, add a narrow debug-only method on the handle in `apps/web` and file CR-7-1
     rather than editing `packages/game-core` in this packet.
- The on-screen cue must update when the forced state changes.

**No-touch.**
- `packages/shared/**`.
- Content JSON.
- The production authority transition logic (do not change how suspicion accrues in normal play).

**Exit gate.**
- With the panel open, forcing "chase" changes the on-screen cue within one frame.
- A unit or integration test covers the force path (mock the snapshot or the event; do not require a
  browser).

**Falsifier.** Forcing chase produces no visible difference outside the overlay text.

---

## PRNK-005 — Visible prank effect

**Objective.** Firing `prank.fire_alarm` produces a visible effect a player can see without reading
logs or the overlay.

**Current state.**
- `apps/web/src/fire-alarm-wiring.ts` already blinks the alarm for a short period.
- The executor runs the five stages and the heat/score systems update.
- The visible result is still easy to miss.

**What to build.**
- Extend the existing fire-alarm wiring (or add a small sibling module) so that a successful
  `prank.fire_alarm` run produces one additional named, short-lived effect. Acceptable options
  (pick one, do not do all):
  - A full-screen flash (CSS class on a dedicated element, 200–400 ms).
  - A subtitle or toast ("Fire alarm pulled") using the existing HUD subtitle seam if it is already
    wired; otherwise a simple DOM element owned by `apps/web`.
  - A highlight on the prop entity (scale or emissive pulse) if the renderer already supports a
    per-entity modifier.
- The debug panel fire button (DEV-001) and the in-game interaction prompt must both produce the
  effect. Do not create a second effect path.
- Name the effect in a constant so a later packet can replace it.

**No-touch.**
- Prank content records (do not add new effect step IDs unless the existing ones are already
  consumed).
- `packages/game-core/src/pranks/**` (executor stays).
- `packages/shared/**`.

**Exit gate.**
- From the debug panel, firing the alarm produces the chosen effect.
- An integration test (or a unit test of the wiring module) asserts the effect is requested when the
  executor reports the alarm's effect stage.

**Falsifier.** Heat and score change; nothing else on screen does.

---

## CRWD-004 — Legible crowd presence

**Objective.** Make it obvious whether the crowd system has spawned anyone, and why it might be
empty.

**Current state.**
- `handle.crowd.snapshot()` returns `{ target, live, distinctBodyCount, members, ... }`.
- Crowd entities are created in the render path when members exist.
- A zero can mean "no route authored", "route authored but not yet spawned", or "spawned but not
  drawn". The current overlay does not distinguish these.

**What to build.**
- Extend the debug panel status line (from DEV-001) so it reports:
  - `crowd: none authored` when the zone has no usable crowd block.
  - `crowd: 0 of N (waiting)` when a target exists but `live === 0`.
  - `crowd: K of N` when members are present.
- Add a simple presence cue when `live > 0`: either ensure the existing crowd entity path is taken
  and visible, or add a small count label in the world/UI. Do not author new crowd members.
- If the render path currently drops crowd entities, fix that drop in `apps/web` only.

**No-touch.**
- Crowd content records.
- `packages/game-core/src/crowd/**` unless a one-line read-only helper is required; prefer reading
  the existing snapshot.

**Exit gate.**
- Panel text matches `snapshot().live`.
- When `live > 0`, at least one crowd entity is present in the renderer's entity list (asserted in a
  test or observable in the panel).

**Falsifier.** Panel says `crowd: 6` and no crowd entity exists, or the reverse.

---

## VIS-001 — Prefer glTF when present

**Objective.** When a character asset resolves, render the glTF. The capsule is the fallback and is
labelled as such.

**Current state.**
- `apps/web/src/renderer-setup.ts` exports `playerCharacterAssetId` and
  `playerCharacterRenderEntity`. The latter emits a mesh descriptor.
- `assets/characters/` contains `roger_body_base.glb` and several generic bodies. They are served.
- Boot already accepts a `characterAssetSource`. The player can still appear as a capsule if the
  asset id does not resolve or the source is not consulted on the frame path.

**What to build.**
- In the player and authority entity construction path (`renderer-setup.ts` and the call site in
  `boot.ts`), consult the asset id first. If it resolves and the source can serve it, emit the mesh
  descriptor (`playerCharacterRenderEntity` or the authority equivalent). Otherwise emit the capsule
  and record that the fallback was taken.
- Surface the fallback in the debug panel (a `chars:` segment already exists from RNDR-005; extend
  it or add a short note). Do not change the glTF pipeline or add new models.
- Confirm the asset source used at runtime is the same one the designer and the asset tests use
  (`httpCharacterAssetSource` or the boot-supplied source).

**No-touch.**
- `assets/characters/**` (no new or modified glTF).
- `tools/charpipe/**`.
- `packages/content/json/characters/**`.
- `packages/shared/**`.

**Exit gate.**
- With the shipped pack, the player entity's descriptor is a mesh when the roger asset resolves.
- A test with a fake asset source that returns null asserts the capsule path and the fallback note.
- A test with a fake source that returns a mesh asserts the mesh descriptor.

**Falsifier.** The `.glb` is present and served, but the entity renders as a capsule with no panel
indication why.
