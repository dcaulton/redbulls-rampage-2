File: 07_TECH_ARCHITECTURE.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical technical architecture, monorepo layout, module boundaries, renderer/physics abstractions, content/save/testing strategy, container and Kubernetes deployment, file ownership, and agent handoff for Redbulls Rampage 2.

Decision log — technical canon
ID 	Decision 	Source
D-701 	Renderer: Three.js WebGPU renderer with explicit WebGL2 fallback. 	User answer
D-702 	Physics: Rapier via WASM. No preference against it; selected as baseline. 	User answer
D-703 	Build/tooling: Vite + TypeScript + pnpm. 	User answer
D-704 	Repo structure: monorepo, with runtime app and assets easy to distribute in a container. 	User answer
D-705 	Save system: no preference; local browser storage acceptable. Proposed: versioned localStorage adapter first, IndexedDB-ready interface. 	User answer
D-706 	Content authoring: JSON files checked into the repo. 	User answer
D-707 	Testing: unit and integration tests required. Add smoke/playtest checks where useful. 	User answer
D-708 	Deployment: local dev on Fedora 43; containerized; deployed to self-hosted Kubernetes with domain forwarding to redbulls-rampage.dcaulton.dev. 	User answer
D-709 	Agent file ownership: strict module ownership per workstream. 	User answer
D-710 	Cutscene system: custom lightweight first, not a third-party timeline library. 	User answer
D-711 	Legacy v1: no review or reuse. 	01_CANON_WORLD.md
D-712 	Package manager/runtime defaults: pnpm; Node LTS current at implementation time. Do not pin Node 20; pin a current LTS in .nvmrc/.tool-versions and document it. 	Proposed
D-713 	Deployment model: static Vite build served by an unprivileged nginx container; Kubernetes Deployment + Service + Ingress. 	Proposed
D-714 	WebGPU is the preferred path, but WebGL2 fallback must remain playable and is the CI smoke target where WebGPU is unavailable. 	Proposed

Architecture principles

    Game logic is renderer- and physics-agnostic. game-core must not import Three.js or Rapier directly.
    Adapters own vendor code. All Three.js code lives in render-three; all Rapier code lives in physics-rapier.
    Content is data, not code. Pranks, props, zones, food sources, cutscenes, barks, and challenge rules are JSON validated against schemas.
    Fixed update loop for simulation. Rendering can interpolate; gameplay simulation runs at a fixed timestep.
    Event-driven cross-system communication. Systems emit typed events; they do not call deep into each other’s internals.
    Stream zones, not the whole campus. Visual, physics, audio, NPC, and interactable data load per zone.
    Strict package boundaries and ownership. Agents work only in owned files/packages.
    WebGL2 fallback is a first-class path. Do not let WebGPU-only assumptions leak into game logic.
    The runtime app and assets must containerize cleanly. A static build plus assets is the deployable artifact.
    No secret or backend dependency in v0.1. Static hosting first; backend services later only if explicitly added.

Monorepo layout
text

redbulls-rampage-2/
  package.json
  pnpm-workspace.yaml
  tsconfig.base.json
  .nvmrc / .tool-versions
  apps/
    web/                 # Vite app shell, boot, renderer selection, route/UI mount
  packages/
    shared/              # common types, IDs, event contracts, utils — no deps on game/render/physics
    content/             # JSON content + schemas + validators + generated types
    game-core/           # fixed loop, game state, systems, movement interfaces, heat/score, authority state machine interfaces
    render-three/        # Three.js WebGPU/WebGL2 renderer adapter, scene graph, materials, cameras, VFX hooks
    physics-rapier/      # Rapier WASM adapter, character controller, rigid bodies, raycasts, collision events
    audio/               # WebAudio buses, positional audio, bark/SFX/music playback, autoplay gate
    ui/                  # HUD, notebook/graffiti UI, menus, pause, subtitles, score/heat widgets
    cutscene/            # custom lightweight cutscene manager and timeline runtime
    input/               # keyboard/mouse/gamepad mapping, input actions
    testing/             # test helpers, mock adapters, content fixtures
  tools/
    content-validate/    # CLI to validate JSON against schemas
    asset-manifest/      # CLI to check asset/naming manifests
    dev-fixtures/        # dev-only content packs, debug zones
  deploy/
    docker/              # Dockerfile + nginx config
    k8s/                 # Kubernetes manifests / kustomize overlays
    ci/                  # CI helper scripts
  docs/
    context/             # 00–09 context docs
    decisions/           # decision records

