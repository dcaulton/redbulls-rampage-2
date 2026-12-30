# Redbulls Rampage 2

A browser game: arcade stealth in a school, played as Roger the orangutan, pulling pranks and
dodging teacher authorities. Rendered with Three.js (WebGPU, WebGL2 fallback), simulated with Rapier,
authored as JSON content, deployed as a static container.

"Redbulls Rampage 2" is an internal codename and must never appear in a public build
([project brief](docs/context/00_PROJECT_BRIEF.md), IP note).

## Sixty seconds

```bash
pnpm install
pnpm dev                 # the game            -> http://localhost:5173
pnpm dev:designer        # character designer  -> http://localhost:5174
```

Every other command — gates, the model converter, the container, the browser smoke — is in
[docs/RUNNING.md](docs/RUNNING.md).

**What you should expect on first load:** the north entrance, at the door. Roger is standing on the
lobby floor — the boot zone resolves to `zone.north_entrance`, he is placed once at the authored
`north_doors` spawn (`x 0, z −6`, facing `yaw 0`, centre `y 1.15` above a floor slab whose top is
`0.2`) and he stays there, because `WRLD-003` gave the zone real static colliders and the renderer draws
the zone's own props from the pack — the hallway stub survives only as the labelled empty-pack fallback.
Behind him is the placeholder outside `RNDR-008`
shipped: a ground plate and a gradient backdrop, nothing more. The notebook HUD reads heat 0 / score 0,
and the score is a real accumulator — it moves when a prank pays. `E` at a fire-alarm pull station is wired
straight into the five-stage prank: that composition is tested, and nobody has watched the page do it yet.
The debug panel is on for a first run and **yours** after that: `` ` `` toggles it,
the press is written to `settings.showDebugOverlay`, and the saved value outranks `?debug=`. What is not
there yet: a clock, buses, a PA announcement, a teacher walking a route in this zone, or a modelled
street. Every number above is pinned by a test, and the scorecard says which ones nobody has watched.
[Why, and what is missing →](docs/STATE_OF_THE_GAME.md)

## Where to read next

| If you want to… | Read |
| --- | --- |
| Know what actually works today, honestly | [docs/STATE_OF_THE_GAME.md](docs/STATE_OF_THE_GAME.md) |
| Understand how the code fits together | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (as built) · [docs/README.md](docs/README.md) (how the docs are organised) |
| Run something | [docs/RUNNING.md](docs/RUNNING.md) — commands, ports, URL flags, env vars |
| Work on the game page | [apps/README.md](apps/README.md) → [apps/web/README.md](apps/web/README.md) |
| Work on the character designer | [apps/character-designer/README.md](apps/character-designer/README.md) |
| Work inside a package | [packages/README.md](packages/README.md) — the map, the owners, and whether each package is actually consumed |
| Work on a tool or a CI gate | [tools/README.md](tools/README.md) · [tools/ci/README.md](tools/ci/README.md) |
| Understand the `.glb` files in this repo | [assets/README.md](assets/README.md) — generated, never hand-edited |
| Add or run a test | [test/README.md](test/README.md) (cross-package) · [e2e/README.md](e2e/README.md) (browser) |
| Deploy it | [deploy/README.md](deploy/README.md) |
| See what work is done, queued or open | [PACKETS.md](PACKETS.md) |
| See what the product is *supposed* to be | [docs/context/](docs/README.md#the-canon-docscontext) — locked canon; agents file change requests, never edits |

## The repo at a glance

| Path | What it is | Owning workstream (08:63-90) |
| --- | --- | --- |
| `apps/web` | The game — and the composition root: the only place that decides which concrete adapters run. | Architecture / App Boot |
| `apps/character-designer` | Dev-only tool that edits character `prefab` JSON and previews the generated model. | Characters / Models |
| `packages/shared` | Every cross-package interface and type. Architecture changes it and nobody else (D-811). | Architecture |
| `packages/render-three` | Three.js adapter: backend selection, scene, camera, entity visuals, glTF characters. | Renderer |
| `packages/physics-rapier` | Rapier WASM adapter: characters, bodies, raycasts, collision events. | Physics |
| `packages/game-core` | Fixed loop, event bus, heat, save, debug overlay, authority state machine, prank executor. | Game Core · Authorities · Pranks |
| `packages/content` | The JSON content pack (zones, props, flags, characters) and its loader. | Content / Map |
| `packages/ui` | The notebook HUD, drawn through a `HudSurface` port so it is testable in `node`. | UI / HUD |
| `packages/cutscene` | Timeline parser, cutscene manager, simulation pause gate. | Cutscene |
| `packages/audio`, `packages/input` | Stubs. No packet has run on either. | Audio · Input |
| `packages/testing` | Mock adapters. Importable only from the root `test/` project. | Testing / Tooling |
| `tools/` | `charpipe` (the only `.glb` producer), `content-validate`, `asset-manifest`, `dev-fixtures`, `ci`. | Tooling |
| `assets/` | Generated `.glb` + binder sidecars, committed so `assets:validate` has something real to check. | Characters / Models |
| `test/` | Cross-package integration tests — the only place `@rbr2/testing` may be imported. | Testing / Tooling |
| `e2e/` | Playwright smoke against the built bundle. | Testing / Tooling |
| `docs/context/` | The canon. Ten documents, locked. | Human |
| `docs/packets/` · `docs/ws2/` | Packet records + delivery log, and the Wave 2 plan. | Per wave |
| `deploy/` | Dockerfile, nginx config, k8s base + overlays. Built, never applied. | Deployment |

## How work happens here

One unit of work is a **packet**: a fixed-format task card
([template](docs/packets/TEMPLATE.md)) tracked in [PACKETS.md](PACKETS.md). An agent branches
`task/<PACKET-ID>-<slug>` from `main`, commits with the packet ID in the subject, runs the gates,
pushes, and opens exactly one PR. Agents never merge their own PR. The workflow is
[08_AGENT_WORKFLOW.md](docs/context/08_AGENT_WORKFLOW.md); the short list of things agents keep
getting wrong here is [AGENTS.md](AGENTS.md).

**Where the project stands.** `main` carries eighty-one merged PRs. Waves 1–2 built the engine skeleton
and the character visual pipeline; Wave 3 put third-person control, world containment and a
content-bound Roger on screen; Waves 4–5 put the school's systems on the loop — score, crowd, music
beds, barks, the monitor's sight cone, the fire alarm's lamp, bell and witnessed-heat gate. Wave 6 is
the repair wave: the boot zone resolved from content, the spawn placement, the keycap prompt that lets
the alarm answer `E`, the placeholder outside, and the overlay as a saved setting — its five code
packets are merged (PRs #76 and #78–#81) and this document's own cleanup is the bookend. What that adds
up to in the running page is [STATE_OF_THE_GAME.md](docs/STATE_OF_THE_GAME.md); what is booked next is
in [PACKETS.md](PACKETS.md).
