# docs/packets/

One file per packet: the objective as it was claimed, the paths it owned, what it deviated from, what
it found on the way, and the gate results it actually measured. Written by the agent that ran the
packet, before its PR opened (08:415, AGENTS.md §3).

[`LOG.md`](LOG.md) is the delivery log that used to be prose inside `PACKETS.md` — per-packet gate
measurements, mid-wave workflow decisions, and the history of which gates were allowed to skip.
Current status of every packet is the table in [`../../PACKETS.md`](../../PACKETS.md).

New packets start from [`TEMPLATE.md`](TEMPLATE.md).

## Wave 1 — engine skeleton

| Packet | Landed | What it delivered |
| --- | --- | --- |
| [ARCH-002](ARCH-002.md) | PR #2 | CI on GitHub, PR template, packet template, this tracker (re-scoped from "shared interfaces v0", which ARCH-001 had already shipped) |
| [GRND-001](GRND-001.md) | PRs #3, #4 | Rapier WASM adapter, character capsule, the physics contract's first real implementation |
| [CORE-001](CORE-001.md) | PRs #5, #6 | Fixed loop, event bus, heat, save stack, debug overlay, and `boot()` as composition root |
| [CORE-002](CORE-002.md) | PR #9 | Authority state machine: patrol → suspicious → chase → catch → BUSTED → return |
| [CONTENT-001](CONTENT-001.md) | PR #10 | Content schemas, the validator CLI, north entrance zone data, debug labels |
| [CONTENT-002](CONTENT-002.md) | PR #11 | Hallway blockout data: lockers, fire alarm, bottle-rocket locker, mop bucket, PA speaker |
| [CHAR-001](CHAR-001.md) | PR #12 | `char.roger`: placeholder model data + movement animation stubs |
| [PRNK-001](PRNK-001.md) | PR #13 | Five-stage prank executor + two prank records, and the 13-warning debt ledger |
| [UI-001](UI-001.md) | PR #14 | The notebook HUD as real DOM behind `createDomSurface` |
| [CUT-001](CUT-001.md) | PR #15 | Cutscene manager, simulation pause gate, `cutscene.class_bored` |
| [DEPLOY-001](DEPLOY-001.md) | PR #18 | Dockerfile, nginx config, k8s base + overlays, `docker:build` gate |
| [SMOKE-001](SMOKE-001.md) | PRs #16, #17 | Playwright smoke on the WebGL2 fallback; findings F-1 (free fall), F-2 (favicon), F-3 (no score) |

No packet files exist for **ARCH-001** (the scaffold predates the template) or **RNDR-001a/b**
(render-three shipped before packet files were enforced). Their records are the gate rows and
narratives in [`LOG.md`](LOG.md). `GRND-001b` and `CORE-001b` are written up inside their parent file.

## Wave 2 — character visual pipeline

| Packet | Landed | What it delivered |
| --- | --- | --- |
| [CHAR-002](CHAR-002.md) | PR #20 | `definitions.prefab` — the parameter schema, and the optional `prefab` block on the char record |
| [CHAR-003](CHAR-003.md) | PR #21 | Roger's named-tier prefab, every number cited to a 06 line |
| [CHAR-004](CHAR-004.md) | PR #24 | The generic tier: one shared base plus a closed variation menu, 4 records |
| [CHRP-001](CHRP-001.md) | PR #22 | `tools/charpipe`: prefab → 16-node rigid mesh → `.glb` + binder sidecar |
| [CHRP-002](CHRP-002.md) | PR #23 | Converter strictness, byte-determinism, the CLI |
| [CHRP-003](CHRP-003.md) | PR #25 | Committed `assets/characters/`, the manifest, `assets:validate` as a real gate |
| [CHRP-004](CHRP-004.md) | PR #30 | `CHARACTER_TIER_BUDGET` (inert by design) + the post-v0.1 mobile deck |
| [DSGN-001](DSGN-001.md) | PR #28 | Designer v1a: four controls, JSON I/O, silhouette preview |
| [DSGN-002](DSGN-002.md) | PR #29 | Designer v1b: live glTF preview through the renderer |
| [ARCH-003](ARCH-003.md) | PR #27 | `RenderEntity.visualState` + the slot / attachment / morph vocabularies |
| [RNDR-002](RNDR-002.md) | PR #26 | The renderer's glb path: load, cache, attachments, morph defaults |

## Reading a packet file

Sections are `Packet ID`, `Objective`, `Owned paths`, `No-touch confirmation`, `Context change
requests`, `Cross-workstream requests`, `Acceptance tests run`, `Smoke evidence`, `Definition of
done`, `Notes / open questions` — in that order (the template is locked, 08:178).

Three words carry weight throughout:

- **Deviation** — the diff touched a path the packet did not own, or did something the acceptance list
  did not name. Declared, never folded in silently.
- **Finding** — something true and unwelcome discovered on the way (a contract that cannot express a
  rule, a gate that cannot fail, two tables that will drift). Filed for a human, not quietly fixed.
- **Not run** — a gate that was not executed. Never written as `pass`.