Package dependency rules
Package 	May depend on 	Must not depend on
shared 	nothing internal 	game-core, render-three, physics-rapier, ui, audio
content 	shared 	game-core, renderer, physics
game-core 	shared, content types 	three, Rapier, DOM rendering, ui implementation
render-three 	shared, game-core interfaces, three 	Rapier, content JSON direct loading
physics-rapier 	shared, game-core interfaces, Rapier 	three, ui, content JSON direct loading
audio 	shared, content audio IDs 	game-core internals, three
ui 	shared, game-core event contracts 	three, Rapier
cutscene 	shared, game-core pause interfaces 	three, Rapier, ui internals
input 	shared 	game-core internals
apps/web 	all packages as composition root 	nothing forbidden

Rule: apps/web is the only composition root. Packages expose interfaces; they do not construct each other’s deep internals. Use dependency injection/factory functions.

Important boundary contracts

game-core exposes:

    GameLoop / fixed-step scheduler
    GameState and typed event bus
    IRenderer adapter interface
    IPhysics adapter interface
    IAudio event interface
    IInput action state
    ICutsceneController pause/resume interface
    Systems: heat, score, authority state machine, inventory/locker stash, prank executor interfaces, challenge interfaces

render-three implements:

    IRenderer
    Scene/camera lifecycle
    Material/VFX budgets
    WebGPU/WebGL2 capability detection and quality tiers
    Render interpolation from game state

physics-rapier implements:

    IPhysics
    World creation and stepping
    Character controller hooks
    Collision event mapping
    Raycasts and shape queries

apps/web wires:

    Renderer selection
    Physics adapter load
    Input
    UI mount
    Content pack selection
    Audio user-gesture gate
    Dev/debug overlays

Runtime architecture

Boot sequence

    Load app shell and DOM.
    Initialize input and UI shell.
    Load settings and save state.
    Show “click/tap to enable sound” gate.
    Detect renderer capability:
        Try WebGPU.
        Fall back to WebGL2.
        Record capability tier.
    Load initial content pack and spawn zone (north entrance).
    Load physics WASM and create world.
    Start fixed game loop.
    Stream zones as Roger moves.

Game loop

    Simulation: fixed timestep, proposed 60 Hz. Physics also 60 Hz or 30 Hz fallback; document if decoupled.
    Rendering: interpolation between fixed steps; variable render rate.
    Pause: cutscenes pause simulation; UI pause pauses simulation; renderer may continue rendering a frozen frame or UI.
    Skip safety: input polling continues minimally during pause/skip.

Event bus — key event groups

    player.moved, player.landed, player.ragdolled
    interaction.prompted, prank.triggered, prank.effect, prank.reacted
    heat.changed, heat.capped
    score.awarded, score.summary
    authority.suspicious, authority.chase, authority.caught, authority.lost
    busted.started, busted.finished
    inventory.changed, locker.stashed, locker.retrieved
    zone.entered, zone.exited, zone.streamed
    cutscene.requested, cutscene.started, cutscene.skipped, cutscene.finished
    audio.bark, audio.sfx, audio.music, audio.redbulls
    world.flag.changed — lunch, afternoon, motorcycle available, roof accessible, endgame available
    save.requested, save.completed, save.failed

Rule: Event payloads use shared types and content IDs, not raw objects from renderer/physics.

Renderer abstraction — IRenderer
ts

