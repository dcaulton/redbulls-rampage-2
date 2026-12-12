File: 09_ACCEPTANCE_AND_RISKS.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical v0.1 scope, shipped definition, vertical slice acceptance criteria, wave/playtest cadence, feel targets, performance acceptance philosophy, browser matrix, living risk register, scope-creep guardrails, abort/pivot criteria, release checklist, and agent handoff for Redbulls Rampage 2.

Decision log — acceptance and risk canon
ID 	Decision 	Source
D-901 	v0.1 definition confirmed: north entrance spawn, one hallway zone, one teacher authority loop (patrol → suspicious → chase → catch → BUSTED → return), two pranks (pull_my_finger, fire_alarm), HUD, one cutscene stub, save stub, container deploy. 	User answer
D-902 	Vertical slice and v0.1 are the same milestone. No separate pre-v0.1 gate. 	User answer
D-903 	Playtests happen after each wave, not after every packet. Feel targets are required. 	User answer
D-904 	FPS is flexible. The acceptance criterion is “not awkward and feels immersive,” not a hard 60 fps gate. Performance is judged by playtest feel plus documented frame-time data. 	User answer
D-905 	Browser matrix: Chromium first. WebGL2 fallback is the CI smoke path. Firefox/Safari are out of scope for v0.1. 	User answer
D-906 	Living risk register is maintained in this doc. Each risk has ID, description, likelihood, impact, owner, mitigation, status. 	User answer
D-907 	All proposed top risks matter: WebGPU/WebGL2 parity, arcade vehicle feel, authority/stealth readability, BUSTED comedic timing, content pipeline discipline, serial-agent throughput, container/k8s deploy drift. 	User answer
D-908 	Scope-creep guardrails confirmed: multiplayer, mobile, backend services, full outside-world render, and accessibility are excluded from v0.1. Generated voice and ebike are deferred, not excluded — they are allowed as future phases, just not v0.1. 	User answer
D-909 	Shipped means deployed. v0.1 is shipped when merged to main and live at redbulls-rampage.dcaulton.dev. There is no separate manual release gate beyond human PR approval and CI. 	User answer
D-910 	Abort/pivot criteria: failed merges deserve reevaluation. Feel regressions over a couple of generations are unacceptable; occasional subsection regressions are expected and tolerable if caught and fixed in the next wave. 	User answer
D-911 	Waves are the playtest and merge cadence. A wave is a sequence of packets from 08_AGENT_WORKFLOW.md Wave 1 table, ending in a human playtest. 	Proposed (derives from D-903)
D-912 	Feel targets are proposed below and are confirmed or adjusted at the first playtest, not locked in advance. 	Proposed

v0.1 definition

Canon

v0.1 = the vertical slice. It is one milestone, not two.

v0.1 must include:
# 	Feature 	Canon / Source
1 	Monorepo boots; app loads in Chromium with WebGPU preferred, WebGL2 fallback 	D-701, D-714
2 	Roger spawns at north entrance, 7:50 AM, buses, students streaming, PA context 	D-301
3 	Roger can move (run, jump) and one parkour/vault stub 	D-104
4 	One streamed hallway zone with select interactable lockers, one fire alarm, one bottle-rocket locker, one mop bucket, one PA speaker 	D-502, D-504, D-510
5 	One teacher authority runs patrol → suspicious → chase → catch → BUSTED → return 	D-307
6 	Heat 0–3 with 180s cooldown, influenced by at least two prank sources 	D-302
7 	prank.pull_my_finger runs full five-stage flow, blocked on authorities, Mario anger stub 	D-401, D-406
8 	prank.fire_alarm runs full five-stage flow, source unknown to authorities, heat + score 	D-304, D-401
9 	Score layer awards points for both pranks 	D-410
10 	Notebook/graffiti HUD: heat, score, interaction prompt, pause, cutscene skip stub 	D-603
11 	cutscene.class_bored plays in-engine/comic hybrid, pauses simulation, skips immediately 	D-610, D-315
12 	Save adapter reads/writes versioned save envelope; settings persist 	D-705, D-316
13 	BUSTED sequence ~30 seconds, skippable, partial reset, respawn nearest hallway, heat cleared 	D-117, D-118, D-312
14 	Content JSON validates against schemas with cross-reference checks 	D-706
15 	Debug overlay: backend/quality tier, FPS, active zone, heat, score, content errors 	07_TECH_ARCHITECTURE.md
16 	Container builds and serves static app; k8s base deploys to redbulls-rampage.dcaulton.dev 	D-708, D-909

