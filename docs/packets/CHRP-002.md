# TASK PACKET: CHRP-002 — converter strictness, determinism and the `char:build` / `char:check` CLI

## Packet ID
CHRP-002

## Workstream
Characters / Models (08:74) — `tools/charpipe/**`.

## Objective
Make CHRP-001's builder CI-trustworthy: strict validation, byte-identical output, and the two commands the harness runs (`char:build`, `char:check`). Nothing downstream may ship a glb this tool could not regenerate from JSON.

## Owned files / paths
- `tools/charpipe/src/{validate,diff,cli}.ts`, `tools/charpipe/src/*.test.ts`
- `tools/charpipe/fixtures/failing/**`
- `docs/packets/CHRP-002.md`, `PACKETS.md`

## No-touch files / paths
- as CHRP-001, plus `packages/content/json/**` (read-only inputs), `assets/**` (read only, via `--out` into a temp dir), every `tools/**` other than `charpipe`, `docs/context/**`

## Context docs to read
- Required: `06_AUDIO_AND_VISUAL_STYLE.md` (06:375-400 budgets), `07_TECH_ARCHITECTURE.md` (07:294-313 validation discipline, 07:425 manual perf checks until budgets stabilise)
- Required: `08_AGENT_WORKFLOW.md` (08:90, 08:162 incomplete-packet stop, 08:222)
- Planning input: `docs/ws2/06_designer_converter.md`, `docs/ws2/03_specs_pipeline.md`

## Canon references
- 07:294-313 — content is validated by machine, not by eye
- 06:375-400 — the budget numbers the caps below derive from
- 07:425 — perf regressions are manual, so this tool's job is arithmetic, not profiling

## Contracts consumed
- CHRP-001's builder and binder writer; `definitions.prefab` through the repo's `ajv`
- `@rbr2/content` kind table for record discovery

## Contracts produced or changed
- **`char:build [--record <charId>] [--out <dir>] [--json]`** — validate, build, write. Exit 0 with `{ built, skipped, triangles, bytes }`; exit 1 with `file:path: message` per failure.
- **`char:check`** — rebuild into a temp dir and sha256-compare against what is committed. Exit 2 on drift, naming the record and both hashes.
- **Determinism contract**: no timestamps, fixed `asset.generator`, closed-vocabulary insertion order, floats quantised to 1e-4, sorted JSON keys; same input ⇒ byte-identical output.
- **Budget errors** (never warnings): named ≤ 1,500 triangles / generic ≤ 1,000; ≤ 24 nodes; ≤ 9 slots; exactly 4 morph targets; 0 textures; 0 animations; `heightMetres` ∈ [0.6, 2.4] and inside the consistency window.

## Content IDs touched
- None new. Reads every `char.*` record; writes only under `--out`.

## Deliverable
- Validation layer (AJV + semantic rules), a sha256/diff module, a CLI with both commands, failing fixtures for every rejection below, and a determinism test that builds the same prefab twice and compares bytes.
- No committed assets, no renderer work, no scripts beyond what XWR-5 grants.

## Acceptance tests
- **Unit.** Each rejection yields exactly one error: missing `prefab`; `tier`/`rig` mismatch; node name outside the closed list; duplicate slot; colour parse failure; unknown `prefab` key; a generic record whose `proportions`/`slots` differ from the shared base; `heightMetres` outside the window; zero or negative dimension; NaN; degenerate bounds; unresolvable attach socket; > 1,500 triangles; > 24 nodes; > 9 slots; five morph targets; a texture; an animation.
- **Determinism.** Build the fixture twice into two temp dirs → identical sha256. Rebuild after a sha-neutral whitespace change to the input JSON → identical sha256.
- **Integration.** `char:check` exits 0 against a fixture set built by the same tool; exits 2 on a tampered glb and names the record plus both hashes.
- **Regression.** `pnpm test`, `lint`, typecheck (16 projects), `pnpm build` chunks unchanged.
- **Manual/smoke: none** — no committed assets yet.