interface IRenderer {
  readonly backend: "webgpu" | "webgl2";
  readonly qualityTier: "high" | "medium" | "low";

  init(canvas: HTMLCanvasElement, options: RendererOptions): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  setActiveZones(zones: ActiveZone[]): Promise<void>;
  update(frame: RenderFrame): void;
  render(frame: RenderFrame): void;

  createOrUpdateEntity(entity: RenderEntity): void;
  removeEntity(entityId: EntityId): void;
  spawnVfx(cue: VfxCue): void;
  setCameraState(state: CameraState): void;
  dispose(): void;

  onDeviceLost?: (handler: () => void) => void;
}

Rules:

    game-core never touches Three.js objects.
    Render entities are described by shared render descriptors, not Three.js classes.
    VFX cues use content IDs from 06_AUDIO_AND_VISUAL_STYLE.md.
    Renderer owns quality-tier degradation. It may reduce particles, shadows, LODs, but must not change gameplay.

Physics abstraction — IPhysics
ts

interface IPhysics {
  init(options: PhysicsOptions): Promise<void>;
  step(dt: number): void;

  createCharacter(id: EntityId, desc: CharacterDesc): void;
  createBody(id: EntityId, desc: RigidBodyDesc): void;
  removeBody(id: EntityId): void;

  applyMovementIntent(id: EntityId, intent: MovementIntent): void;
  applyImpulse(id: EntityId, impulse: Vector3): void;
  setKinematicTarget(id: EntityId, target: Transform): void;

  raycast(origin: Vector3, dir: Vector3, maxDist: number, filter?: QueryFilter): RayHit | null;
  queryShape(shape: ColliderShape, pose: Transform, filter?: QueryFilter): QueryResult[];

  drainCollisionEvents(): CollisionEvent[];
  drainTriggerEvents(): TriggerEvent[];

  dispose(): void;
}

Rules:

    Rapier is the only implementation in physics-rapier.
    Arcade vehicle behavior may use a character controller/capsule plus tuned impulse/movement intent rather than full rigid-body vehicle simulation.
    Collision events map to shared physics events consumed by game-core.
    Ragdoll uses physics bodies where feasible; NPC ragdolls must respect budgets from 06.

Input abstraction

    Actions: move, look/orbit, jump, climb, vault, interact, prank, throw, aim, ride, hop, skip, pause, debug.
    Input package emits action state; game systems consume actions, not raw keys.
    Keyboard/mouse first. Gamepad later.
    Remapping/settings stubs allowed later; not v0.1 blocker.

Content architecture

Canon

JSON files in the repo, validated against schemas.

Proposed structure
text

packages/content/json/
  manifest.json
  zones/
    north_entrance.json
    hallway_north_1.json
    cafeteria.json
    kitchen.json
    basement_*.json
    courtyard.json
    roof.json
  pranks/
    pull_my_finger.json
    crop_dust.json
    fire_alarm.json
    bottle_rocket.json
    locker_*.json
  stunts/
    mop_bucket_*.json
    floor_waxer_*.json
    motorcycle_*.json
  challenges/
    sloppy_joe_serving.json
    bottle_rocket_aim.json
    motorcycle_roof.json
  props/
    lockers.json
    fire_alarms.json
    food_sources.json
    vehicles.json
    pa_speakers.json
  characters/
    roger.json
    mario.json
    beulah.json
    freddys.json
    fortuna.json
    generic_authorities.json
    generic_students.json
  barks/
    roger.json
    mario.json
    beulah.json
    freddys.json
    fortuna.json
    generic.json
  cutscenes/
    class_bored.json
    redbulls_goofoff.json
    lunch_lady_chase.json
    mario_upset.json
  world_flags/
    lunch.json
    afternoon_stage.json
    endgame.json

