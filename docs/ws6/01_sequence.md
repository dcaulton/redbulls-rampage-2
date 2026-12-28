# Workflow 6 — the sequence

This is the order the six packets land in, why each one waits for the one before it, and what "done" is
per packet. The decisions themselves live in `00_decisions.md`; the gaps in `README.md`; the asks on
other workstreams in `02_change_requests.md`. Read those first if any step below looks arbitrary.

Two rules govern everything here:

- **The first minute is the gate** (`D-775`): a packet that breaks an earlier TRUE-step is blocked even
  with its own gate green.
- **A packet's DoD is a prefix of the minute** (`D-775`'s table): each packet adds one TRUE-step and
  proves the ones before it still hold.

Sub-waves exist so a merge is one sitting, not one week: **6A** is "where you open your eyes" (two
packets, one module), **6B** is "what happens when you press the key", **6C** is "what is outside the
doors", **6D** is "the instrument you forgot you could toggle", and the cleanup is the prose that can
only be written last.

## 1. The wave at a glance

| # | Packet | Sub-wave | Branch (from newest `main`) | Owned paths, in short | Exit gate | TRUE-step |
|---|---|---|---|---|---|---|
| 1 | `WRLD-006` | 6A | `task/WRLD-006-boot-zone-from-manifest` | `apps/web/src/boot-zone.ts` (new) + test, `apps/web/src/boot.ts`, `e2e/smoke.spec.ts` (the boot-zone line) | resolver tests green; the line prints on a real boot; integration boots north | TRUE-1 |
| 2 | `PLY-008` | 6A | `task/PLY-008-spawn-placement` | `apps/web/src/boot-spawn.ts` (new) + test, `apps/web/src/boot.ts`, `e2e/smoke.spec.ts` (settle at the spawn) | Roger rests at `PLAYER_REST_Y` at the authored XZ; integration asserts the char is not at origin | TRUE-2 |
| 3 | `PRNK-004` | 6B | `task/PRNK-004-prompt-verb` | `packages/game-core/src/interaction/interaction-prompt-system.ts` + test | the fire alarm's prompt is a keycap and the executor still fires with no verb | TRUE-3 |
| 4 | `RNDR-008` | 6C | `task/RNDR-008-placeholder-exterior` | `packages/render-three/src/exterior.ts` (new) + test, `render-three.ts`, `renderer-setup.test.ts` | the backdrop and the ground are named objects in the scene graph and survive a destroy/rebuild | TRUE-4 |
| 5 | `CORE-003` | 6D | `task/CORE-003-overlay-setting` | `packages/input/src/bindings.ts` + test, `apps/web/src/boot.ts`, `docs/RUNNING.md` (the flag table) | the toggle writes the save and survives a reload | TRUE-5 |
| 6 | `CLEAN-003` | cleanup | `task/CLEAN-003-truth-cleanup` | `README.md`, `docs/RUNNING.md`, `docs/STATE_OF_THE_GAME.md`, `AGENTS.md`, `PACKETS.md` | every corrected sentence cites a line that exists | TRUE-6 |

Branch bases: 1 and 2 stack (`PLY-008` branches from `WRLD-006`'s branch unless 1 is merged — say so
in the PR), 3 is independent of both but merges after them so `PRNK-004`'s minute includes TRUE-2, and
4-6 branch from newest `main`. Never commit packet work onto another packet's branch; never to `main`
(08:215).

## 2. 6A.1 — `WRLD-006`: the boot zone is read, not assumed

**Why first.** Every later packet stands on the first frame, and the first frame is only trustworthy
when the boot zone is content's answer rather than a `[0]`-index. It is also the packet that turns a
manifest full of `bootZoneId` from *a schema passing* into *a value doing something*.

**What changes.**

- new `apps/web/src/boot-zone.ts`: pure `resolveBootZone(input)` implementing `D-769`'s order — saved
  `progress.currentZoneId` ?? manifest `bootZoneId` ?? the zone owning `fresh_session` ?? pack order —
  returning `{ zoneId, source }` where `source` is one of `save`, `manifest`, `fresh_session`,
  `fallback`; every unknown or malformed input falls through **with a named reason** and never throws;
