# 02 — The three Architecture-owned asks open at the close of sub-wave 3A

`INP-001` merged as PR #38 (`30ed8ff`) and closed 3A, and it left three things that are **not this workstream's
to decide**. They were scattered across a packet's findings list and one PR body; this file is their register,
with the evidence and the exact replacement text, so the decision can be made in one sitting.

Nothing here edits `docs/context/**` (D-807, 08:417) and nothing here edits `packages/shared/**` (D-813). The
field names below are the ones `docs/context/08_AGENT_WORKFLOW.md` mandates for a **Context Change Request**
(08:261-273) and a **Cross-Workstream Change Request** (08:294-306); this file is the durable copy of what those
PR-body sections already carried, and each entry is mirrored in its PR body too.

## Classification, and why the three are not all the same kind

| Kind | What it can change | Who decides |
| --- | --- | --- |
| **CCR** | A section of `docs/context/*.md`. Agents propose text; only the owner applies it. | Human project owner (D-807) |
| **XWR** | A path outside the filing packet's owned list — here, `packages/shared/**`. | Human approval (08:82, D-811) |
| **PAC** | A packet's own text — its Contracts or Acceptance bars. Not context, but Architecture re-issues packets. | Architecture |

Framing them this way matters: **only one of the three is a context change request.** An earlier draft of
`INP-001`'s PR body called all three context change requests and cited the `packages/shared/src/input.ts` ask as
"finding 3". That was wrong twice over — `INP-001`'s finding 3 is the pause-gate placement of the `input`
system, and the same paragraph named `IInput.getActions()`, **a method that does not exist anywhere in this
repository** (`grep -rn getActions packages/ test/ --include=*.ts` → no matches). `IInput` is
`beginTick` / `value` / `held` / `pressed` / `released` / `attach` / `detach`
(`packages/shared/src/input.ts:69-83`). CR-2 states the same concern against the real surface.

## At a glance

| ID | Kind | Target | Ask in one line | Blocking |
| --- | --- | --- | --- | --- |
| **CR-1** | PAC | `docs/packets/INP-001.md` Contracts + Acceptance bars | Replace an acceptance bar no implementation can clear with the adjacent observable the parity gate already pins. | No — merged; blocks nothing, misleads the next reader |
| **CR-2** | CCR **+** XWR | `docs/context/07_TECH_ARCHITECTURE.md` §Input abstraction **and** `packages/shared/src/input.ts:69-83` | Give the tick/edge lifecycle a canonical home. `beginTick()` appears in **no** context doc today. | No, but `PLY-004` is the first consumer and `PLY-003` the second |
| **CR-3** | Confirmation (likely already answered) | `docs/ws3/00_decisions.md` D-730 / D-737 | Confirm the adapter's DOM surface — a `{ passive: false }` `wheel` subscription and `preventDefault` on bound sources — sits inside D-737, and record the `preventDefault` policy, which is user-visible and uncanon'd. | No |

---

## CR-1 — the sub-frame press/release bar is unachievable, and should be amended

- **Doc:** `docs/packets/INP-001.md`
- **Section:** "Contracts" (the `Edge semantics are MockInput's` bullet) and "Acceptance tests" (the
  `keyboard-mouse.test.ts` bullet).
- **Proposed change:** replace two sentences, quoted and replaced verbatim below.
- **Reason:** the bar describes an event log neither implementation keeps, and the parity gate proves the
  disagreement rather than the assertion. Recorded as finding 1 in the same file.
- **Blocking:** no. `INP-001` merged; this is about what the next reader of the packet believes is guaranteed.

### What the packet says today

The Contracts bullet — finding 1 cites it as "lines 186-189"; on `main` at `30ed8ff` it is
**`docs/packets/INP-001.md:189-192`**:

> - **Edge semantics are `MockInput`'s**: `pressed`/`released` are defined relative to `beginTick()`, so
>   a key that goes down and up between two ticks still produces exactly one press and one release
>   (`beginTick()` is what snapshots previous state). If the two implementations disagree, `MockInput`
>   is right and the adapter changes.

