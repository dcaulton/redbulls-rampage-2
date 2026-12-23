# Workflow 4 — the asks this wave files instead of taking

Two rules make this file necessary. `docs/context/**` is read-only for agents (08:417); and the
shared package is Architecture's, so a change to `packages/shared/**` is a request with a shape,
an owner and a "what happens meanwhile". Every request below is numbered, carries its evidence,
proposes the text, and names the packet that needs it. A packet PR body cites `CR-4-n` under
"Cross-workstream / shared-interface requests"; nothing in this wave edits the files these
requests point at.

| Request | Target | Owner | Wanted by | Plan while it is open |
|---|---|---|---|---|
| CR-4-1 | `packages/shared/src/events.ts` — `interaction.cleared` | Architecture | `INT-001` | re-emit on change; HUD TTL is the cancel |
| CR-4-2 | `RenderFrame` VFX anchoring | Architecture | `PRNK-002` | marker at the prop's position |
| CR-4-3 | `assets/audio/**` tree + `assets:sync` coverage | Architecture + Content | `AUD-001`, `BARK-001` | decode from `public/assets/audio` if present, silent otherwise |
| CR-4-4 | `zone.schema.json` `patrol` block | Content | `AUTH-001` | optional block, authored inside `AUTH-001`'s own diff |
| CR-4-5 | `05_CONTENT_AND_SCHOOL_MAP.md` crowd size for the live zone | Human / Content | `CRWD-001` | the hallway's authored 6 |
| CR-4-6 | `07_TECH_ARCHITECTURE.md` bus table + `09_ACCEPTANCE_AND_RISKS.md` rows | Human | wave close-out | decisions live in `00_decisions.md` meanwhile |
| CR-4-7 | `06_AUDIO_AND_VISUAL_STYLE.md` — animation is procedural in v1 | Human | `ANIM-001` | decision D-751 is the working text |

---

## CR-4-1 — `interaction.cleared`: a prompt needs a way to say "nothing here"

**Evidence.** `InteractionPrompted` is one-way: `packages/shared/src/events.ts:53` declares the
payload, `packages/ui/src/hud-state.ts:228-240` expires the chip after `HUD_PROMPT_TTL_MS` (5 s)
and nothing else can close it. `INT-001` can therefore tell the HUD "now it is `prop.locker_row_a`"
but cannot tell it "there is nothing to press" — a player who walks away sees the old prompt for up
to five seconds, and because re-emitting the same text is a no-op the chip never visibly closes.
The TTL is a workaround that exists because the event does not.

**Request (Architecture).** Add to `GameEventMap`:

```ts
/**
 * Nothing is in reach any more (INT-001). Emitted when the prompt target changes from an entity
 * to none; `entityId` is the player, `targetId` the interactable that was dropped so consumers can
 * match it against the last `interaction.prompted`. HUD clears the chip without waiting for TTL.
 */
"interaction.cleared": { entityId: string; targetId: string };
```

**Plan while it is open.** `INT-001` publishes `interaction.prompted` on target change only, and
the HUD's TTL covers the "walked away" gap. The PR body records the request and the fallback; no
packet depends on it being granted.

---

## CR-4-2 — a VFX cue should be able to say *where* on an entity it attaches

**Evidence.** `RenderFrame.vfx` entries are ids plus timing; `packages/render-three/src/vfx-ledger.ts`
draws pooled markers at an entry's position and never resolves `attachTo` — a cue that names an
entity draws at nothing. `PRNK-002` wants the fire-alarm marker on the alarm, and without an anchor
the marker's position is the prop's, which is correct *this wave* only because every prank's vfx is
a single-entity effect.

**Request (Architecture).** Decide one shape and put it in `packages/shared`: either
`RenderFrame.vfx[i].anchor?: EntityId` (renderer resolves through `frame.entities`, falling back to
the entry position and reporting once) or `vfx[i].position: Vec3` made mandatory. Either is fine;
the second is simpler and the ledger already carries positions. The renderer's fallback path and
its `reportDegradation` line belong in the request's proposed text, not invented later.

**Plan while it is open.** `PRNK-002` sends the prop's world position and documents (in the packet,
the PR and D-744) that `attachTo` is unhonoured.

---

## CR-4-3 — audio files need a committed tree and a sync step

**Evidence.** The asset-manifest convention is per-tree: `assets/**/manifest.json` with entries
`{ id, path }` and an id pattern that already permits `bark.`/`cue.` (`tools/asset-manifest/src/manifest.ts:44`,
`vfx|cue|bark|prop|item|char.`); `pnpm assets:validate` walks any manifest under the root. What does
not exist is the tree: no `assets/audio/**`, no audio bytes committed anywhere (`find assets
apps/web/public -name '*.ogg' -o -name '*.mp3' -o -name '*.wav'` is empty), and `assets:sync` /
`assets:link` mirror exactly one committed subtree, `assets/characters`, by default
(`tools/asset-manifest/src/sync.ts:1-12`). `packages/content/json/manifest.json` is the pack/boot
manifest and carries no asset entries at all. So D-752's "log once and be silent" is currently the
only reachable behaviour.