- `apps/web/src/boot.ts`: one call site replacing the current indexing, and one `boot-zone:` console line
  naming the id and the source (`debug.ts`'s existing line style); `bootActiveZones` keeps its signature
  and still receives arrays;
- `apps/web/src/boot-zone.test.ts`: the four sources, the two malformed cases, and the
  manifest-points-nowhere footnote — no mocks of the pack, literal records.

**The CR-6-1 hole, stated in the open.** The manifest is validated by `content:validate` and reachable
by nobody else (`packages/content/src/index.ts` exports zones, props, characters, pranks, barks and
cues — not the manifest), so the manifest branch is fed by **CR-6-1** if the human grants it. Without
it the packet ships the save → `fresh_session` → pack chain, prints `(manifest: not reachable)`, and
keeps `manifest` as an enum member the tests cover but boot cannot yet reach. **The packet does not
block on the request**; the wave's first truth holds either way, because a fresh session lands in the
zone that owns `fresh_session` (`D-301`), which is `north_entrance`.

**Exit gate.** `pnpm vitest run apps/web/src/boot-zone.test.ts` green; `pnpm test:integration` green with
an integration case that boots the real pack and asserts the resolved id is `north_entrance` and that
`bootActiveZones` received it; the `boot-zone:` line observed in `pnpm dev`'s console (pasted into the
PR as the excerpt, not the `/tmp` path — `D-773`); `pnpm lint`, `pnpm typecheck`.

**Falsifier.** A save pointing at `gym` boots the gym (fine) **and** a save pointing at `nowhere` boots
the gym with no line explaining why (not fine): the fallback swallowed the reason.

## 3. 6A.2 — `PLY-008`: Roger starts where the doors are

**Why second.** It consumes the zone `WRLD-006` resolves; done first, it would be placing Roger in
whatever zone the old indexing picked.

**What changes.**