The Acceptance bullet — finding 1 cites "line 204"; on `30ed8ff` the clause is **`INP-001.md:207`**:

> it comes up; **a key down *and* up between two ticks yields one press and one release**; a `keydown` aimed at
> a text-input-like target is ignored; …

That file carries the findings and the verification record in one body, so those numbers drift a line or two
whenever its status section is edited — quote the sentences, not the numbers.

### Why it cannot be met

`MockInput` keeps exactly **one** `previousBooleans` snapshot per action
(`packages/testing/src/mock-input.ts:35,56,136-142`). A value set `true` then `false` inside a single interval
never entered the past snapshot, so it reports `held/pressed/released = false/false/false` — and
`KeyboardMouseInput` matches it, because the constraint that governs is the sentence immediately after the
impossible one: *"If the two implementations disagree, `MockInput` is right."* The parity gate therefore pins the
**agreement** (`test/input-mock-parity.test.ts:219-239`) instead of the packet's sentence, and the strongest
observable available to it is: a source **held across an interval yields exactly one `pressed` and zero
`released` until the next `beginTick()`**.

Nothing usable is lost. A tap shorter than one 60 Hz fixed interval is a tap the fixed loop could not have
stepped either, so no consumer could ever have read it.

### Proposed replacement text

Contracts bullet, second sentence:

> `pressed`/`released` are defined relative to `beginTick()`, which snapshots the previous level — so an action
> is observable through its edges only if it is held across at least one `beginTick()`. A press that begins and
> ends inside one interval is invisible to **both** implementations, and the parity gate asserts that blindness
> rather than working around it. If the two implementations disagree, `MockInput` is right and the adapter
> changes.

Acceptance bullet, replacing the bold clause above:

> a source held across three `beginTick()` calls yields exactly one `pressed` and zero `released`, and the
> release is reported on the first tick after it comes up; a key down *and* up between two ticks reports
> `held`/`pressed`/`released` all false, identically in `KeyboardMouseInput` and `MockInput`; …

---

## CR-2 — the tick/edge lifecycle has no canonical home (CCR + its shared-interface pair)

- **Doc:** `docs/context/07_TECH_ARCHITECTURE.md`
- **Section:** "Input abstraction" (07:223-226), read with "Skip safety" (07:144) and the boot order
  ("Initialize input and UI shell", 07:127).
- **Proposed change:** add the five lifecycle rules below to that section — exact text proposed.
- **Reason:** `INP-001` had to derive these rules from `MockInput`'s source and `boot.ts`, because no context
  doc states them — `grep -rn beginTick docs/context/` returns **nothing**. Outside packet files the rule appears
  in exactly three places: one clause of D-737 (`docs/ws3/00_decisions.md:217`), `INP-001`'s own row in
  `docs/ws3/01_sequence.md:57`, and two lines `INP-001` itself wrote into `docs/STATE_OF_THE_GAME.md:45,81`.
  Everything it currently exists in was written by the packet that needed it.
- **Blocking:** no — `INP-001` shipped with the rules implemented and tested. But `PLY-004` injects `IInput`
  next and `PLY-003` reads `value("look")` after it, so a wrong assumption stops being a documentation bug at
  that point.

### What 07 says today, in full

> Input abstraction
>
>     Actions: move, look/orbit, jump, climb, vault, interact, prank, throw, aim, ride, hop, skip, pause, debug.
>     Input package emits action state; game systems consume actions, not raw keys.

That is the entire canonical input contract: an action list and one ownership rule. Everything `INP-001`
actually had to honour — who advances the tick, what happens during a pause, when a per-tick delta resets — is
absent, and its `IInput` doc-strings do not cover it either
(`packages/shared/src/input.ts:69-83`): `beginTick()` carries `/** Called once per simulation tick so edge
detection is tick-stable. */`, `pressed`/`released` carry their tick-scoped definitions, and **`value()` carries
no comment at all** — nothing says it is an accumulator, or who resets it, or when.

### Proposed addition to 07 §Input abstraction