**Request (Architecture + Content).** Let `assets:sync` / `assets:link` / `assets:check` cover a
second source subtree (`assets/audio`) with the same verb and `--fail-on-change` semantics they
already give `assets/characters`, and commit `assets/audio/manifest.json` with entries such as
`{ "id": "bark.student_laugh", "path": "barks/student_laugh.ogg" }` — no new `kind` field, because
the validator's id pattern already knows `bark.`/`cue.`. `BARK-001` authors the record side; this
request is the pipe that carries the bytes.

**Plan while it is open.** `AUD-001` looks for the file at the id-derived path under the public
dir; absent file = D-752's logged silence. `BARK-001` ships records whose `assetId` resolves to
nothing and says so in a table.

> Note on this machine: if the sync verbs are not extended, an audio tree can still reach the
> browser through a manual `assets/audio → apps/web/public/assets/audio` copy, and
> `assets:validate` already checks any manifest under the root. That is the fallback, not the plan.
---

## CR-4-4 — the zone schema needs a `patrol` block

**Evidence.** `zone.schema.json` has zones, props and the `crowd` block; nothing describes where an
authority walks, so `AUTH-001` would otherwise hard-code a route in TypeScript — a second source of
world truth that `WRLD-002` ruled out for zones.

**Request (Content).** Optional `patrol` object per zone: `{ waypoints: Vec3[], speed: number,
waitSeconds: number, authorityCharacterId: string }`, `additionalProperties: false`, no new
`required` on the zone object. The proposed text goes in `AUTH-001`'s diff because that packet owns
the schema and the one hallway record; Content reviews it under cross-workstream.

**Plan while it is open.** The block is authored optional, so the other two zones validate
unchanged (`pnpm content:validate` is the gate). If Content objects to the shape, the fallback is a
`patrol` file under `packages/content/json/` with its own tiny schema — worse, but still content.

---

## CR-4-5 — confirm the crowd the live zone actually shows

**Evidence.** `zone.hallway_north_1.json` asks for 6 students over 600 s; `zone.north_entrance.json`
asks for 12 over 300 s with `priority: "boot"`. The live boot zone is the hallway (README
§baseline), so the plan can only make 6 visible without a zone change.

**Request (Human).** Confirm 6 is the right "alive" bar for this pass, and say whether the north
entrance's 12 wait for the traversal packet. `05_CONTENT_AND_SCHOOL_MAP.md`'s north-entrance line
(05:59) should then say which zone's block the first playable run is judged against.

**Plan while it is open.** `CRWD-001` targets 6 in the live zone and reads `priority` only as
`boot` = fill immediately (D-749). The 12 remain authored content, not code.

---

## CR-4-6 — the spec rows this wave's work would add

Three sentences the docs should eventually say, none of which an agent may write today:

1. **07, event table** — `interaction.prompted` is published by `game-core`'s interaction system,
   `interaction.cleared` (CR-4-1) by the same system, and the HUD is a consumer for both.
2. **09, acceptance table** — a row per ALIVE line: *"A player can watch a prank from prompt to
   score without a developer in the room"*, *"The hallway shows the crowd the zone record asks
   for"*, *"Audio either plays a registered cue or says in the console why it did not."*
3. **05, crowd** — the live zone's `targetCount` is the number the first playable build must show;
   the north entrance's 12 are a traversal target (CR-4-5).

**Plan while it is open.** `00_decisions.md` D-740 … D-755 hold the decisions with file citations;
the requests are re-filed from the wave's closing PR.

---

## CR-4-7 — animation in the art spec is procedural, not clip-driven

**Evidence.** `06_AUDIO_AND_VISUAL_STYLE.md:151-167` describes animated characters (squash/stretch,
parkour poses, gesture animation) but names no playback mechanism; the shipped glb v1 (WS2 **D3**)
has no animation tracks and the manifest's
`animationClips` entries are name-keyed metadata only. `ANIM-001` will therefore play walk and idle
procedurally from speed and heading on the binder's joints.

**Request (Human + Art).** Add a paragraph to 06: *"v1 characters animate procedurally from the
rig's joints — leg swing and torso lean driven by planar speed — and the `animationClips` entries
are names reserved for v2 clip playback. No AnimationMixer runs in v1."*

**Plan while it is open.** D-751 is the working text; `ANIM-001`'s PR body cites this request and
quotes the decision.

---

## What this wave deliberately does **not** request

- **A new shared package.** Nine packets fit in existing packages; a new one would need an
  Architecture decision and a dependency-rule change.
- **A context edit for the score.** `04_PRANKS_AND_STUNTS.md:16` (D-410) already defines points;
  `SCI-001` is a sink for the canon, so there is nothing to change — only to implement.
- **`packages/ui` changes.** The HUD already renders prompt, score and callouts; if a packet needs
  a chip the answer is "reuse the existing layer" before "ask for a new one".
- **Accessibility or colour-vision additions.** 06 owns those; none of the nine packets has a
  colour decision beyond the kind-keyed palette D-750 names.

