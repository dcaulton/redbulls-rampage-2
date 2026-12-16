# 00 — Decisions taken (human, planning session) and how to read Q1–Q13

**Status: ratified.** Q1, Q2 and Q4 were answered by the human; Q3 was resolved by precedent; Q5–Q13 are accepted as
the documented defaults below. The question table in `07_mobile_risks_crs.md` is now a **log**, not a blocker list.
No packet is gated on a question.

| ID | Question (short) | Decision | Consequence |
| --- | --- | --- | --- |
| Q1 | Which four designer basics | **Proportions / colour-material / morphs / outfits** — confirmed | `DSGN-001` ships exactly these four bindings |
| Q2 | `prefab` field vs new content kind | **Optional `prefab` block on the char record**, no new prefix, no 6th schema | `CHAR-002` borrows `char.schema.json` only; `packages/content/src/**` untouched |
| Q3 | WS7 sign-off for `char.schema.json` | **Resolved by precedent**: CHAR-001 (PR #12) already borrowed this schema; `CHAR-002` repeats the same declared borrow in its PR body | No new approval round needed |
| Q4 | Asset location | **`assets/characters/<name>/<name>_body_base.glb`** | `CHRP-003`, `RNDR-002`, CCR-2 all use this path |
| Q5 | Rigid parts cap animation quality | **Accept for v1**; procedural bob/lean on a rigid rig; a skeletal/LOD packet is post-v0.1 | `CHRP-001` emits a rigid hierarchy, no skinning |
| Q6 | Generic identity model | **One record per role + runtime `variantIndex`** | `CHAR-004` writes 4 records; `RNDR-002` caps clones via `variation.maxVariants` |
| Q7 | Mobile scope | **Post-v0.1 only**; the mobile column is a proposal, never canon | `CHRP-004` ships constants + docs, no runtime |
| Q8 | Committed binaries | **Commit them** (small, deterministic) so `char:check` is a real gate | `CHRP-003` commits `.glb` + `.binder.json` |
| Q9 | Draw-call cost of a 16-node rig | **Keep the rig, merge cosmetic parts per outfit** in a later renderer packet if it measures hot | no v1 change; `RNDR-002` reports the count |
| Q10 | Who runs the silhouette test | **The designer's SVG is the check** for v1; no pack rule binds `silhouette` to `prefab` yet | `CHAR-003` cites the test, adds no rule |
| Q11 | `modelStage` promotion | **Own small packet**, after the first approved glb exists | not in this sequence |
| Q12 | Root scripts + CI job | **File XWR-5**; scripts land with `CHRP-001`, the CI job with `CHRP-002` | no agent edits root CI unprompted |
| Q13 | Removing the `assets:validate` loud SKIP | **XWR-2**, not an agent "fix" | `CHRP-003` files it; `tools/ci/skip-gate.mjs` stays no-touch |
| Q14 | Does RNDR-002 (a Renderer-owned packet) stay inside Wave 2, or get handed to the Renderer workstream as an XWR only? | **Stays in Wave 2 as W2-9** — the WS2 plan owns the character path end to end; the packet file still carries the XWR label and the human's gate | `RNDR-002` is QUEUED with a Renderer workstream tag |
| Q15 | Should XWR-1 (`RenderEntity.visualState`) wait for a separate architecture round? | **No** — written as `ARCH-003` (W2-0), independent, off the critical path, and itself the D-811 approval; `visualState` is optional so the field never blocks `RNDR-002` | `ARCH-003` is QUEUED in parallel with `CHAR-002` |

**How future questions should be asked** (so a human can answer them): one sentence of context, a yes/no or an
A-vs-B choice, and a recommended default that the agent will take if the human says nothing. Anything that reads as a
statement is not a question; anything with more than two options belongs in a packet's Notes, not in a batch of Q's.