## Definition of done checklist
- [x] Lint passes — `pnpm lint` (`eslint .`) rc 0. Note `@rbr2/charpipe` has **no** `lint` or `test` script of its own, so `pnpm --filter @rbr2/charpipe lint` fails with `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL`; the gate is the root script (F-6).
- [x] Typecheck passes — `pnpm typecheck`: 15 workspace projects report `Done`, 0 `error TS`; the root `tsconfig.tests.json` project run alone rc 0.
- [x] Unit tests added and passing — charpipe is 162 tests / 6 files: cli 58, builder 32, gltf 27, **validate 20 (new)**, binder 17, **diff 8 (new)**. `cli.test.ts` went 27 → 42 `it` blocks (450 → 798 lines).
- [x] Integration test added (`char:check` drift) and passing — clean-tree no-drift, byte-tamper drift naming record + file + both hashes, missing file, and `--only` never calling untouched files stale.
- [x] Content validation passes (read-only inputs, unchanged) — `10 file(s), 242 record(s), 0 error(s), 13 warning(s)`, byte-identical to the line CHAR-003 recorded; nothing under `packages/content/json/**` was written.
- [x] Build passes (chunk set unchanged) — `rapier-tMBXwmGl.js`, `index-BABwwBF5.js`, `three.webgpu-B9lQDcGy.js` + one css; the first two carry the same hashes CHAR-003 recorded, so the set is provably unchanged.
- [x] Container build passes — n/a
- [x] Playwright smoke passes — n/a
- [x] Debug labels added — n/a (no runtime surface touched)
- [ ] Docs updated (packet + tracker; CCR-1 in the body) — this file is updated below and no context-doc change was needed, so no CCR is filed; the `PACKETS.md` rows are deliberately left alone, because claiming and transitioning a row is the human's call (08:410) — see F-6.
- [x] Smoke screenshot/video — n/a (nothing visible changed)
- [x] No-touch paths untouched — `git status` lists only `tools/charpipe/**` and this file; `packages/content/json/**`, `assets/**` and every other `tools/**` are unmodified, and the test suite writes only into temp dirs.
- [x] No new canon invented — the budgets were already cited by CHRP-001; the one rule this packet had to choose between two texts cites 06:46 (F-1), and 1e-4 quantisation remains engineering, documented as such.

## Scope budget
1.5 h. One validation module, one diff module, a CLI, ~14 tests.

## Notes / open questions
- **Dependencies.** CHRP-001 **and** one real prefab (CHAR-003 or CHAR-004). Batch C — serial.
- **XWR-5** (root scripts + a CI job running both commands) is filed, not applied; the CLI must work through `pnpm exec` inside the tool either way.
- Flaky determinism is usually a float that went through `Math` differently or an object key order leak: fix the source, never pin the hash in a test. **Answered:** neither source can slip through unnoticed now — the tool is asserted byte-identical across two temp-dir builds of the same records *and* across two different formattings of the same source JSON, and no test pins a hash literal.

