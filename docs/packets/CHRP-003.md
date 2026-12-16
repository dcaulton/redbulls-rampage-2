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