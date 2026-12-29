# Workflow 6 — change requests

A **change request** is a deviation that leaves `packages/shared/**`, a schema, or a package owned by
another workstream (`packages/content/**` is Content's, `packages/render-three/**` is Renderer's,
`packages/physics-rapier/**` is Physics's, `packages/ui/**` is UI's). The wave submits it and keeps
going; the owner grants, defers or declines it; the wave records which. **No packet in this wave writes
the file itself** — a diff that reaches into someone else's tree is a rejected PR, not a clever shortcut.

Three requests, all **non-blocking**: each packet ships without its answer and records the gap on the
`boot-zone:` line or in its PR. A declined request is a documented limitation, never a quiet workaround.
`CR-6-1` and `CR-6-2` were filed when the wave was planned. **`CR-6-3` was filed after `WRLD-006` merged**
(PR #76, `d301bfb`): it is the first time the north entrance was the first frame, and the frame asked a
question this wave had no owner for. It is added here rather than to a new wave file so the wave's asks stay
in one place; the packet it serves is [`../packets/CONTENT-003.md`](../packets/CONTENT-003.md).

## At a glance

| CR | Owner | Asks for | Blocks | If declined |
|---|---|---|---|---|
| `CR-6-1` | Content | one exported summary of the pack manifest (today: unreachable) | nothing | `WRLD-006` keeps `(manifest: not reachable)` forever; TRUE-1 still holds via `fresh_session` |
| `CR-6-2` | Renderer | an optional initial yaw on `CameraInitialFraming` | nothing | the camera boots as it does today; `PLY-008` records "no camera yaw" instead of pretending |
| `CR-6-3` | Content (+ the canon list behind its `kind` enum) | three exterior dressing categories — `tree`, `shrub`, `planter` — in `prop.schema.json`'s `kind` enum | nothing | `CONTENT-003` Part A ships and the entrance stays grey; the pack keeps zero planting and `05:364`'s deferral stands |

The wave makes **no request** to Shared, Physics, or UI — §5 lists the four things that look like they
need one and do not.


## 1. `CR-6-1` — Content: surface the manifest's `bootZoneId`

**What is true today.** `packages/content/json/manifest.json` carries `bootZoneId`, and
`packages/content/schemas/manifest.schema.json` validates it; `content:validate` is the only reader.
`packages/content/src/index.ts` exports `CONTENT_JSON_DIR`, the shipped zones, props, characters, pranks,
barks and cues, and the schema ids — **not** the manifest and not any accessor over it. So a shell that
wants "what zone does the pack say a fresh player belongs in" has exactly two options, and both are
wrong: parse `/json/manifest.json` by hand (bypasses the pack's own seam and its validation), or index
`zones[0]` and call it the answer (`WRLD-006`'s bug).

**What the request is.** One export, no new dependency, no schema change, no value change:

```ts
/** The manifest's claim for a fresh session's zone; `undefined` when the pack does not carry one. */
export function manifestSummary(): { bootZoneId?: string };
```

It reads the shipped manifest through the same JSON import the other `SHIPPED_*` exports use, returns a
copy, and is covered in the test file those exports are already covered in, against the shipped value
`north_entrance`. Nothing about the manifest moves; the schema and the validator are untouched.

**Why the wave cannot do it itself.** `packages/content/**` is Content-owned; a boot-side import of the
JSON path would make `apps/web` a second, validator-shaped reader of a pack file and would let a copy of
the manifest drift from the validated one. The pack should answer questions about the pack.

**What the wave does meanwhile.** `WRLD-006` implements all four sources of `D-769`'s order and the
`manifest` member exists in the resolver's type and tests; boot prints `(manifest: not reachable)` on the
`boot-zone:` line, and the packet's PR writes **not run** for the real-manifest integration case. When
the request is granted the missing step is one import and one case — no new file, no new module.

**If declined.** TRUE-1 survives: a fresh session lands in the zone that owns `fresh_session`
(`D-301`), and the manifest's value is kept equal to it. `CLEAN-003` then writes that `bootZoneId` is
validated and *consistent with* the fresh-session zone rather than read — a sentence with a line behind
it (the schema, the validator, the shipped value) and no claim that something consumes it.

**Falsifier.** A `manifestSummary()` that returns a re-typed literal rather than the shipped manifest, or
two accessors exported for one question: the pack would then have two answers.

## 2. `CR-6-2` — Renderer: an optional initial yaw on `CameraInitialFraming`

**What is true today.** `packages/render-three/src/camera-rig.ts:187-199` defines `CameraInitialFraming`
as **position and distance only** — there is no rotation anywhere in it. `CameraState` carries a `yaw`
(`camera-history.ts`), but that is the rig's own accumulated value, not a starting one. So `PLY-008` can
place Roger facing into the school (`D-770`) and cannot make the camera look the way he does: the first
frame is a camera at its preset position with whatever yaw it boots with.

**What the request is.** One optional field on the existing data shape — no new module, no new preset,
no call site forced to change:

```ts
export interface CameraInitialFraming {
  /* … position and distance, unchanged … */
  /** Yaw the rig starts at, radians about the character axis (0 = +Z; `renderer-setup.ts:203`). */
  readonly yawRadians?: number;
}
```

Absent → exactly today's behaviour. Present → the rig's first `CameraState.yaw` is that value instead of
its boot default. One test in `packages/render-three/src/camera-rig.test.ts`: absent means the current
yaw, present means the given one, and the position solve is unchanged in both.

**Why the wave cannot do it itself.** The framing is the renderer contract's (09, `RNDR-004`): a shell
that pushed a yaw into `CameraState` from outside would be re-defining the contract at its call site —
the class of change this wave has already refused four times (`D-769`…`D-772`).

**What the wave does meanwhile.** `PLY-008` ships the placement, the authored yaw and a local
`quaternionFromYaw`; the camera's first frame stays what it is today, and both the packet's PR and
TRUE-2's evidence say **no camera yaw** — the character faces in, the camera does not yet.

**If declined.** Nothing regresses: TRUE-2 is about the character's first frame and it holds. The
camera pairing moves to whatever wave owns the renderer contract, and `README.md` records it as a known
gap rather than a defect.

**Falsifier.** A `yawRadians` that changes the rig's *position* solve, or a required field that turns
every existing preset into a compile error: the request would have changed the contract instead of
extending it.

## 3. `CR-6-3` — Content: three exterior categories in the `kind` enum

**Filed after the wave's first merge, and it is not a repair of this wave's work.** `WRLD-006` did what
TRUE-1 asked: a fresh session now opens at the north doors. What it revealed is that the doors open onto a
room. `zone.north_entrance` carries `tags: ["entrance","exterior","morning_arrival"]` and 05:58's card — doors,
bus stop, students streaming, notice boards — and its prop pack answers with five perimeter walls, four floor
slabs, a door standing free on the floor at `z −8`, and a bus stop at `z −18`, six metres **inside** the north
wall. 03:33's rule, *"The north entrance must feel like a lived-in school morning arrival, not an empty lobby"*,
is false on `main`, and false because of authored data.

**What is true today.** A grep of `packages/content/json/**` for `tree / grass / lawn / sidewalk / shrub / hedge
/ planter / bench` returns one hit, and it is a hallway prop's `displayName`. The pack contains no planting in any
form, because `packages/content/schemas/prop.schema.json` closes `kind` to fifteen indoor categories whose
description says they come from **05:160's "Canon prop categories"** — a list with no exterior line in it. The
silhouette grammar in `packages/render-three/src/prop-geometry.ts` is `semanticTag`-driven, so a "tree" authored
as `kind: "generic"` would build; but colour and detail come from `props/kind-palette.ts` and
`props/prop-dressing.ts`, both keyed by `kind`, so it would build grey, and the renderer would list it as a
dressing gap it has never heard of.

**What the request is.** Three values in one enum, nothing else:

```jsonc
"kind": { "enum": [ /* …the existing fifteen… */, "tree", "shrub", "planter" ] }
```

Three, not a streetscape vocabulary: sidewalk and lawn are `floor` records, and painting a floor green is a
palette decision rather than a category. Every new record stays `semanticTag: "decoration"` — non-blocking — so a
mis-authored shrub is a gap you can see rather than a wall you cannot walk through (**D-211**). The renderer's
union in `props/kind-palette.ts:38-44` and the kind→tag table in `props/prop-visuals.test.ts:106` are closed
types, so the grant forces its own registration rather than letting the new kinds fall through.

**Why the wave cannot just take it.** Two owners are involved and one of them is canon. `packages/content/**` is
Content's, and the enum's description cites 05:160; adding categories that canon's list does not carry would make
the schema the place where content vocabulary is invented. **D-508** (05:14) also defers "parking lot, road,
sidewalk, grassy area, trees, sky, and clouds" past v0.1, and 05:364 permits it only "unless assigned" — so this
ask doubles as the assignment question, and only the owner of `docs/context/**` can answer it.

**What ships meanwhile.** `CONTENT-003` Part A — the facade with the doors in it, the forecourt, the bus loop
outside the doors, the notice boards on the facade, and a lot-edge rail to carry the containment gate the sealed
north wall currently carries
([`e2e/visual-smoke.spec.ts:1090-1160`](../../e2e/visual-smoke.spec.ts)). That half needs no schema, no canon and
no renderer change, and it is the half that answers "why is the front door a wall". Part B — six planting records
and their dressing — is withheld until this request is answered.

**If declined.** The entrance stays grey, and `CONTENT-003` records that this was chosen rather than missed: the
deferral is `D-508`'s, and `RNDR-008`'s not-list already refuses trees on the same reading
(`01_sequence.md:146`). The sealed-facade half is not declined by this answer — it has no dependency on the enum,
and a "no" here must not be read as a "no" to Part A.

**Falsifier.** Three enum values that no record uses, or `kind: "generic"` records wearing green remaps through
some new per-record colour field: the second one puts appearance authoring into the shell and ends the vocabulary
question by deleting it.

## 4. State and owners


| Field | Value |
|---|---|
| Raised by | Workflow 6 planning (`docs/ws6`); `CR-6-3` raised post-merge by `WRLD-006`'s smoke evidence (`CONTENT-003`) |
| Raised on | the commit that creates this plan; `CR-6-3` on the branch that books `CONTENT-003` |
| Owners | Content (`CR-6-1`, `CR-6-3`), Renderer (`CR-6-2`) |
| Blocking | no — every packet ships and records |
| Merge of a request | by the owning workstream, in its own packet, on its own branch; this wave never carries it |

## 5. Not requested, and why

Four candidate requests were considered and rejected during the decisions. Listed here so a reviewer can
see the shape of the wave's restraint rather than infer it:

| Candidate | Owner it would have touched | Why no request |
|---|---|---|
| `Backquote → debug` in `DEFAULT_BINDINGS` | Input — **in-wave**, not owned elsewhere | The input package has no row in the ownership table; `D-772` edits it directly |
| `triggerVerb` added to the prop schema so the alarm stops being a keycap | Content + Schema | `D-768`: the executor already accepts an absent verb (`executor.ts:365-368`); duplicating the keycap is the bug, not the fix |
| `quaternionFromYaw` in `packages/shared/src/geometry.ts` | Shared | One local helper in `boot-spawn.ts` is shorter than a contract extension with one caller |
| A pose field on the save (`progress.x/y/z/yaw`) | Shared + Save | `Q3`: this wave keeps saves zone-level; the question goes to Wave 7, and a half-built pose field would change `D-770` |
| The `/tmp` scratch rule in canon 08 | Canon (`docs/context/**`) | `D-773`: scratch hygiene is agent operation; `AGENTS.md` §4 is the agent-facing list, and canon 08 already governs process |

**The rule for a future wave.** A candidate belongs in this table only when the answer is "the request
would buy less than the constraint costs". Everything else is asked, answered and recorded — a declined
request is cheaper than a silent one.

## 6. What this wave leaves open for the owners

- `CR-6-1` changes one line of `packages/content/src/index.ts` and one test: cheap, and it retires a gap
  that three waves have now read past.
- `CR-6-2` changes one interface field and one test in `camera-rig.ts`: cheap too, and it is the only
  thing between "Roger faces the school" and "the frame faces the school".
- `CR-6-3` changes three values in one enum, and it is the cheapest of the three — which is why it is filed
  rather than worked around. The honest one-word answer is either "granted" or "not for v0.1", and both are
  fine: Part A of `CONTENT-003` ships either way, and the only thing the second answer decides is whether the
  first frame has anything green in it.
- All three are written to be answerable with one word on the day the human reads them, and none blocks a
  packet. **A request that cannot be answered with one word is not a request; it is a decision the wave
  should make.**