v0.1 explicitly does NOT include (see guardrails below).

Shipped definition (D-909)

v0.1 is shipped when:

    The final wave’s PRs are merged to main.
    All CI gates pass on main.
    The container image is built and pushed.
    Kubernetes manifests are applied and healthy.
    https://redbulls-rampage.dcaulton.dev serves the built app.
    A smoke check confirms the app boots and Roger spawns.
    A final human playtest passes the v0.1 acceptance checklist.

No separate release branch, no staging gate, no manual kubectl edits. Merge-to-main plus CI plus deploy equals shipped.

Vertical slice acceptance criteria

These are the checks the SMOKE-001 packet and a human playtest verify. They expand the v0.1 table into testable form.

Boot and renderer

    App boots in Chromium without fatal error.
    WebGPU backend is selected when available; WebGL2 fallback is selected when not.
    Debug overlay shows the selected backend and quality tier.
    If WebGPU init fails at runtime, the app falls back to WebGL2 without a full reload (or with a reload and a clear message — decide in ARCH-001 packet).
    If WebGL2 also fails, a clear error screen is shown. The app does not pretend to run.

Spawn and movement

    Roger spawns at north entrance at 7:50 AM context (bus/student set dressing, PA stub).
    Roger can walk, sprint, jump.
    At least one vault/parkour stub works on a hallway prop.
    Camera is third-person hybrid; orbit input responds.
    Roger’s movement does not feel awkward or unresponsive at first playtest.

Hallway zone

    Hallway zone streams in and out; whole campus does not load.
    One select locker is interactable; other lockers are visible but inert.
    One fire alarm is interactable.
    One bottle-rocket locker is interactable and contains bottle rocket pickup stub.
    One mop bucket is placed and can be pushed or mounted (stub).
    One PA speaker exists and has an announcement stub hook.
    Interactables have debug labels.

Authority loop

    One teacher patrols the hallway zone.
    Teacher transitions patrol → suspicious on a valid trigger (prank noise, visibility).
    Teacher transitions suspicious → chase when Roger is confirmably suspected.
    Teacher transitions chase → catch when in range with line of sight.
    BUSTED stub plays, ~30 seconds, skippable, pauses simulation.
    Heat clears to 0 after BUSTED.
    Roger respawns in hallway nearest punishment area.
    Teacher returns to patrol.
    Roger can escape by breaking line of sight, hiding in a classroom, or leaving the zone.

Heat and score

    Heat 0–3 exists and displays in HUD.
    fire_alarm raises heat per its tier.
    pull_my_finger raises heat per its tier and appropriately identifies Roger if seen.
    Heat cools down over 180 seconds.
    Both pranks award points and pop a score notification.

Pranks

    prank.pull_my_finger runs interact → setup → trigger → effect → react.
    prank.pull_my_finger is blocked on authority NPCs.
    prank.pull_my_finger on Mario raises his anger stub (complaint to Lunch Lady is a stub, not required for v0.1).
    prank.fire_alarm runs interact → setup → trigger → effect → react.
    prank.fire_alarm does not identify Roger as source when unseen.
    Both prank data records validate against the schema.

Cutscene

    cutscene.class_bored plays, pauses simulation, and skips immediately.
    After skip or end, sandbox resumes previous state.

Save

    Save envelope versioned and written/read.
    Settings persist across reload.
    Watched-cutscene stub persists.

Content and tooling

    pnpm content:validate passes with cross-reference checks.
    pnpm assets:validate passes.
    Debug overlay surfaces content validation errors in dev.

Build and deploy

    pnpm build produces a deployable static bundle.
    Docker image builds and serves the app.
    Kubernetes base deploys to redbulls-rampage.dcaulton.dev.
    /healthz returns 200 from the container.
    index.html and content manifest are served no-cache; hashed assets are immutable-cached.
    Image tag is immutable (commit SHA or semver), not latest.
    Debug overlay is stripped or dev-gated in the production build.

Human playtest

    Full loop is playable start to finish without developer intervention.
    Smoke check confirms app boots and Roger spawns at the prod domain.
    No blocking issues from the playtest checklist in the prior wave(s).

Feel targets v0.3

Canon: FPS