Validation

    Schemas define required fields, enums, IDs, references.
    Cross-reference validation:
        Prank requiredProps exist.
        Audio cue IDs exist in asset manifest.
        Bark IDs exist.
        Zone IDs exist.
        Cutscene cast IDs exist.
        Walk-in cooler safe zone conditions reference known flags.
        Roof/endgame route rules are flagged.
    tools/content-validate runs in CI and locally.
    No runtime fetching of arbitrary JSON from the network in v0.1; content is bundled or served as static assets with a manifest.

Content loading

    A content manifest lists packs: core, hallway, cafeteria, basement, courtyard, roof, etc.
    Zone streaming loads only referenced content for a zone.
    Content IDs are stable strings; changing IDs is a breaking content change.
    Debug content packs may exist in tools/dev-fixtures but must not ship.

Save system

Canon

No preference; local browser storage is acceptable.

Proposed v0.1

    Adapter interface ISaveStore with localStorage implementation first.
    Versioned save envelope:

json

{
  "version": 1,
  "createdAt": "ISO",
  "updatedAt": "ISO",
  "settings": {},
  "progress": {},
  "lockerStash": {},
  "watchedCutscenes": [],
  "challengeScores": {},
  "sandboxState": {}
}

    progress: minimal sandbox unlocks/flags.
    lockerStash: per-locker stash persistence.
    watchedCutscenes: so cutscenes don’t repeat unnecessarily.
    challengeScores: high scores.
    sandboxState: enough to satisfy v0.1; prefer minimal.
    Migrations: migrate(save) per version.
    IndexedDB can replace the adapter later without changing game code.
    Save writes debounced; handle quota errors gracefully.
    Debug save wipe action in dev UI.

TODO: exact fields in sandboxState after reset/inventory rules are implemented.

Cutscene architecture — custom lightweight

Runtime model

A cutscene is a JSON timeline of steps:
json

{
  "id": "cutscene.lunch_lady_chase",
  "cast": ["char.roger", "char.beulah"],
  "steps": [
    { "type": "pauseGame" },
    { "type": "setCamera", "preset": "comic_wide" },
    { "type": "panel", "asset": "panel.beulah_running" },
    { "type": "bark", "speaker": "char.beulah", "barkId": "voice.beulah.roger_shout" },
    { "type": "wait", "ms": 800 },
    { "type": "anim", "actor": "char.beulah", "clip": "charge_run" },
    { "type": "fadeOut", "ms": 300 },
    { "type": "resumeGame" }
  ]
}

Rules

    Cutscene manager pauses simulation.
    Skip input is live from frame one.
    On skip/finish: resume prior state; no score/heat mutation beyond steps explicitly defined.
    Cutscenes are content-authored, not hardcoded in UI.
    In-engine steps call renderer/audio adapters through interfaces; panels use UI overlay.
    No third-party timeline library in v0.1.
    Cutscenes never directly mutate authority/prank state except via typed events.

Error handling, logging, and telemetry

v0.1

    Console logging with levels in dev.
    Debug overlay showing:
        Renderer backend/quality tier
        FPS/frame time
        Active zone
        Heat/score
        Active authority states
        Content validation errors
        Save status
    Graceful degradation:
        If WebGPU init fails, try WebGL2.
        If Rapier WASM fails, show a clear error screen and do not pretend the game is running.
        If an audio asset fails, continue silently with a logged warning.
        If content validation fails in dev, show an error overlay.
    No backend telemetry in v0.1.

TODO: structured log export later; crash reporting later.

Testing architecture

Canon

Unit and integration tests.

Proposed layers
Layer 	Tool 	Coverage
Unit 	Vitest 	shared, content validators, heat math, score math, inventory, save migration, cutscene timeline parser
Integration 	Vitest + mock adapters 	game-core with mock renderer/physics/audio; prank executor; authority state machine; BUSTED flow; zone streaming contracts
Integration/browser 	Playwright 	Boot in WebGL2 fallback, navigate UI, spawn, move, trigger a prank stub, verify no fatal errors
Content tests 	CLI + Vitest 	All JSON validates and cross-references resolve
Performance smoke 	manual + Playwright metrics 	Frame time capture in hallway/chase stubs; not a hard CI gate initially