- new `apps/web/src/boot-spawn.ts`: pure `spawnFor(zone)` returning `{ x, y, z, yawRadians }` per
  `D-770` — the zone's `fresh_session` `x`/`z`, `y` never read, `y = floorTopOf(zone) +
  PLAYER_CAPSULE.halfHeight + PLAYER_CAPSULE.radius`, yaw passed through as the pack authored it
  (`0` = +Z, `renderer-setup.ts:203`), plus a local `quaternionFromYaw` (no shared helper: `Transform` is
  `{ position, rotation: Quaternion }` and that is all this packet needs);
- `apps/web/src/boot.ts`: after `createCharacter(...)` and before the first tick call,
  `physics.setKinematicTarget(id, position)`; `floorTopOf` reads the authored floor slabs from the zone
  record already in boot's hand (**no content edit**); a zone with no floor slab or no spawn **falls
  back** and prints a named reason — a missing spawn never throws and never leaves Roger at the origin;
- `apps/web/src/boot-spawn.test.ts`: exact numbers against `AUTHORED_FLOOR_TOP_Y`, both shipped zones,
  the no-spawn and no-floor cases;
- `e2e/smoke.spec.ts`: the settle assertion moves from "rests at origin" to "rests at the spawn's XZ at
  `PLAYER_REST_Y`", still read off the overlay.

**Not consumed, deliberately.** Saves stay zone-level (`progress.currentZoneId`); `after_busted` and
`checkpoint` are not read here, and the pack keeps them (`D-770`, `README.md` §5 Q3). The camera's
initial yaw is **not** shipped here: it needs CR-6-2, and `PLY-008`'s PR records whether that was
granted, deferred or declined rather than pretending the camera turned.

**Exit gate.** `pnpm vitest run apps/web/src/boot-spawn.test.ts` green; `pnpm test:integration` green
with the character's translation equal to the spawn's XZ within a capsule radius; `pnpm test:e2e` green
with the settle read off the overlay; `pnpm lint`, `pnpm typecheck`; a screenshot of the first frame
posted in the PR (Roger on the slab at the door, facing in) — the agent states what it could not attach.

**Falsifier.** Roger hovers or sinks by a capsule's width at the door, or the settle assertion passes
while the XZ is `(0,0)`.

## 4. 6B — `PRNK-004`: the alarm has a keycap, and the executor is left alone

**Why here, not first.** It is the least coupled packet in the wave — no renderer, no boot, no spawn —
so it can land the moment someone is free. It waits behind 6A because its minute is TRUE-3 and its
witness is the alarm lamp in a zone that must already be the right one.

**What changes.** `interaction-prompt-system.ts` stops writing `interaction.verb` into the interaction it
hands the executor (`D-768`) and records **why** in a comment that cites `executor.ts:365-368`'s
explicit acceptance of an absent verb: `requiredVerb` on the fire alarm is a **keycap** and is therefore
not a string a prompt may duplicate (`prop.schema.json:59`, 04:48). **No content edit, no schema edit,
no `packages/shared` edit** — the value the pack authored stays exactly as it is, and `D-743` is
marked superseded in `PACKETS.md`'s F-1 row by the packet's paperwork.

**Test work.** `interaction-prompt-system.test.ts` gains the fire-alarm shape (a prop whose
`requiredVerb` derives `E`) and asserts the object the executor receives has no `verb` key; the
executor's own tests already cover `verb`-less invocations, and are **not** touched — a packet that had
to edit the executor to make this pass would have misread the bug.

**Exit gate.** `pnpm vitest run packages/game-core/src/interaction` green; `pnpm test` green
(regressions are the point — the executor suite must pass **untouched**); `pnpm content:validate` green;
`pnpm lint`, `pnpm typecheck`; TRUE-3 walked in `pnpm dev`: `E` prompts, `E` presses the alarm, the lamp
answers, no console error.

**Falsifier.** The prompt shows `E` and pressing `E` starts the alarm while the interaction still carries
`verb: "E"` — a duplicated value that only works because the executor is forgiving.

## 5. 6C — `RNDR-008`: the outside is a named placeholder

**Why here.** It is the only packet that adds geometry, and geometry is the one thing that can hide a
broken wave: a student who cannot tell the backdrop from the facade has already lost TRUE-1 and TRUE-2.
It lands after the placement, so a screenshot taken for the PR is of Roger at the door, not of Roger in
the void.

**What changes.** New `packages/render-three/src/exterior.ts` builds exactly `D-771`'s two objects — an
inward-facing gradient backdrop derived from `SCENE_BACKGROUND_COLOR` and `qualityTier`, and one flat
ground plate under the north facade and the lobby perimeter — with **names** a test can assert on
(`RENDERER_EXTERIOR_NAMES`, exported, one per object, no string literals scattered in `render-three.ts`).
`render-three.ts` calls the builder from its setup path and keeps `SCENE_BACKGROUND_COLOR` as the
**last resort** (`:144`, `:453`'s assignment stays and is documented as the fallback, not the design).
`exterior.test.ts` pins the names, the two-stop gradient inputs, the plate's extent and the
`qualityTier` seam; `renderer-setup.test.ts` gains "the exterior is built once per renderer and rebuilt
after destroy/rebuild".

**Explicitly not built** (`D-771`'s "not" list): no facade, sky texture, stars, weather, trees, time of
day, parallax, and **no diorama**. The diorama is `README.md` §5 Q4's question, and a packet that builds
one has left its owned paths.

**Exit gate.** `pnpm vitest run packages/render-three` green; `pnpm test:integration` green (the
renderer is built for real in the integration path); `pnpm test:e2e` green; `pnpm lint`, `pnpm typecheck`;
TRUE-4 walked: turn north at the doors and see plate, horizon and a defined edge instead of a colour —
two screenshots (high tier, low tier) named in the PR, with the attachment gap stated.

## 6. 6D — `CORE-003`: the panel is a setting with a key

**Why last of the six.** The overlay is the **instrument** the earlier packets are witnessed on
(`TRUE-1`…`TRUE-4` all read it), so it is the last thing that should gain a new way to disappear: if the
toggle is broken, everything before it is harder to check, not easier.

**What changes.** `D-772`, in three lines of code and one line of documentation:

- `packages/input/src/bindings.ts`: `DEFAULT_BINDINGS` gains `Backquote → debug` (the action has been in
  the canonical set since `D-737` and deliberately unbound at `:19`); `LEGACY_ACTION_BINDINGS` untouched;
- `packages/input/src/bindings.test.ts`: `actionsForCode("Backquote") → ["debug"]`, beside CR-5-1's two
  codes, so the twelfth code is auditable in the same place as the tenth and eleventh;
- `apps/web/src/boot.ts`: the down edge (the pattern `:1661` uses for `KeyB` — repeat swallowed, one press
  one toggle) writes `save.updateSettings({ showDebugOverlay: … })` and sets `debugRoot.hidden` from what
  the save now says; the overlay's source line reads `debug: on (save)` / `debug: off (save)` /
  `(?debug=, unrecorded)`;
- `docs/RUNNING.md`'s flag table: `?debug=` documented as *the default for a save that never recorded the
  setting*, never a live override — the sentence `RUNNING.md:50` already implies, made explicit.

**What it does not touch.** `resolveShowDebugOverlay` keeps its precedence (`no shared edit`:
`showDebugOverlay` already exists at `packages/shared/src/save.ts:17`), and `KeyB` remains the dev-only
bark.

**Exit gate.** `pnpm vitest run packages/input` green; `pnpm test` green (the boot suite's settings tests
untouched and passing); `pnpm test:e2e` green with a toggle-and-reload case **or** a named reason it could
not be added this wave; `pnpm lint`, `pnpm typecheck`; TRUE-5 walked: press `` ` ``, panel hides, reload,
panel stays hidden, `?debug=1` in the URL changes nothing now that the save recorded a value.

**Falsifier.** Press the key, reload, panel returns: the write was skipped or the resolver was bypassed.

## 7. The cleanup — `CLEAN-003`: the prose catches up with the minute

