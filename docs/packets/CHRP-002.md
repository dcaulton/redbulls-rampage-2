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
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration test added (`char:check` drift) and passing
- [ ] Content validation passes (read-only inputs, unchanged)
- [ ] Build passes (chunk set unchanged)
- [ ] Container build passes — n/a
- [ ] Playwright smoke passes — n/a
- [ ] Debug labels added — n/a
- [ ] Docs updated (packet + tracker; CCR-1 in the body)
- [ ] Smoke screenshot/video — n/a
- [ ] No-touch paths untouched
- [ ] No new canon invented — thresholds cite 06:375-400; 1e-4 quantisation is engineering and is documented as such

## Scope budget
1.5 h. One validation module, one diff module, a CLI, ~14 tests.

## Notes / open questions
- **Dependencies.** CHRP-001 **and** one real prefab (CHAR-003 or CHAR-004). Batch C — serial.
- **XWR-5** (root scripts + a CI job running both commands) is filed, not applied; the CLI must work through `pnpm exec` inside the tool either way.
- Flaky determinism is usually a float that went through `Math` differently or an object key order leak: fix the source, never pin the hash in a test.
- A budget failure is a design conversation (Q9), not something an agent "fixes" by deleting parts.