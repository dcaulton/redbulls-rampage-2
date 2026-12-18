# TASK PACKET: CHRP-003 — committed assets, manifest and a real `assets:validate`

## Packet ID
CHRP-003

## Workstream
Characters / Models (08:74). Writes `assets/characters/**` (ART-001's tree, on the explicit path list per 08:82) and borrows `tools/asset-manifest/src/{manifest.ts,manifest.test.ts}`.

## Objective
Ship the generated glb files, make them discoverable by the asset manifest, and stop the `assets:validate` gate loud-skipping. `char:check` becomes meaningful the moment these bytes are committed.

## Owned files / paths
- `assets/characters/roger/roger_body_base.glb`, `assets/characters/roger/roger_body_base.binder.json`
- `assets/characters/generic/generic_v1_body_base.glb`, `assets/characters/generic/generic_v1_body_base.binder.json`
- `assets/characters/manifest.json`
- `tools/asset-manifest/src/{manifest.ts,manifest.test.ts}` (borrowed path)
- `docs/packets/CHRP-003.md`, `PACKETS.md`

## No-touch files / paths
- `tools/ci/skip-gate.mjs` — the skip entry is removed only with the human's approval (XWR-2); the agent never edits it
- `packages/content/**` (read only), `packages/render-three/**`, `apps/**`, `tools/charpipe/**` (consumed), `docs/context/**`, `deploy/**`

## Context docs to read
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:419-470 model naming, 06:375-400 budgets)
- Required: `07_TECH_ARCHITECTURE.md` (07:294-313 validation, 07:310 manifest packs)
- Required: `08_AGENT_WORKFLOW.md` (08:74, 08:82, 08:90)
- Planning input: `docs/ws2/03_specs_pipeline.md`, `docs/ws2/00_decisions.md` (Q4, Q8, Q13)

## Canon references
- 06:429 — `art/characters/roger/roger_body_base.glb` naming shape; `assets/characters/` is the repo's mapping (CCR-2)
- Q4 (decided) — asset path `assets/characters/<name>/<name>_body_base.glb`
- Q8 (decided) — binaries are committed, and that is only safe because CHRP-002 makes them deterministic
- Q13 (decided) — removing the `assets:validate` SKIP is an XWR, not an agent "fix"

## Contracts consumed
- `char:build` / `char:check` (CHRP-002) for generation and verification
- `tools/asset-manifest` `ID_PATTERN`, manifest loader, and the validator's entry schema
- the character ids (`char.roger`, `char.generic_v1`) as **asset ids** — one namespace, one record per asset

## Contracts produced or changed
- **Asset-id contract: `char.<name>`** — the same string as the character id, so `charId → assetId` is the identity Q4 fixed.
- **Manifest extension**: `ID_PATTERN` grows `char`; +3 tests (`char.roger` accepted, `char.Roger` rejected, `character.roger` rejected).
- `assets:validate` changes from loud SKIP to a checked gate with 2 entries.
- No `packages/shared/**` change; no content id change beyond the new asset ids.

## Content IDs touched
- New asset ids: `char.roger`, `char.generic_v1`. No content record is edited.

## Deliverable
- Two glb files and two binder files, committed, each the byte-identical output of `char:build` on the current pack.
- `assets/characters/manifest.json` listing both assets with paths relative to the manifest.
- The `ID_PATTERN` change plus three tests; the PR body carries the `pnpm assets:validate` output and the XWR-2 request.

## Acceptance tests
- **Build.** `pnpm char:build` regenerates the committed bytes; `diff` against the working tree is empty.
- **Gate.** `pnpm char:check` exits 0; then `pnpm assets:validate` exits 0 **checked**, 2 entries, 0 issues — no loud SKIP line.
- **Unit.** Manifest tests: `char.roger` accepted; `char.Roger` rejected; `character.roger` rejected; a manifest entry pointing at a missing file is an issue; the binder file is not listed as an asset.
- **Negative.** A hand-edited byte in a glb makes `char:check` exit 2 and name the asset; the asset-manifest validator then reports the hash mismatch (if the manifest carries hashes).
- **Regression.** `pnpm test`, `lint`, typecheck, `pnpm build` chunks unchanged — nothing bundles the binaries yet.

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing (`manifest.test.ts` +3)
- [ ] Integration tests passing
- [ ] Content validation passes (unchanged)
- [ ] Build passes (`apps/web` unchanged; the glbs are not in the bundle)
- [ ] Container build passes — run only if `deploy/**` or build config changes; it should not
- [ ] Playwright smoke passes — n/a, nothing consumes the assets at runtime
- [ ] Debug labels added — n/a
- [ ] Docs updated (packet + tracker; CCR-1/CCR-2 in the body)
- [ ] Smoke screenshot/video — n/a; instead attach the `char:check` and `assets:validate` output
- [ ] No-touch paths untouched — in particular `tools/ci/skip-gate.mjs` is unchanged unless XWR-2 is approved in this PR
- [ ] No new canon invented — the naming follows 06:429's shape and the mapping is filed as CCR-2

