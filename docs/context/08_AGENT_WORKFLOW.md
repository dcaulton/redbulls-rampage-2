File: 08_AGENT_WORKFLOW.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical agent execution model, hardware constraints, workstream scopes, task packet template, definition of done, PR/branch workflow, CI gates, context-doc governance, interface ownership, conflict resolution, and handoff rules for Redbulls Rampage 2.

Decision log — agent workflow canon
ID 	Decision 	Source
D-801 	Agents run one at a time on a Fedora Linux workstation running Basalt with an NVIDIA RTX 5080 (16 GB VRAM) and 128 GB system RAM. 	User answer
D-802 	Even though execution is serial, workstreams remain separated by concern so each agent stays focused and does not blow its context window. 	User answer
D-803 	GitHub flow. Discrete PR per task packet. 	User answer
D-804 	Development happens on main for this phase. No long-lived develop branch. Task branches are short-lived and merge to main. 	User answer
D-805 	Task packets use a structured template (locked below). 	User answer
D-806 	Definition of done requires: tests, content validation, debug labels, docs update, smoke screenshot/video, plus standard CI. 	User answer
D-807 	Agents never edit docs/context/* directly. Only the human project owner (or a designated context agent) edits context docs. Agents propose changes as context change requests in task notes/PR bodies. 	User answer
D-808 	Cross-workstream file changes require human approval. 	User answer
D-809 	All CI checks must pass before merge: lint, typecheck, unit tests, integration tests, content validation, build, container build, Playwright smoke. 	User answer
D-810 	Only the main branch deploys, to redbulls-rampage.dcaulton.dev. No per-branch preview deploys. 	User answer
D-811 	When two agents need the same shared interface or content schema, one agent owns the interface change. The other stops and files a change request. 	User answer
D-812 	Each task packet lists the required context docs to load. Lead/architecture/workflow packets also always load 07_TECH_ARCHITECTURE.md and 08_AGENT_WORKFLOW.md. 	User answer
D-813 	packages/shared interface contracts are owned by the architecture workstream; other workstreams propose changes via change request, not direct edits. 	Proposed (derives from D-807, D-811)
D-814 	main is the trunk. Task branches are task/<packet-id> and are squash-merged into main. Releases are git tags on main. 	Proposed (derives from D-803, D-804)
D-815 	Serial execution means packets must be small enough for one context window and merged before the next dependent packet starts. Blocked packets are parked, not worked around by violating no-touch rules. 	Proposed (derives from D-801)

Execution model

Hardware and execution canon

    Machine: Fedora Linux workstation.
    Runner: Basalt.
    GPU: RTX 5080, 16 GB VRAM.
    RAM: 128 GB.
    Agent runtime: Qwen Flash Next agents, one at a time.
    Concurrency: No parallel agent execution in this phase. Serial execution is the canon.

Why serial + separated workstreams

Even with a single agent slot, the project keeps separate workstreams with strict file ownership. This is deliberate:

    Context hygiene. Each task packet loads only what it needs. Agents never carry the whole project in one bloated context.
    Focus. A renderer agent thinks about rendering; a prank agent thinks about the prank flow. Mixing concerns degrades output.
    Recoverable state. Serial PR-per-packet merges keep main stable enough for the next agent to start from a clean trunk.
    Reviewable history. One PR per packet produces a clear audit trail and easy revert.
    Human supervision. One agent at a time means the human can review each packet's PR before the next agent begins.

Serial queue rules

    Only one agent task runs at a time.
    A packet's PR must be merged (or explicitly closed) before the next dependent packet starts.
    Independent packets may be reordered if a dependency is blocked — pivot to the next ready packet, do not violate no-touch rules.
    If a packet needs to be re-run after a bad PR, revert the merge commit first, then re-task.
    Main must stay green. A red main blocks all new packets.
    Agents do not "hold the floor" indefinitely. If a packet exceeds its scope budget, stop, summarize, and hand off.

Packet size guidance

Because agents run serially with a single context budget:

    Target 1–2 hours of agent work per packet.
    Prefer one package or one coherent module per packet.
    Avoid packets that span the whole campus, whole content pack, or multiple workstreams.
    Split large intentions into a sequence of packets (e.g., CONTENT-001 schemas, CONTENT-002 north entrance, CONTENT-003 hallway zone).
    If a packet grows past its budget, split it and re-sequence.

Workstreams and ownership

Workstreams are scopes, not concurrent agents. Each packet names one workstream.
# 	Workstream 	Scope 	Owns
1 	Architecture / App Boot 	Monorepo, boot, renderer selection, CI skeleton, container/k8s skeleton, shared interfaces 	apps/web/**, packages/shared/**, deploy/**, CI config, tsconfig.base.json, workspace files
2 	Renderer 	packages/render-three/** 	Three.js WebGPU/WebGL2 adapters, scene, materials, camera, VFX hooks
3 	Physics 	packages/physics-rapier/** 	Rapier WASM adapter, character controller, colliders, raycasts, collision events
4 	Game Core 	packages/game-core/src/core/**, loop, heat, score, save, debug overlay 	Fixed loop, event bus, game state, heat, score, save adapter interface
5 	Authorities / NPC Behavior 	packages/game-core/src/authorities/**, packages/game-core/src/characters/** 	Authority state machine, patrol, suspicion, chase, Mario anger, Lunch Lady trigger, NPC behavior contracts
6 	Prank / Stunt Framework 	packages/game-core/src/pranks/**, packages/game-core/src/stunts/**, packages/game-core/src/challenges/**, packages/game-core/src/busted/** 	Prank executor, five-stage flow, vehicle stunts, challenges, BUSTED manager, score emitters
7 	Content / Map 	packages/content/**, tools/content-validate/**, tools/asset-manifest/** 	JSON content, schemas, zone blockouts data, prop/prank placement, cross-reference validation
8 	Characters / Models 	packages/content/json/characters/**, packages/content/json/barks/**, character prefab data 	Character data, bark manifests, silhouette/asset references
9 	Audio 	packages/audio/** 	Buses, positional audio, Redbulls separation, autoplay gate, bark/SFX/music playback
10 	UI / HUD 	packages/ui/** 	Notebook/graffiti HUD, heat, score, prompts, pause, subtitles, skip UI
11 	Cutscene 	packages/cutscene/** 	Custom lightweight timeline runtime, pause/skip manager, comic-panel overlay hooks
12 	Input 	packages/input/** 	Action mapping, keyboard/mouse first, gamepad later
13 	Testing / Tooling 	packages/testing/**, tools/dev-fixtures/**, test config 	Test helpers, mock adapters, content fixtures, Playwright setup
14 	Deployment 	deploy/**, deploy CI jobs 	Dockerfile, nginx config, k8s base/overlays, ingress for redbulls-rampage.dcaulton.dev

Overlap rule: Some paths appear under multiple scopes (e.g., deploy/** under Architecture and Deployment). Resolve at packet level: the packet explicitly lists which paths it owns for that task. The scope table is a default, not a license to edit.

Shared interface rule (D-811, D-813): packages/shared/** is owned by Architecture. A Renderer, Physics, Game Core, or Content agent that needs a shared type change must:

    Stop editing.
    File a change request in the task notes and PR body.
    Request human approval.
    Let the Architecture workstream own and apply the change in its own packet.

Task packet template — locked

Every task is expressed as a packet in this exact structure. Agents must not begin work on a task that isn't expressed as a packet.
markdown

# TASK PACKET: <PACKET-ID> — <short title>

## Packet ID
<e.g., ARCH-001>

## Workstream
<one of the workstreams above>

## Objective
<1–3 sentences. What the packet achieves and why.>

## Owned files / paths
- <explicit paths the agent may write>
- <explicit paths the agent may create>

## No-touch files / paths
- <paths the agent must not write, even to "fix" something>
- <other workstream directories under active ownership>

## Context docs to read
- Required: <list of docs from 00–09>
- Also always for lead/architecture packets: 07_TECH_ARCHITECTURE.md, 08_AGENT_WORKFLOW.md

## Canon references
- <decision IDs, e.g., D-302, D-403, D-507>

## Contracts consumed
- <interfaces from packages/shared or other packages this packet imports>

## Contracts produced or changed
- <new interfaces, events, content IDs this packet introduces>
- <if any change touches packages/shared, note: requires architecture packet + human approval>

## Content IDs touched
- <prank.*, prop.*, zone.*, cutscene.*, bark IDs>

## Deliverable
- <what the PR must contain: code, data, tests, docs-update note, debug labels, assets>

## Acceptance tests
- Unit: <what unit tests must exist and pass>
- Integration: <what integration tests must exist and pass>
- Content validation: <what must validate>
- Manual/smoke: <steps and expected result; attach screenshot/video if applicable>

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests added and passing (if applicable)
- [ ] Content validation passes (if content changed)
- [ ] Build passes
- [ ] Container build passes (if deploy files touched)
- [ ] Playwright smoke passes (if boot/gameplay touched)
- [ ] Debug labels added for new interactables/entities
- [ ] Docs updated (context docs via change request only)
- [ ] Smoke screenshot/video attached to PR
- [ ] No-touch paths untouched
- [ ] No new canon invented

## Scope budget
<estimate: 1–2 hours typical>

## Notes / open questions
<anything the agent should flag rather than decide>

Rule: If a packet is missing any required section, the agent stops and reports the incomplete packet instead of filling it in.

Definition of done

A packet is done when all of the following are true:

    Lint passes.
    Typecheck passes in strict mode.
    Unit tests are added and passing for new logic.
    Integration tests are added and passing where the packet touches cross-system behavior.
    Content validation passes if JSON content, schemas, or content IDs changed.
    Build (pnpm build) passes.
    Container build passes if deploy/** or build config changed.
    Playwright smoke passes if the packet affects app boot, renderer selection, game loop, or gameplay.
    Debug labels exist for any new interactable, entity, zone hook, or content record.
    Docs update: the packet notes what context-doc changes are needed. The agent does not edit docs/context/*; it files a context change request in the PR body.
    Smoke evidence: screenshot or short video attached to the PR description for any visible change.
    No-touch compliance: no file outside the packet's owned paths was modified.
    No invented canon: no new characters, pranks, zones, authorities, mechanics, or lore beyond the packet and context docs.
    Commit and PR hygiene: conventional commit message(s), filled PR template, linked packet ID.

Rule: "It runs" is not done. All fourteen items are required.

PR / branch workflow

Canon

    GitHub flow.
    Discrete PR per task packet.
    Development on main.

Concrete flow

main
 └── task/<packet-id>       (short-lived, one packet)
      └── squashed merge → main

    Agent branches from latest main: task/ARCH-001-boot.
    Agent works only in owned paths for that packet.
    Agent commits with conventional messages referencing the packet ID.
    Agent opens a PR titled ARCH-001: <short title> targeting main.
    PR template includes: Packet ID, Objective, Owned paths, No-touch confirmation, Context change requests, Acceptance tests run, Smoke evidence, Definition of done checklist.
    CI runs all gates.
    Human reviews and approves.
    Squash-merge into main.
    Delete the task branch.
    Next dependent packet starts from updated main.

Trunk rules

    main is the only long-lived branch in this phase.
    No develop, no release/* branches yet.
    Releases are git tags on main when relevant.
    Direct commits to main are reserved for human-hotfixes; agents always use task branches + PRs.
    Main must stay green. A red main blocks new packets until fixed or reverted.
    Force-pushes to main are forbidden.

PR size rules

    One packet per PR. Do not combine packets.
    If a packet's PR exceeds its scope budget, split it into follow-up packets; do not merge partial no-touch violations.
    Do not sneak in "while I was here" fixes. File a follow-up packet.

CI gates

All of these must pass before merge (D-809):
Gate 	Command (proposed)
Install 	pnpm install --frozen-lockfile
Lint 	pnpm lint
Typecheck 	pnpm typecheck
Unit tests 	pnpm test
Integration tests 	pnpm test:integration
Content validation 	pnpm content:validate
Build 	pnpm build
Container build 	pnpm docker:build (when deploy or build config changes)
Playwright smoke 	pnpm test:e2e (WebGL2 fallback target in CI)
Asset manifest check 	pnpm assets:validate

Additional CI rules:

    Content validation and asset manifest checks run whenever packages/content/** or assets change.
    Container build runs whenever deploy/**, Dockerfile, or build config changes.
    Playwright smoke runs whenever apps/web/**, packages/render-three/**, packages/physics-rapier/**, or boot/game-loop code changes.
    WebGPU-specific tests may be skipped in CI if the runner lacks WebGPU; WebGL2 fallback is the required smoke path (D-714).
    A red main blocks new packets. Revert or fix first.

Context doc governance

Canon (D-807)

    Context docs live in docs/context/00…09.
    Only the human project owner edits them directly in this phase.
    A designated context agent may be appointed later; until then, all edits go through the human.
    Workstream agents never write context docs, even to fix an obvious mismatch.

Context change request flow

    Agent spots a mismatch or missing canon.
    Agent does not edit the doc.
    Agent adds a Context Change Request section to the PR body:

markdown

## Context Change Requests
- Doc: 03_CORE_LOOP.md
- Section: Heat sources
- Proposed change: <exact proposed text>
- Reason: <evidence, canon references, repo links>
- Blocking: <yes/no — does this packet need the change to complete or is it a follow-up?>

    Human reviews the PR and decides whether to apply the doc change before, during, or after merge.
    If blocking, the human updates the doc and re-issues the packet. If nonblocking, the packet may merge and the doc change follows in a context packet.

Rule: An agent must not invent canon to work around a missing doc rule. It stops and files the request.

Cross-workstream change approval

Canon (D-808)

Any change outside a packet's owned paths requires human approval. This includes:

    Editing another workstream's package.
    Editing packages/shared/** interfaces.
    Changing content schemas in ways that affect other packets.
    Editing deploy/** outside a deployment packet.
    Editing CI or workspace config outside an architecture packet.
    Editing context docs (always, see above).

Flow

    Agent detects it needs a change outside owned paths.
    Agent stops that part of the work. It does not "just fix it."
    Agent writes a Cross-Workstream Change Request in the PR body or task report:

markdown

## Cross-Workstream Change Requests
- Path: packages/shared/src/events.ts
- Requested change: <exact change>
- Owning workstream: Architecture
- Reason: <why this packet needs it>
- Blocking: <yes/no>
- Proposed owning packet: ARCH-0XX

    Human decides:
        Approve and transfer: human issues a packet to the owning workstream; this packet waits or drops that scope.
        Approve in this packet: human explicitly grants expanded ownership for this packet only.
        Reject: this packet must redesign without the change.
    No agent self-approves a cross-workstream change.

Interface ownership and conflict handling

Canon (D-811, D-813)

    packages/shared/** is owned by Architecture.
    Each shared interface, event type, and content schema has one owning workstream at a time.
    When two packets need the same interface or schema change, one agent owns the change. The other stops and files a request.
    Ownership is recorded at the packet level: a packet that produces/changes an interface declares it in Contracts produced or changed.

Conflict rules

    The owning packet applies the change first.
    The requesting packet rebases on main after the owning change merges and proceeds with the new interface.
    If both packets are needed before the interface change, the interface change becomes its own packet (ARCH-0XX or a shared packet) and both wait.
    Agents do not negotiate directly. All coordination is via task notes and change requests, routed through the human.
    If a packet would change a shared interface but no architecture packet exists, the agent stops and requests one.

Serial-specific rule

Serial execution means true merge conflicts should be rare. If a conflict happens anyway:

    Agent stops.
    Agent does not resolve by hand-mangling the other workstream's code.
    Human resolves the conflict or reorders packets.
    If the conflict reveals a missing interface contract, file an interface change request.

Context loading rules

Canon (D-812)

Each packet lists the required context docs to load. This is the agent's context budget.

Required doc loading rules:

    The packet's Context docs to read list is authoritative.
    The agent loads those docs, plus the packet itself, and nothing else from docs/context.
    Lead/architecture/workflow packets always also load 07_TECH_ARCHITECTURE.md and 08_AGENT_WORKFLOW.md.
    If a packet requires a doc it doesn't list, the agent stops and requests the packet be corrected — it does not silently load extras.

Recommended mappings:
Packet type 	Docs to load
Architecture / app boot 	00, 07, 08
Renderer / Physics 	00, 06, 07, 08
Game Core / heat / save / debug 	00, 03, 07, 08
Authorities / NPCs 	00, 01, 02, 03, 08
Prank / stunt / challenge 	00, 02, 03, 04, 05, 08
Content / map 	00, 01, 03, 04, 05, 06, 08
Characters / barks 	00, 02, 06, 08
Audio 	00, 06, 07, 08
UI / HUD 	00, 02, 06, 07, 08
Cutscene 	00, 02, 06, 08
Input 	00, 07, 08
Testing / tooling 	00, 07, 08
Deployment 	00, 07, 08

Rule: These are starting recommendations. The packet's explicit list always wins.

Agent execution checklist per packet

A concise per-run checklist so agents don't drift:

    Read the packet and the listed context docs.
    Read canon references and confirm no-touch paths.
    Read all files in owned paths that this packet touches.
    Confirm contracts consumed exist; if not, file a change request.
    Branch task/<packet-id> from main.
    Implement only in owned paths.
    Add debug labels for all new entities/interactables.
    Write unit tests for new logic.
    Write integration tests for cross-system behavior.
    Run content validation if content changed.
    Run the full local CI suite.
    Attach smoke screenshot/video if visible change.
    Write context change requests (do not edit context docs).
    Write cross-workstream requests (do not edit foreign paths).
    Fill PR template and open PR.
    Report any incomplete packet sections instead of guessing.
    Do not invent canon, characters, pranks, zones, or mechanics.

Proposed Wave 1 — first packets sequenced

Sequential, dependency-aware, sized for serial execution.
Order 	Packet ID 	Workstream 	Title 	Depends on
1 	ARCH-001 	Architecture 	Monorepo scaffold, Vite boot, renderer selection stub, CI skeleton 	—
2 	ARCH-002 	Architecture 	Shared interfaces v0 (IRenderer, IPhysics, IAudio, event bus types) + Rapier/tooling stubs 	ARCH-001
3 	GRND-001 	Architecture / App Boot 	Rapier WASM adapter stub + character capsule + WebGL2 smoke boot 	ARCH-002
4 	RNDR-001 	Renderer 	render-three adapter stub: WebGPU/WebGL2 detection, camera, empty hallway floor stub 	ARCH-002
5 	CORE-001 	Game Core 	Fixed loop, event bus implementation, heat system, save adapter stub, debug overlay 	ARCH-002
6 	CORE-002 	Game Core 	Authority state machine stub: one teacher patrol → suspicious → chase → catch → BUSTED stub → return 	CORE-001
7 	CONTENT-001 	Content / Map 	Content schemas + validator CLI + north entrance zone data + debug labels 	ARCH-002
8 	CONTENT-002 	Content / Map 	Hallway zone blockout data: select lockers, fire alarm, bottle rocket locker, mop bucket, PA speaker 	CONTENT-001
9 	CHAR-001 	Characters / Models 	Roger placeholder model data + movement animation stubs 	CONTENT-001, CORE-001
10 	PRNK-001 	Prank framework 	Five-stage prank executor + prank.pull_my_finger + prank.fire_alarm stubs 	CORE-001
11 	UI-001 	UI / HUD 	Notebook/graffiti HUD shell: heat, score, prompt, pause, skip stub 	ARCH-002
12 	CUT-001 	Cutscene 	Custom lightweight cutscene manager + cutscene.class_bored stub 	CORE-001
13 	DEPLOY-001 	Deployment 	Dockerfile + nginx + k8s base with ingress redbulls-rampage.dcaulton.dev 	ARCH-001
14 	SMOKE-001 	Testing / Tooling 	Playwright smoke: boot in WebGL2, spawn, move, trigger a prank stub 	GRND-001, RNDR-001, CORE-002, PRNK-001, UI-001

Rule: This is the starting proposal, not a hard lock. The human re-sequences after each merge.

Rules agents must follow

    One packet at a time. No packet mixing.
    One PR per packet.
    Owned paths only. Everything else is read-only.
    Never edit context docs. File a request.
    Never edit another workstream's package without human approval.
    One interface owner at a time. No parallel negotiation.
    No invented canon. No new characters, pranks, zones, authorities, lore, or mechanics beyond packet + docs.
    No skipping tests. DoD is all-or-nothing.
    Main stays green. Do not start the next packet on red main.
    Stop and file requests when blocked. Do not improvise around missing interfaces or missing canon.
    Smoke evidence required for visible changes.
    Serial discipline. Packets must be small enough for one context window.
    Do not self-merge. Agents open PRs; human approves.
    No silent scope changes. If the packet is wrong, report it; do not quietly do something else.

First vertical slice acceptance criteria

A dedicated packet (SMOKE-001) verifies this once the slice exists:

    Monorepo builds; all packages enforce boundaries.
    App boots in WebGPU where available, otherwise WebGL2 fallback.
    Roger spawns at north entrance with morning context; can move, jump.
    One hallway zone streams with a select locker, fire alarm, bottle rocket locker, mop bucket, PA speaker.
    One teacher authority patrols, becomes suspicious of a prank, chases, catches, plays a skippable ~30-second BUSTED stub, clears heat, respawns Roger.
    prank.fire_alarm runs interact → setup → trigger → effect → react; awards points; no source ID; heat rises.
    prank.pull_my_finger runs on a valid non-authority target and is blocked on authorities.
    HUD shows heat and score in notebook style.
    cutscene.class_bored plays in-engine/comic hybrid, pauses simulation, skips immediately.
    Debug overlay shows backend/quality tier, FPS, active zone, heat, score, content errors.
    Save adapter writes/reads a versioned save envelope.
    Content validation and asset manifest pass.
    Container builds and serves the static app; k8s base targets redbulls-rampage.dcaulton.dev.
    Playwright smoke passes on WebGL2 fallback.

Agent handoff notes

    Workflow/architecture lead owns: monorepo scaffolding, packet template enforcement, interface ownership rules, CI gate config, wave sequencing.
    Must coordinate with: human project owner for cross-workstream approval; context agent (if appointed) for doc updates.
    Must not touch: game content, prank logic, character implementation, map layout.
    First workflow task acceptance: ARCH-001 ships a green monorepo, packet template file, CI skeleton with all gates wired (some allowed to skip with reasons), and a working pnpm dev boot shell that detects renderer backend.

Remaining workflow TODOs — non-blocking

    Exact lint/import-boundary tooling to enforce package boundaries.
    Final packet ID naming convention and backlog system.
    Whether to appoint a designated context agent later.
    Final Playwright smoke detail: which scenario is the CI gate.
    Container registry and image tag policy.
    K8s ingress class and TLS issuer for redbulls-rampage.dcaulton.dev.
    Fedora 43 / Chromium WebGPU flags documentation.
    Release tagging and changelog policy.
    Whether a lightweight issue tracker mirrors packets or packets are the only source of truth.