**Why last, always.** Every sentence it rewrites describes something a packet walked above; written first
it would cite a build that does not exist yet (`D-774`'s rule 2). It is also the only packet that may
touch more than one workstream's documents at once — which is why it lands alone, with no code in it.

**What changes.** `D-773` and `D-774`, one document at a time:

- `README.md`'s first-load paragraph: the free-fall and decorative-geometry claims go; the replacement says
  only what shipped — eyes open at the north doors, on the lobby floor, facing into the school, the alarm
  answers `E`, the panel is yours — with **no** promise of a diorama, a camera that faces with you, or a
  sky;
- `docs/RUNNING.md`: the overlay row added (ticked in `CORE-003`, restated here beside the other flags);
- `docs/STATE_OF_THE_GAME.md`: the world, the alarm and the panel rows re-read against the code and
  corrected where they overstate;
- `AGENTS.md`: **§4 — Scratch files stay out of the tree**, the four lines `D-773` specifies;
- `PACKETS.md`: this wave's rows and F-1's closure (`PRNK-004`'s paperwork, not a content migration), plus
  `D-743` marked superseded.

**Exit gate.** `grep -n "free-fall" README.md` returns nothing; every number in the new prose is one a
test pins (`1.15` = `PLAYER_REST_Y`); `pnpm lint` and `pnpm typecheck` green (the docs are inside the
lint root); `pnpm test:e2e` green **unchanged** — a prose packet that needed a test edit has changed this
wave's contract, which no cleanup may do. TRUE-6 walked after every other packet is merged: the whole
minute, once, in one sitting, and the paragraph read back.

**Falsifier.** A corrected paragraph that a reviewer cannot check line by line without asking the author
what "decorative" used to mean.

## 8. The gate matrix

One row per command, and the packet that is expected to run it. A cell that says **not required** is a
decision, not an oversight: a prose packet does not run the renderer's tests any more than a renderer
packet edits prose.

| Gate | Command | Packets that must run it |
|---|---|---|
| unit | `pnpm test` | all six packets, always |
| unit, targeted | `pnpm vitest run <path>` | each packet, before the full suite |
| integration | `pnpm test:integration` | `WRLD-006`, `PLY-008`, `RNDR-008` (boot, physics, renderer are real here) |
| e2e | `pnpm test:e2e` | `WRLD-006`, `PLY-008`, `RNDR-008`, `CORE-003`, `CLEAN-003` |
| content | `pnpm content:validate` | `PRNK-004` (the pack is read and unchanged); `CLEAN-003` re-runs it to prove the pack is still valid |
| lint | `pnpm lint` | all six |
| types | `pnpm typecheck` | all six |
| build | `pnpm build` | `RNDR-008`, `CORE-003` (adapter and shell changes ship in the bundle); the others run it only if their diff reaches `apps/web/src/**` beyond one module |
| minute | TRUE-steps in `pnpm dev` | every packet, up to its row (see `D-775`) |

Rules for reporting results (`AGENTS.md` §2): a gate that was not run is written **not run**, with the
reason; a gate that was run but red is written red, and the PR does not open until the packet decides
whether the red belongs to it.

## 9. Handoff

**Into the wave.** The five-step minute is a *forward* acceptance, and this section is the seam where the
wave behind it hands over what it could not close. From Wave 5:

- `D-756`'s unverifiable list: nothing in it is re-opened here; the wave that flagged it owns it;
- the `?quality=` and settings precedence rule (`RNDR-004`) is **read**, not changed: `CORE-003` obeys it
  for `showDebugOverlay` exactly as the renderer already obeys it for quality;
- the debug overlay's own line format is the seam `WRLD-006` and `CORE-003` both extend, so the overlay
  grows two source-tagged lines and no new module.

**Out of the wave.** Into Wave 7, unbuilt and flagged (`README.md` §5):

1. **the diorama** (`Q4`) — art direction, not code;
2. **a save-owned pose** (`Q3`) — would change `D-770`, not correct it;
3. **the camera's initial yaw** (`Q2`, CR-6-2) — if declined, the camera still boots behind the spawn and
   that is a known, written gap rather than a silent one;
4. **`?debug=`'s remaining meaning** — the flag survives only as the unrecorded-save default; a Wave 7
   packet that deletes it entirely would be a change to `D-772`, not a cleanup;
5. **the wave's own PR bodies** — none of them can carry the screenshots and videos this sequence asks
   for, because an agent cannot attach files (`D-771`, `D-772` evidence): the human adds them, and every
   body says so in Smoke evidence.

**The last thing this wave leaves behind.** A student who has never read a line of the code opens the
build, sees the doors from inside, presses one key, hears the alarm, turns around, sees an edge, presses
another key and keeps the panel. If that is true, none of the above matters. If it is false, no amount of
green in the matrix makes it true — which is why `D-775` puts the minute above the gates, and why the
cleanup is last.