CI rules

    Unit + integration + content validation block merge.
    Playwright smoke on WebGL2 fallback is required if CI can run headless Chromium with WebGL2.
    WebGPU tests are optional/skip if CI environment lacks WebGPU.
    Performance regression checks are manual until budgets stabilize.

Build and container distribution

Canon

Monorepo easy to distribute runtime app and assets in a container.

Build output

    Vite builds apps/web to static assets.
    Content JSON is bundled or emitted as static files with a manifest.
    Models/audio/textures emitted to static asset directories.
    Output must be deterministic and content-hashable.

Container
text

deploy/docker/
  Dockerfile
  nginx.conf

Proposed multi-stage:

    Builder stage: Node LTS, pnpm, monorepo install, lint/test/content-validate, pnpm build.
    Runtime stage: unprivileged nginx serving static build.
    Copy dist and assets.
    Health endpoint /healthz.
    Immutable caching for hashed assets; no-cache for index.html and manifest.
    Optional security headers: CSP, X-Content-Type-Options, Referrer-Policy.

Rules:

    The container serves only static files in v0.1.
    No runtime env secrets required.
    Build artifact must run standalone.
    Image tags are immutable (commit SHA or semver), never only latest.

Kubernetes deployment

Canon

Self-hosted Kubernetes cluster; domain forwarding to redbulls-rampage.dcaulton.dev.

Proposed manifests
text

deploy/k8s/
  base/
    deployment.yaml
    service.yaml
    ingress.yaml
    configmap-nginx.yaml
  overlays/
    local/
    prod/

    Deployment: 1–2 replicas; unprivileged nginx; liveness/readiness on /healthz; resource requests/limits.
    Service: ClusterIP.
    Ingress: host redbulls-rampage.dcaulton.dev; TLS via cluster’s cert-manager or existing ingress controller.
    DNS: redbulls-rampage.dcaulton.dev CNAME/A record to ingress as configured by the cluster owner.
    ConfigMap: nginx config and caching headers.
    No database, no backend, no secrets required for v0.1.

TODO: exact ingress class, TLS issuer, registry, image pull policy, and cluster-specific annotations. These are deployment-environment details, not game architecture blockers.

Local development on Fedora 43

Canon

Local dev workstation.

Proposed workflow

    Node LTS via nvm, fnm, or asdf; pin in .nvmrc and document.
    pnpm via Corepack.
    pnpm install
    pnpm dev runs Vite with HMR.
    Browser: Chromium/Chrome preferred. WebGPU availability on Fedora may require flags or may be absent; WebGL2 fallback must work.
    Docker/Podman available for container build and local k8s testing if desired.
    pnpm test, pnpm test:integration, pnpm content:validate, pnpm build, pnpm preview.

TODO: Document exact Chromium WebGPU flags in dev README after verifying on Fedora 43.

CI/CD pipeline — proposed

    Checkout.
    Setup pnpm + Node LTS.
    pnpm install --frozen-lockfile.
    pnpm lint.
    pnpm typecheck.
    pnpm content:validate.
    pnpm test.
    pnpm test:integration.
    pnpm build.
    Build Docker image.
    Push image to registry.
    Apply Kubernetes manifests / update image tag.
    Smoke check /healthz and app boot page.

Rules:

    Merge blocked on steps 3–8.
    Deploys require a built image and passing smoke check.
    No manual kubectl edits in prod; manifests are source of truth.

File ownership matrix — strict