## Scope budget
1.5 h. Two generated artifacts, one manifest, three tests, two gate runs.

## Notes / open questions
- **Dependencies.** CHRP-002 (and therefore CHRP-001 + one real prefab). Batch D, parallel with DSGN-002.
- **XWR-2** — asset-manifest `ID_PATTERN` + skip-gate removal; **CCR-1/CCR-2** — 06's `art/characters/` naming maps to `assets/characters/`.
- Commit both the glb and its binder: a glb without a binder is unusable, and a binder without a glb is a lie.
- If the binaries land above ~200 KB each, still commit them and file the size as a note; switching to a build-time generator breaks `char:check` and is a human decision.

## Status

**IN REVIEW** on `task/CHRP-003-committed-assets-manifest`, branched from `main` at `8f428d9` (CHAR-004's
merge, PR #24). Seven files move: two `.glb`, two binders, `assets/characters/manifest.json`, the borrowed
`tools/asset-manifest` pair, and this write-up plus its `PACKETS.md` row.

Two of this packet's own premises are false against the pipeline that actually shipped, and the diff follows
the pipeline rather than the prose: **the four asset paths under "Owned files / paths" cannot exist as
written** (F-1), and one of the two asset ids it names, `char.generic_v1`, **does not exist and is not
derivable from canon** (F-2). The bytes themselves are untouched by these decisions — they are charpipe's
output, unmodified:

- The converter, run directly (the `char:build` / `char:check` root scripts still do not exist — XWR-5,
  PACKETS.md:137): `node --experimental-strip-types tools/charpipe/src/cli.ts --pack packages/content/json
  --out assets --check` reports `0 validation error(s), 0 pack problem(s), 0 file(s) drifted, 0 stale — OK`,
  exit 0, and rebuilding to a scratch directory and `diff -r` against the committed tree shows **no difference
  except `manifest.json`**, which charpipe does not write. See F-1 for the one-word `--out` mistake that makes
  the same bytes read as four drifts.
- `tools/ci/skip-gate.mjs`, `.github/workflows/ci.yml`, `packages/content/**`, `packages/shared/**`,
  `tools/charpipe/**`, `apps/**`, `deploy/**` — untouched, and CI's `assets` step needed nothing: the same
  `pnpm assets:validate` that prints the loud SKIP on `main` prints
  `assets:validate: 1 manifest(s), 2 entry(s), 0 error(s), 0 warning(s)` on this branch. Two stale strings
  that ought to change sit outside the owned files and are filed rather than edited (F-6).

## What landed, and where it differs from the packet

| Packet line | Landed | Why |
| --- | --- | --- |
| `assets/characters/roger/roger_body_base.glb` (13) | same path — 32,448 B, sha256 `59a12939…ced165bc` | unchanged, and byte-identical to a fresh converter run |
| `assets/characters/roger/roger_body_base.binder.json` (13) | `assets/characters/roger/roger_binder.json` — 1,848 B | charpipe names the sidecar `<fileBase>_binder.json` (`tools/charpipe/src/cli.ts:67-68`, `builder.ts:244`); renaming it here would mean committing a hand-edited copy of a generated file — F-5 |
| `assets/characters/generic/generic_v1_body_base.glb` (14) | `assets/characters/generic_hall_monitor/generic_hall_monitor_body_base.glb` — 32,396 B, sha256 `fe95da62…7801d3ec` | the shared body's asset id is the **lowest content id sharing it** (`tools/charpipe/src/validate.ts:192-204`) — F-1, F-2 |
| `assets/characters/generic/generic_v1_body_base.binder.json` (14) | `assets/characters/generic_hall_monitor/generic_hall_monitor_binder.json` — 1,911 B | the same two reasons |
| `assets/characters/manifest.json` (15) | as specced — 2 entries, paths relative to the manifest, 228 B | — |
| `ID_PATTERN` grows `char`; +3 tests (42) | `char` in the namespace list; **+10** tests — 5 namespace, 5 over the shipped tree (file goes 14 → 24) | the shipped tree had never been validated by anything — F-4 |
| "**Asset-id contract**: `charId → assetId` is the identity" (41) | 5 records → 2 assets; the N:1 relation lives in `binder.sourceRecords`, not in an id | the identity holds for Roger, not for a shared base — F-3 |

The manifest, verbatim:

```json
{
  "assets": [
    { "id": "char.generic_hall_monitor", "path": "generic_hall_monitor/generic_hall_monitor_body_base.glb" },
    { "id": "char.roger", "path": "roger/roger_body_base.glb" }
  ]
}
```

Two entries, five character records, 64,844 bytes of geometry.

## The gate that stopped skipping, and the two strings that did not

`assets:validate` is one command: the root script is `pnpm --filter @rbr2/asset-manifest start`, which runs
`tools/asset-manifest/src/cli.ts` anchored at the repo root with default root `assets` (`cli.ts:17-20`). It is
**not** wrapped by `tools/ci/skip-gate.mjs` — PACKETS.md's "Gap found" note is right that the Tooling
validators print their own skip — and the loud skip is the CLI's own line
(`tools/asset-manifest/src/manifest.ts:65-66` and `:146`). Measured, same command both sides:

| | `pnpm assets:validate` output |
| --- | --- |
| `main` (`8f428d9`, no `assets/` tree) | `assets:validate SKIPPED (not a pass): assets/ does not exist yet — no asset manifests to check (owner: ART-001).`, exit 0 |
| this branch | `assets:validate: 1 manifest(s), 2 entry(s), 0 error(s), 0 warning(s)` + `(final manifest schema is owned by ART-001 + CONTENT-001)`, exit 0 |

That is the packet's Objective and its second Acceptance line satisfied exactly — "exits 0 **checked**, 2
entries, 0 issues — no loud SKIP line" — with no edit to `.github/workflows/ci.yml` (whose assets step is
lines 60-61 of that file) and none to `tools/ci/skip-gate.mjs`. Two strings are left stale behind it, both
outside the owned files (line 12-17) or in the one file this packet may never touch (line 20), so they are
filed for the human instead of fixed here:

- `tools/ci/skip-gate.mjs:41-45` still carries an `assets` record reading *"No committed asset pipeline yet —
  assets/ does not exist."* It sits on a path nothing routes through for this gate, but it is the record the
  run summary's skip list is built from, and its sentence is now false. Deleting it is **XWR-2**, unchanged.
- `.github/workflows/ci.yml:60` still titles the step *"Asset manifest validation (skips loudly until
  ART-001)"*. Cosmetic and misleading from this branch onward; the retitling belongs in whichever commit the
  human approves XWR-2 in.

The skip **mechanism** stays, and stays tested: `test/tooling-gates.test.ts:169-176` still asserts
`skipped: true` with an ART-001/CONTENT-001 reason for an absent root — that is ART-001's remaining
`vfx./cue./bark.` half — and `:178-184` only asserts the `SKIPPED (not a pass)` wording *when the repo
default root is absent*. That conditional is why this packet could land 2 real entries without editing the
integration gate at all: the test was written to age out rather than to lie.

## Verification (measured on this branch)

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass — `eslint .`, no diagnostics |
| Typecheck | `pnpm typecheck` | pass — 15 recursive projects + root `tsconfig.tests.json`, no `error TS` |
| Unit | `pnpm test` | pass — **1006** tests / 45 files (`main` at 996; +10, all in `manifest.test.ts`) |
| Integration | `pnpm test:integration` | pass — 39 tests / 6 files, untouched |
| Converter | `node --experimental-strip-types tools/charpipe/src/cli.ts --pack packages/content/json --out assets --check` | pass — 5 records in, 2 built, 3 `sharing a body`, `0 validation error(s), 0 pack problem(s), 0 file(s) drifted, 0 stale — OK`, exit 0 (`--json`: `built 2, nodes 40, triangles 968, bytes 64844`) |
| Converter | same CLI with `--out /tmp/…` (build), then `diff -r /tmp/…/characters assets/characters` | pass — the only difference is `manifest.json`, which the converter does not write; rebuilt hashes equal the committed `fe95da62…` / `59a12939…` |
| Assets gate | `pnpm assets:validate` → `@rbr2/asset-manifest` (CI's assets step) | pass **checked** — `1 manifest(s), 2 entry(s), 0 error(s), 0 warning(s)`, exit 0; the same command on `main` prints `SKIPPED (not a pass): assets/ does not exist yet … (owner: ART-001)` |
| Content | `pnpm content:validate` | unchanged — 12 files, 316 records, 0 errors, 13 warnings (`chars: 5`), 7 schemas |
| Build | `pnpm build` | pass — `rapier-tMBXwmGl.js` 4,336.73 kB and `index-BABwwBF5.js` 822.60 kB, same names as the CHAR-003/004 rows; `find apps/web/dist -name '*.glb'` → empty |
| CI `assets` column | `.github/workflows/ci.yml:60-61` runs `pnpm assets:validate` **unwrapped** | becomes **checked on merge** — the step needs no edit to stop skipping; only its `name:` still promises a loud skip (F-6). The `tools/ci/skip-gate.mjs` `assets` record is a different, still-stale string nothing routes this gate through |
| Container / e2e | | skip — nothing under `deploy/**`, `apps/**` or the runtime loop moved, and nothing renders these files yet |

The load-bearing assertions are not the pass/fail column, they are these three: the manifest's entry set is
**equal to** the set of `*_body_base.glb` files actually on disk (an orphan `.glb` or a dangling entry both
fail); no sidecar appears as an asset (two entries for one pair of bytes makes the halves independently
addressable and free to drift); and each sidecar's `assetId` plus its `sourceRecords` match what the shipped
pack would compile — which is how one entry covering four records stays honest.

## Findings

**F-1 — Q4's path rule cannot be satisfied by a shared base, and `charpipe` already read it that way.** Q4
fixes `assets/characters/<name>/<name>_body_base.glb` with "`<name>` is the charId minus the prefix", so one
word is doing two jobs: name a record, and name a file. The converter implements Q4's shape as
`<asset-root>/characters/<base>/<base>_body_base.glb` (`tools/charpipe/src/cli.ts:63` citing Q4, `:212`
building it) where `<base>` is **the lowest content id in a sharing group** (`tools/charpipe/src/validate.ts:192-204`)
— because after CHAR-004 four records own one body and the body is not itself a record. What landed is
`assets/characters/<assetId minus char.>/…_body_base.glb`: one directory per **asset**, flat under
`assets/characters/`. It keeps Q4's two load-bearing properties — directory name is the asset id, suffix is
`_body_base.glb` per 06:429 — and drops the one the shared-body rule forbids. `assets/characters/generic/…`
is what this packet asked for and what nothing in the pipeline is able to produce.

**F-2 — `char.generic_v1` (lines 38, 47) does not exist and cannot be invented here.** Neither the pack nor
canon names the shared body: `02`'s roster rows are role records, and the converter derives the asset id from
the alphabetically-first generic record, which is `char.generic_hall_monitor`. Line 47's "New asset ids:
`char.roger`, `char.generic_v1`" therefore lands as `char.roger` and `char.generic_hall_monitor`. A versioned
*body* identity separate from the record that lends its name to the file needs a place in the record schema
and a converter change — filed as CCR-3 and CCR-4, not smuggled into a manifest.

**F-3 — line 41's asset-id contract is an identity for Roger and an N:1 map for the crowd.** Five records →
two assets. The manifest holds one entry per asset; the sharing lives in the sidecar's `sourceRecords`.
Measured from the committed file: `char.generic_hall_monitor`'s binder lists
`char.generic_hall_monitor, char.generic_principal, char.generic_student, char.generic_teacher`, carries
`sha256 = fe95da62…7801d3ec` — the hash of the `.glb` beside it — 20 nodes and 6 slots. The new tests assert
both halves, so "one entry" cannot silently decay into "one entry, one record, three missing crowds".

**F-4 — before this branch, nothing had ever validated the shipped asset tree.** `assets/` did not exist, and
every manifest test built its own fixture in `mkdtemp`; `test/tooling-gates.test.ts` drives the same CLI, also
over fixtures. So "discoverable by the asset manifest" had no test behind it, and the only thing between a
renamed `.glb` and a silent hole was the converter's determinism. The five shipped-tree tests close that: ids
well-formed and unique; the entry set **equal** to the `*_body_base.glb` files on disk (an orphan or a
dangling entry both fail); no sidecar listed as an asset; every entry's sidecar present and claiming the same
`assetId`; and the generic's single entry carrying all four `sourceRecords`.

**F-5 — binder filename.** Lines 13-14 say `roger_body_base.binder.json`; charpipe writes `<fileBase>_binder.json`
(`tools/charpipe/src/cli.ts:67-68`, `builder.ts:244`). The committed name is charpipe's: the alternatives were
committing a hand-renamed copy of a generated file — which line 82's own rule condemns — or editing
`tools/charpipe/**` (line 21). Consumers should pair the two files as **siblings of one manifest entry**, which
is what RNDR-002 gets by reading the manifest, rather than deriving one filename from the other.

**F-6 — two stale strings, two missing scripts, and one measured trap.**

- `tools/ci/skip-gate.mjs:41-45` (no-touch) still records `assets: "No committed asset pipeline yet — assets/
  does not exist."` That sentence is now false; deleting the entry is **XWR-2**, unchanged.
- `.github/workflows/ci.yml:60` still titles the step *"Asset manifest validation (skips loudly until ART-001)"*
  — misleading from this branch onward, and not an owned file here.
- Acceptance lines 55-56 name `pnpm char:build` / `pnpm char:check`. **Neither script exists.** CHRP-002
  shipped the CLI and left the root scripts to XWR-5 (PACKETS.md:137), so every converter measurement in this
  write-up went through `node --experimental-strip-types tools/charpipe/src/cli.ts` directly.
- The trap, measured rather than guessed: `--out` is the **asset root**, and charpipe appends
  `characters/<base>/…` itself (`cli.ts:212`). Passing `--out assets/characters` — the natural reading of
  "the directory this packet commits" — makes `--check` report all four files as `committed <missing>` and
  exit 2 on bytes that are, in fact, identical. Whoever wires XWR-5 should write `--out assets`, and the CLI
  could reasonably refuse an `--out` already ending in `characters`.

**F-7 — the manifest carries no hashes, on purpose.** Line 58's Negative test is conditional ("if the
manifest carries hashes") and stays unimplemented. The bytes are already pinned twice: `charpipe --check`
rebuilds and hashes them, and each sidecar's `sha256` is the hash of its sibling `.glb`. A third copy inside
the manifest would have to be re-committed in lockstep every time a slot value moves under ART-001/DSGN-001,
and one stale hash turns a discoverability gate red for the wrong reason. If a tree-level drift alarm is
wanted independent of the pack, the shape is a separate `assets:hash` step reading the sidecars — a decision
for the human, not a field to add quietly.

**F-8 — line 83's size question is moot.** 32,448 + 32,396 bytes of `.glb` (968 triangles, 40 nodes) and
3,759 bytes of sidecar — about a sixth of the ~200 KB *each* the packet feared. Q8's "binaries are committed"
stands, and both pairs are in this commit.

## Definition of done, against what was measured

- **Pass:** lint, typecheck, unit (1006, +10 all in `manifest.test.ts`), integration (39/6 untouched), build
  (same two chunk names as the CHAR-003/004 rows, no `.glb` anywhere in `apps/web/dist`), content validation
  (unchanged 12/316/0/13), and the assets gate going from loud SKIP to `1 manifest(s), 2 entry(s), 0 error(s)`.
- **Pass with a footnote:** "char:check exits 0" is true of the CLI and false of a script that does not exist
  yet (F-6); "Build regenerates the committed bytes, diff empty" is empty except `manifest.json`, which the
  converter does not write.
- **n/a by the packet's own lines 68-70:** container build, Playwright smoke, debug labels, smoke media —
  nothing consumes these files at runtime yet; the substitutes this packet attaches are the `assets:validate`
  and `charpipe --check` outputs above.
- **Respected:** `tools/ci/skip-gate.mjs`, `.github/workflows/ci.yml`, `packages/content/**`,
  `packages/render-three/**`, `packages/shared/**`, `apps/**`, `tools/charpipe/**`, `docs/context/**`,
  `deploy/**` — none appear in `git diff --name-only`.
- **Done here:** this write-up, the `PACKETS.md` row and its gate row. Note the house precedent: CHRP-002's
  F-6 holds that "claiming and transitioning a row is the human's call (08:410)", so the tracker edits are
  offered for the human to revert, and the row is set to `IN REVIEW`, nothing more. XWR-2 and CCR-3/CCR-4 are
  restated below verbatim for the PR body.

## Deliberately not done here

- **No skip-ledger edit and no CI edit** (F-6). XWR-2 stays the human's, and the gate is already checked
  without it.
- **No `asset` reference on any content record, and no schema change.** `packages/content/**` is no-touch
  (line 21) and the `char.` records are Content-owned, so nothing in the content pack points at these two
  files yet. Wiring a record to its asset belongs to ART-001/CONTENT-001 or to RNDR-002, which is the packet
  that has to load them.
- **No manifest schema growth:** no hashes, no `kind`, no `sourceRecords` at the manifest level (F-7). The
  interim contract — `assets/**/manifest.json`, `{ "assets": [ { "id", "path" } ] }` — still belongs to
  ART-001 + CONTENT-001, and the CLI still prints that caveat on a clean run.
- **No loader, no `public/` copy, no `apps/**` change.** `pnpm build` emits the same two chunks as the
  CHAR-003/004 rows and no `.glb` reaches `dist` — which is what line 67 asks for.
- **No `docs/context/**` and no `docs/ws2/**` edit.** Both are outside the owned paths — `docs/ws2/00_decisions.md`
  is planning input the human ratified (PACKETS.md:120-123, Q4 "ratified"), not a file this packet may amend;
  Q4's change is filed as CCR-3 and CCR-4 below instead.

## Context change requests (filed here and in the PR body; `docs/context/**` untouched)

- **XWR-2 — unchanged, still open, and now smaller.** Delete the stale `assets` entry from
  `tools/ci/skip-gate.mjs:41-45` and retitle `.github/workflows/ci.yml:60`; the gate this record protects now
  runs and passes with 2 entries.
- **CCR-1 / CCR-2 — carried from the packet's Notes (81), unchanged.** `06:429`'s
  `art/characters/roger/roger_body_base.glb` maps onto `assets/characters/roger/roger_body_base.glb`;
  `assets/characters/` is the repo's realisation of 06's `art/characters/`. Nothing here re-files them.
- **CCR-3 · `docs/ws2/00_decisions.md` · Q4** (this packet's line 31). Amend the rule to
  `assets/characters/<assetId minus char.>/<assetId minus char.>_body_base.glb`, or record the shared-base
  exception beside it, and retire the `char.generic_v1` example. *Why:* as written Q4 names a tree no
  producer in this repo can emit (F-1, F-2), and the next packet that trusts it — RNDR-002, whose dependency
  list already names CHRP-003 — would resolve a path that does not exist.
- **CCR-4 · `06_AUDIO_AND_VISUAL_STYLE.md` (06:419-470) names no shared body.** Either give the generic body
  its own identity (`generic_v1` as a *body* id, distinct from the record that lends its id to the filename —
  needs a schema field and a converter change) or adopt the rule the code already enforces: *a shared asset is
  named after the lowest content id that shares it* (`tools/charpipe/src/validate.ts:192-204`). *Why:* today
  the file's name is an artifact of alphabetical order, which is stable but silent — and CHRP-003 had to read
  converter source to find out which generic would end up owning the bytes.

## Open questions from the packet, answered

1. *"Dependencies. CHRP-002 (and therefore CHRP-001 + one real prefab)."* Met, and then some: CHAR-003 and
   CHAR-004 both merged, so five prefab-carrying records now compile to the two assets committed here.
2. *"Commit both the glb and its binder."* Done, and now enforced by a test rather than by prose: every entry's
   sidecar must exist and claim the same `assetId`, and no sidecar may appear as an asset of its own.
3. *"If the binaries land above ~200 KB each…"* Moot — 32 KB each (F-8). Committed, deterministic, and checked.