## Status
**Complete on this branch; not claimed in `PACKETS.md`** (the reason, and the two stale rows that need the human's decision, are F-6). Every acceptance line below is a measured number from this branch, not an intention.

The scope budget asked for "one validation module, one diff module, a CLI, ~14 tests". What landed is 442 lines of new module code (`validate.ts` 358, `diff.ts` 84) plus 136 added and 47 removed in `cli.ts` (532 → 621 lines), and charpipe's suite going **103 tests → 162** — 59 added (31 in `cli.test.ts`, 20 in `validate.test.ts`, 8 in `diff.test.ts`). The gap is the difference between one test per bullet of the Acceptance list and one per rule that can actually fail: the list's twenty clauses arrive in schema-side / emitted-side pairs (a prefab that declares too much, a document that grew a texture), and the cases no JSON can carry need module-level assertions instead of fixtures.

## Verification (measured on this branch)

| Gate | Measured |
|---|---|
| `pnpm lint` (`eslint .`) | rc 0 |
| `pnpm typecheck` | 15 workspace projects `Done`, 0 `error TS`; `tsc --noEmit -p tsconfig.tests.json` rc 0 |
| `pnpm test` | 45 files, **991 tests passed** — charpipe's 162 among them |
| charpipe alone (`vitest run tools/charpipe`) | **162 / 162**, and 0 `/tmp/charpipe*` directories left behind |
| `pnpm content:validate` | `10 file(s), 242 record(s), 0 error(s), 13 warning(s)` — the same line CHAR-003 recorded; inputs read, never written |
| `pnpm build` | success in 1.89 s; `index-DsvRwXOX.css`, `three.webgpu-B9lQDcGy.js`, `index-BABwwBF5.js`, `rapier-tMBXwmGl.js` — the last two hashes are the ones CHAR-003 recorded, so the chunk set is unchanged by proof, not by inspection |

What the packet added, all inside the owned paths:

- **`src/validate.ts`** (new, 358 lines) — `inspectRecord` (one record → skip / invalid / convertible), `resolveGenericBases` (06:81), `checkNodeVocabulary` (06:64-65, asserted on the node list the builder actually emitted), `checkEmittedFeatures` (06:84-85's "0 textures; 0 animations" plus 06:83's "no NaN; non-degenerate bounds", all read off the finished document: no material may reference a texture, no animation, and every referenced `POSITION` accessor carries bounds that are finite, the right arity for its `type`, and ordered). Family 1 (AJV) gates the line: after a prefab fails its schema, every semantic rule is reading a shape that does not exist, so the cascade is cut rather than reported (`validate.ts:17-23`).
- **`src/validate.test.ts`** (new, 344 lines, 20 tests) — the above at module level, including the cases no JSON can carry.
- **`src/diff.ts`** (new, 84 lines) / **`src/diff.test.ts`** (new, 128 lines, 8 tests) — `hashOf` / `hashFile` (sha256 over bytes; a missing file is `null`, never a zero hash; bytes never folded through a string encoding), `driftOf` (record, path relative to `--out`, committed hash, rebuilt hash), `formatDrift` (all four on one line).
- **`src/cli.ts`** (+183) — the validation layer wired into the run so a rejection can never reach disk, `--check` (rebuild in memory, compare with the committed tree, report stale and missing files, write nothing, exit 2), the `--json` summary `{ built, skipped, triangles, bytes }` plus detail, `--record` accepted as the documented alias of `--only`, and the `--pack` fix (F-2).
- **`src/cli.test.ts`** (450 → 798 lines, 27 → 42 `it` blocks, 27 → 58 tests once the per-defect loop expands) — flag parsing for both spellings of every flag and for the two path flags, one error per rejection, the three `06:81` outcomes, the exit-code tri-state, drift detail, determinism, whitespace-independence.
- **`fixtures/failing/`** (new, 17 single-defect packs) and **`fixtures/skipped/no_prefab/`** (new, 1 pack). CHRP-001's own fixture — `fixtures/prefabs.json`, loaded through `src/fixtures.ts` — is byte-for-byte unmodified, so every assertion built on it still holds unedited.

Against the packet's four acceptance lines:

- **Unit, one error per rejection.** 17 on-disk packs — sixteen carrying a single record named after the defect, one carrying two — each generated into its own test, `rejects <defect> with exactly one error and writes nothing`, guarded by `has enough fixtures to be worth sweeping` so the sweep cannot hollow out unnoticed; the clauses JSON cannot express are module-level tests. The two places where the packet's list and the implementation genuinely differ are F-1 and F-3 — they are decisions, not gaps.
- **Determinism, both halves.** Two builds of the same records into two temp dirs compared file-by-file over the whole output tree, and a compact-written pack against a two-space-indented pack of the same records: identical bytes, which is the "rebuild after a sha-neutral whitespace change" clause asserted head-on.
- **Integration, `char:check`.** A tree the tool just wrote reports no drift; a single trailing byte appended to a committed `.glb` — a tamper the glTF framing still tolerates, so only the hash can see it — reports exactly one drift entry carrying `assetId`, the file path, `committed`, `rebuilt` (`06:91`); a deleted committed file is reported as missing, not as a mismatch; and a `--only` run never calls a file it did not rebuild stale.
- **Regression.** The table above.

## Findings

**F-1 — "missing `prefab`" is a skip, not a rejection: the packet's unit line contradicts 06:46, and 06:46 won.**
The Acceptance list asks for "exactly one error: missing `prefab`". 06:46 defines the tool's inputs as "every `char.*` record … that carries a `prefab`", and CHRP-001 had already written the reason into `builder.ts:875-877`: a pack is allowed to hold a character before anyone has authored its body, and the CLI counts those under `skipped`. Treating an unauthored body as a rejection would mean a character can never enter the pack except in the same commit that authors its body and clears the builder — a worse workflow for no validation gain. So `inspectRecord` keeps both halves of the rule: a scan *skips* a bodyless record (a `prefab` present and `null` is the same case — a pack carrying a placeholder is ordinary), while `--record` / `--only` naming that record *does* produce exactly one error, because "build this one" was answered with nothing. `fixtures/skipped/no_prefab/` carries the rule, its `_comment` states both halves, and the sweep asserts its id appears under `skipped` and never in a failing run. No context-doc change is requested: the packet text is the imprecise side, not the canon.

**F-2 — `--pack <dir>` was advertised by `--help` and did nothing, so the run built the *content* pack and reported success.**
At the parent commit `parseArgs` had a `flag()` helper — which is how `--out` and `--schema-dir` already consumed their values — but the pack came only from `firstPositional`, and `firstPositional` steps over the argument following any flag that is not in `BOOLEAN_FLAGS` (`json`, `check`, `help`, `h`). `--pack` was not in that set, because it was not a flag, so `char:build --pack /tmp/fixtures` stepped over *both* `--pack` and `/tmp/fixtures`, found no positional, and resolved the pack to `DEFAULT_PACK` = `packages/content/json`. The tool then rebuilt the real content records into `--out`, printed the ids it had actually built, and exited 0: a documented input flag whose only effect is to be skipped, failing as a success. The inline spelling `--pack=/tmp/x` happened to work — an inline value is not stepped over — which is the spelling nobody writes in a ticket. Fixed by reading `--pack` through the same `flag()` helper and letting it outrank a leftover positional. `cli.test.ts` now pins all four shapes: `--pack <dir>`, `--pack=<dir>`, `['--pack','/tmp/p','--out','/tmp/o']` keeping the two paths apart, and `['/tmp/q','--pack','/tmp/p']` → `/tmp/p`. It survived CHRP-001 because every run-level test builds its `Args` object directly and never passes through `argv` — so a flag-parsing hole had nothing but `--help` to contradict it, which is why the new assertions are parse-level ones.

**F-3 — three emitted-feature clauses have unit coverage and no on-disk fixture, by necessity.**
`checkEmittedFeatures` refuses a document whose material references a texture, refuses any animation, and refuses `POSITION` bounds that are absent, non-finite, the wrong arity for the accessor's `type`, or inverted. A `fixtures/failing/` pack per clause is impossible rather than awkward: `prefab.json` permits no `textures` / `animations` key and the builder never emits either, so no legal record can produce the defect — a fixture for it would have to be a hand-edited *built asset*, which is a different kind of file from what that directory holds — and NaN / inverted bounds are not JSON-representable at all, so such a pack cannot be parsed, let alone validated. They are asserted where they can be: `refuses a document that grew a texture or an animation by hand`, `refuses bounds that are not finite numbers`, `refuses bounds that do not match the accessor type`, `refuses inverted bounds — the float-encoding defect class`. The packet's four budget bullets — "> 1,500 triangles; > 24 nodes; > 9 slots; five morph targets" — have no fixtures for a related reason: the vocabularies are closed, so a record cannot name a tenth slot or a fifth morph, it can only duplicate one, which is `duplicate_slot`'s case; and the triangle and node caps are properties of the built document rather than of any field a designer writes. They are enforced in `checkBuiltAsset` and tested there — `builder.test.ts:156` pushes `asset.triangles` past `BUDGET.namedTriangles` and asserts the report — which is F-4's layer, not a gap in this one.

**F-4 — triangle / node / morph / height budgets stay in CHRP-001's layer.**
`namedTriangles 1500`, `genericTriangles 1000`, the node count, `SLOT_NAMES`, the four morph keys and the `heightMetres` window are defined in `builder.ts:111-117` and enforced by `checkBuiltAsset` (`builder.ts:1040` — "measured on the built asset rather than the prefab"), covered by `builder.test.ts`. `validate.ts:22-23` says the same thing from the other side in its header: budgets are among "the cases JSON cannot carry", which are module-level rather than fixture-level. What this packet added on that axis is only what cannot be known before the document is finished.

**F-5 — a rejected pack reaches nothing on disk, and `generic_body_divergent` is the fixture that proves the failure unit is one record.**
There is exactly one writer, `finishAsset`, and it is reached only after a record passes validation; the set of pre-existing output files is snapshotted before the first write, so an aborted run also cannot delete a committed file. The per-defect test asserts the rejection is surgical — `problems` empty (the pack was not refused), `issues` of length 1 whose `record` belongs to that pack, `built.length === records - 1`, and no output directory at all when nothing built. The one deliberate wrinkle is `generic_body_divergent`, the only two-record pack, because a second generic body takes two to mean anything: its defective record is refused and its healthy sibling still ships, which is the packet's per-record failure granularity asserted rather than assumed — and it is the only failing pack where anything reaches disk.

**F-6 — the tracker does not reflect this work, and the CI job XWR-5 asked for cannot be written as specified.**
Two things for the human, neither of them mine to decide.
1. `PACKETS.md` still shows W2-4 / CHRP-001 as **QUEUED** (`PACKETS.md:130`) although its code is committed, and W2-5 / CHRP-002 as **QUEUED** (`:131`) although this packet is complete. Claiming a packet and transitioning a row is the human's call (08:410, restated in the tracker's own batch note), CHRP-002 is Batch C while three Batch B rows are still unclaimed (`:120`), and every `IN REVIEW` row carries a branch name a packet file cannot know. This packet's owned-paths line does list `PACKETS.md`, so leaving it alone is a judgement about status, not a misunderstanding about ownership — and it is the one Definition-of-done row above left unticked.
2. `@rbr2/charpipe` declares `typecheck` and `start` but **no `lint` and no `test` script**, so `pnpm --filter @rbr2/charpipe lint` and `pnpm --filter @rbr2/charpipe test` both die with `ERR_PNPM_RECURSIVE_EXEC_FIRST_FAIL` — a CI job written against the obvious per-package invocation fails for a reason that has nothing to do with the code. What works today is root `pnpm lint`, root `pnpm test`, `pnpm exec vitest run tools/charpipe`, and `pnpm exec tsc --noEmit -p tools/charpipe/tsconfig.json`. Adding the two scripts is a one-line change to `tools/charpipe/package.json`, an owned path of this packet — but root scripts are exactly what XWR-5 exists to grant, so it waits for that.

## Deliberately not done here
- No committed assets, no writes under `assets/**`, no manifest work — CHRP-003.
- No root `char:build` / `char:check` scripts, no CI job: XWR-5 is still "filed, not applied" (Notes 2), and F-6.2 records precisely what it must add.
- No renderer, no DSGN-002 surface, no `docs/context/**` edit — and therefore no CCR to file.
- No `PACKETS.md` edit (F-6.1).
- A budget failure is a design conversation (Q9), not something an agent "fixes" by deleting parts.