> - **The tick belongs to the fixed loop.** `beginTick()` is called exactly once per simulation tick, by the
>   composition root (`apps/web`), never from a render callback. Action edges are defined between consecutive
>   `beginTick()` calls, so a press that begins and ends inside one interval is not observable — by design.
> - **Input is not paused with the simulation.** The input system runs outside the cutscene/pause gate, so
>   pausing physics neither freezes held levels, retires an edge, nor leaves a key stuck down across a timeline
>   (this extends 07:144's skip safety, which already requires polling to continue).
> - **Analogue values are per-tick integrals.** `value("look")` and the wheel delta report what accrued since
>   the last `beginTick()` and read zero immediately after one. Direction (`move`) is a level, not an integral.
> - **One DOM reader.** Only `packages/input` attaches DOM listeners; everything else consumes actions
>   (D-737). Concrete-class extras that are not actions — `wheelDelta()`, `stats()` — stay outside `IInput`.
> - **The mock is the contract.** Where `@rbr2/testing`'s `MockInput` and a real adapter disagree, `MockInput`
>   is authoritative, and the parity gate is the arbiter.

### Paired cross-workstream request (the code-side of the same rule)

- **Path:** `packages/shared/src/input.ts` (`IInput`, 69-83)
- **Requested change:** extend the doc-comments — annotate `beginTick()` with "called once per fixed-loop tick
  by the composition root, outside the pause gate; also zeroes per-tick integrals", and give `value()` the
  missing comment ("levels are current; `look` is the integral since the last `beginTick()`"). No signature,
  no member, and no `ActionValueMap` key changes.
- **Owning workstream:** Architecture (D-813).
- **Reason:** 07 is where a designer or a new packet reads the rule; the interface is where a `PLY-004` author
  reads it at the moment of writing code. One without the other leaves the wrong half.
- **Blocking:** no.
- **Proposed owning packet:** none needed — four comment lines inside an existing Architecture-owned file; if
  it is preferable bundled, it fits the next `ARCH-00x` shared-contract sweep.

---

## CR-3 — is the adapter's DOM surface inside D-737? Confirm, and record the `preventDefault` policy

- **Doc / decision:** `docs/ws3/00_decisions.md` — **D-730** (the mouse orbits, the wheel zooms, nothing else
  moves the camera) and **D-737** (`@rbr2/input` is the only place a DOM event is read).
- **Section:** D-737's *Rule* paragraph, and 07 §Input abstraction for the policy half.
- **Ask:** a confirmation first, and a one-line canon addition second. This is the least of the three asks and
  may need no edit at all.
- **Reason:** the two halves are different in kind — see below.
- **Blocking:** no. `INP-001` shipped, and `PLY-003` is downstream of the answer, not upstream of a blockage.

### Half one — the `wheel` subscription. Probably already answered; say so on the record.

`INP-001`'s draft PR body flagged that the adapter subscribes to `wheel`, while the packet's bullet read
"`attach(target)` subscribes to **pointer** + key events". Two things make that a non-issue, and neither is in
`docs/context/**`:

- D-730 already claims the wheel for camera distance, and D-737 already says `packages/input` is **the only
  place a DOM event is read** — so a wheel listener in any *other* package would be the violation, not this one.
- The wheel deliberately has **no action**: `ActionValueMap` has no `zoom` key, D-737 says so and records why
  ("adding a key to `ActionValueMap` would break every hand-written action map in the repo for a non-gameplay
  concern"), and `bindings.ts:18-20` documents `wheelAxis` as "a legal source kind that no shipped binding
  uses", with `bindings.test.ts:78-84` pinning exactly that. The wheel leaves the package through the
  concrete-class accessor `wheelDelta()`, and `event-source.ts:28-29` records the one mechanical reason the
  listener must exist as written: a passive `wheel` listener cannot call `preventDefault`.

**Requested confirmation:** that D-737's "only place a DOM event is read" is read as *authorising*
`@rbr2/input` to subscribe to `wheel`, `blur`, `visibilitychange` and `pointerlockchange` — not just pointer and
key events — and that a non-action DOM source may leave the package through a concrete-class accessor. If that is
already the intent, one sentence appended to D-737's Rule closes this half.

### Half two — the `preventDefault` policy, which is user-visible and is in no canon

The adapter calls `preventDefault` on bound key sources (`keyboard-mouse.ts:464,490`, counted in `stats()`) and
on the wheel, and it refuses when the source is unbound (`keyboard-mouse.ts:449`). The rule it follows is
`INP-001`'s own bullet, not context: *"No `preventDefault` on anything unbound, and never when the event target
is an `input`, `textarea` or `contenteditable` — the debug overlay is DOM and will be focused."*

That is a decision about what the browser is still allowed to do while the game has focus: whether `F5`,
`Ctrl+R`, `Ctrl+W` and `Ctrl+Tab` are eaten, whether the page scrolls behind the canvas, whether `Ctrl`+wheel
zooms the browser. Nothing in `docs/context/**` states it; `07:144` covers pause/skip only. It is recorded here
rather than invented into a packet. If Architecture considers it already settled, the answer is "no objection"
and this entry closes.

---

## What is deliberately **not** asked for

Listing the near-misses keeps the next packet from re-litigating them:

- **No `zoom` key in `ActionValueMap`, and no `InputAction` for the wheel.** D-737 decided against it and
  `bindings.test.ts:78-84` defends the decision. `PLY-003` consumes `wheelDelta()`; if it later needs the wheel
  as an action, that is a new decision, not drift from this one.
- **No gamepad.** `07:54` names gamepad mapping in the directory comment; nothing in Wave 3 asks for it, and
  `InputBindingKind` is `key | mouseButton | wheelAxis` (`bindings.ts:31`). Adding a kind is an XWR with a test
  budget attached.
- **No `IInput` signature change and no new member.** CR-2's code half is comments only. `getActions()` — named
  in one draft of `INP-001`'s PR body — is not requested and does not exist; a consumer that thinks it needs one
  should read this file before asking.
- **No change to the pause-gate placement of the `input` fixed-loop system** (`INP-001` finding 3). That is a
  shipped, tested, deliberate arrangement `boot.test.ts` pins; CR-2 asks only that the reasoning get written down.
- **No context-doc edits by this branch.** The point of a register is that it changes none of them.

## How to answer each one

| ID | The answer that closes it | What happens next |
| --- | --- | --- |
| CR-1 | Apply the two replacement sentences to `INP-001.md`, or re-issue that Contracts/Acceptance text in the next Wave 3 packet refresh. | Nothing to implement — `test/input-mock-parity.test.ts:219-239` already asserts the amended bar. |
| CR-2 | Apply the five bullets to 07 §Input abstraction, and say whether the `input.ts` comment patch is Architecture's to make or is granted to a named packet. | Docs-only. The next packet quotes 07 instead of reading `MockInput`'s source. |
| CR-3 | One sentence appended to D-737's Rule ("…including `wheel`, `blur`, `visibilitychange`, `pointerlockchange`; non-action sources leave via concrete-class accessors"), plus one line on `preventDefault` scope — or "no objection, D-737 covers it". | Closes the last open item from `INP-001` other than the human manual run. |

None of the three blocks `PLY-002`, the current packet. All three are cheaper to settle now than after
`PLY-004` and `PLY-003` have each independently guessed at the lifecycle.

## Provenance

| Filed where | What |
| --- | --- |
| `docs/packets/INP-001.md` §Findings 1, 4, 5 | The underlying observations, written by the implementing branch. |
| `INP-001`'s PR body, §Context change requests | The first filing of all three — including the two errors corrected in §Classification. |
| `docs/ws2/07_mobile_risks_crs.md`, the CCR and XWR registers | The format precedent this file copies. |
| `docs/context/08_AGENT_WORKFLOW.md` 08:261-273, 08:294-306 | The mandated field names for each kind of request. |

Every line reference was read off `main` at `30ed8ff` on 2026-12-20. Where `docs/packets/INP-001.md` is quoted,
finding 1's own numbers are given alongside the current ones — that file has grown since the findings were
written, so the offsets differ.