This maps to agent workstreams for 08_AGENT_WORKFLOW.md.
Workstream 	Owns 	Must not touch
Core app / boot / renderer selection 	apps/web/**, packages/shared boot contracts, deploy config for app boot 	game systems internals, prank definitions, character models
Renderer 	packages/render-three/** 	game-core, physics-rapier, content JSON logic, auth/heat
Physics 	packages/physics-rapier/** 	game-core, renderer, content JSON logic, UI
Game core / loop / heat / score / authority state machine 	packages/game-core/** 	render-three, physics-rapier, ui implementation, content JSON edits without content owner
Content / map / pranks data 	packages/content/**, tools/content-validate/**, tools/asset-manifest/** 	game-core internals, renderer/physics adapters, character models
Prank/stunt framework / challenge runtime 	packages/game-core/src/pranks/**, packages/game-core/src/stunts/**, packages/game-core/src/challenges/** if split within game-core, or a dedicated package if needed 	authority AI internals, renderer internals, content placement without content owner
Characters / NPCs / authority behavior 	packages/game-core/src/characters/**, packages/game-core/src/authorities/**, character prefab data in content 	renderer internals, prank definitions, UI implementation
Audio 	packages/audio/** 	renderer, physics, game-core internals
UI/HUD 	packages/ui/** 	renderer internals, physics, game-core internals
Cutscene 	packages/cutscene/** 	ui internals, game-core internals beyond pause interface
Input 	packages/input/** 	game systems internals
Testing/tooling 	packages/testing/**, tools/**, CI test config 	production game logic, content placement
Deployment 	deploy/**, CI deploy jobs 	game code

Rules:

    Agents may read all docs and code; they may write only owned paths.
    Cross-package changes require a task packet explicitly granting write access.
    Shared contracts in shared require review from at least the owning workstreams.
    Content schema changes are breaking changes; announce to all workstreams.
    No agent edits another workstream’s owned files “just to fix it” without an explicit task.

Technical acceptance criteria for architecture v0.1

Architecture is ready when:

    pnpm install, pnpm dev, pnpm build, pnpm test, pnpm content:validate work on Fedora 43 with documented Node LTS.
    Monorepo packages enforce dependency boundaries via lint rules or import checks.
    game-core compiles against renderer/physics/audio/UI interfaces without importing Three.js or Rapier.
    Renderer adapter boots WebGPU where available and WebGL2 fallback otherwise.
    Physics adapter loads Rapier WASM and steps a character controller.
    Content JSON validates against schemas with cross-reference checks.
    A custom cutscene timeline can pause, play two steps, skip, and resume.
    Save adapter writes/reads a versioned save.
    Unit and integration tests exist for heat math, score math, content validation, cutscene parser, and save migration.
    Docker image builds and serves the static app.
    Kubernetes manifests exist and target redbulls-rampage.dcaulton.dev.
    Debug overlay shows backend/quality tier, FPS, active zone, heat, score, and content errors.
    File ownership matrix is documented and reflected in repo/lint rules where practical.
    WebGL2 fallback smoke path is documented and testable.

Agent handoff notes

    Architecture agent owns: monorepo scaffolding, package boundaries, shared interfaces, dependency lint, build/container/k8s skeleton, CI skeleton.
    Must coordinate with: all workstream owners before changing shared interfaces.
    Must not touch: game content, prank logic, character implementation, or map layouts.
    First architecture task acceptance: create monorepo, boot app with renderer selection stub, load Rapier WASM stub, validate one content JSON, run one unit test and one integration test with mock adapters, build Docker image, and provide k8s manifests for redbulls-rampage.dcaulton.dev.

Remaining technical TODOs — non-blocking

    Confirm Node LTS version and Chromium WebGPU flags on Fedora 43.
    Finalize Rapier package version and WASM loading strategy (bundled vs static asset).
    Decide lint/import-boundary enforcement tooling.
    Decide container registry and ingress/cert-manager specifics.
    Decide IndexedDB timing; localStorage is fine for v0.1.
    Finalize content schema and cross-reference CLI.
    Decide Playwright CI feasibility with WebGL2 in headless Chromium.
    Define debug overlay visual and dev-only routing.
    Decide whether game-core pranks/stunts/challenges remain subpackages or get dedicated packages.
    Decide on image tagging and release versioning.

