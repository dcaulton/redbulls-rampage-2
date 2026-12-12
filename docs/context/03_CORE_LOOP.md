File: 03_CORE_LOOP.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical start state, sandbox loop, heat/detection model, chase/escape rules, BUSTED consequences, inventory/reset rules, challenge layer, cutscene rules, and save behavior for Redbulls Rampage 2.

Decision log — core loop canon
ID 	Decision 	Source
D-301 	Roger starts at the north entrance of Hinsdale South High School. Buses stop there; students stream in around Roger. It is 7:50 AM; school starts in 10 minutes. Morning PA announcements come soon. 	User answer
D-302 	Heat is a 0–3 scale. It cools down over 180 seconds for now. 	User answer
D-303 	Line of sight is intentionally unreliable; breaking sightlines and walking away is a valid evasion strategy. 	User answer
D-304 	Crop-dusting farts are immediately detected as an event, but authorities cannot identify Roger as the source. 	User answer
D-305 	Fire alarms are immediately detected as an event, but authorities cannot identify Roger as the source. 	User answer
D-306 	Noise/attention priority: bottle rockets and fire alarms highest; crashes and farts next; band noise and floor waxer lowest. 	User answer
D-307 	Authority state machine confirmed: patrol → suspicious → chase → catch → BUSTED → return. 	User answer
D-308 	Roger can escape by breaking line of sight, entering another zone, hiding in a classroom/locker, or using safe zones. 	User answer
D-309 	The safe zone is the cafeteria kitchen walk-in cooler. It only works if Roger “plays it cool” and does not anger Mario or the Lunch Lady. 	User answer
D-310 	BUSTED outcome is selected based on prank/catch context, not purely random. 	User answer
D-311 	Extreme BUSTED outcomes include in-school suspension and detention, but are not implemented first. First BUSTED outcomes are mid-level: peel potatoes, clean graffiti, take out garbage, help teachers. 	User answer
D-312 	After BUSTED, there is a partial reset. Roger does not keep collectibles for now. 	User answer
D-313 	Inventory system: Roger can stash items in a locker when not actively spotted, and can try to recover them later. 	User answer
D-314 	Challenge layer is deferred but space must be left for it. First challenge: serving Sloppy Joes to a rowdy crowd — speed and accuracy, with kids grabbing at the serving line and needing to be slapped back with the serving spoon. 	User answer
D-315 	Cutscenes pause the game and can be skipped immediately. 	User answer
D-316 	Sandbox progress persists in v0.1 save. 	User answer

Session start

Spawn — fresh session

    Location: North entrance of Hinsdale South High School.
    Time: 7:50 AM. School starts in 10 minutes.
    Context: Buses are stopping. Students stream in around Roger.
    Ambient: Morning PA announcements begin soon.
    Player state: Roger starts with backpack (carried) and default outfit — orange Bears jersey, black sideways cap, orange Bears jumpsuit.
    Canon rule: The north entrance must feel like a lived-in school morning arrival, not an empty lobby.

TODO: confirm

    Does Roger start with any items in inventory beyond backpack? Assume empty for now.
    Are the buses visible/rideable? ASSUMPTION: visible set dressing only, not rideable.
    Is there an initial non-blocking tutorial prompt? Assume optional hint only.
    Exact PA announcement list — TODO in 06_AUDIO_AND_VISUAL_STYLE.md / content data.

Spawn — after BUSTED

    Location: Hallway nearest the area where Roger performed his punishment.
    Heat: Cleared to 0.
    State: Partial reset applied (see reset rules).
    Canon rule: Roger does not respawn at the north entrance after BUSTED unless the punishment area is there.

Core sandbox loop v0.3

    Explore the school across floors, wings, basement, and courtyard.
    Discover props, NPCs, routes, stunt lines, and prank opportunities.
    Interact — prank, stunt, ride a vehicle, trigger alarm, mess with Mario, use lockers, perform music.
    World reacts — NPC barks, noise events, suspicion, heat escalation, audio/VFX.
    Evade — break line of sight, change zones, hide in classroom/locker, use safe zones correctly.
    Get caught or escape.
    If caught: play BUSTED sequence (~30 seconds).
    Heat clears, partial reset applies, Roger respawns in nearest hallway to punishment area.
    Recover stashed items from lockers later.
    Repeat.

This is a consequence loop, not a mission loop. Optional challenge content is layered on top without replacing sandbox play.

Heat model v0.3

Canon

    Scale: 0–3.
    Cooldown: Fully cooled in 180 seconds for now. Exact decay curve TODO — assume linear decay for first implementation.
    Purpose: Aggregate attention that modulates authority behavior and response intensity.

Proposed heat levels — needs implementation confirmation
Heat 	Label 	Behavior
0 	Calm 	Authorities patrol normally; no focused suspicion.
1 	Noticed 	Authorities may glance, show suspicion, or investigate nearby noise.
2 	Suspected 	Hall monitors/teachers approach; chase likely if Roger is seen near a recent incident.
3 	Wanted 	Active pursuit; VP/principal may respond if in main-office area; Lunch Lady may respond in cafeteria.

TODO: Does heat cap at 3 or can temporary spike states exceed 3 for chases? Assume capped but chase state can override.

Heat sources — priority v0.1
Action 	Heat tier 	Notes
Bottle rocket launch/impact 	Top 	Immediate attention event
Fire alarm pull 	Top 	School-wide alarm; source unknown
Crash/collision/chaos 	Next 	Localized noise
Crop-dusting fart 	Next 	Event detected; source unknown
Band noise 	Low 	Attention, but not pursuit-level by itself
Floor waxer / vehicle noise 	Low 	Attention if nearby, but not school-wide

TODO: Exact numeric heat deltas per action belong in 04_PRANKS_AND_STUNTS.md and content data.

Special canon rules

    Crop dusting: immediately detected by authorities as an event, but they cannot identify Roger as the source. Fart cloud VFX/audio fires. Authorities react to the smell/cloud zone, not to Roger directly.
    Fire alarm: immediately detected, school-wide alarm, but authorities cannot identify Roger as the source unless they saw him pull it.
    Line of sight: intentionally unreliable. Roger can reduce detection probability by walking away, breaking line of sight, changing zones, or hiding.

Authority state machine v0.3

Canon states:
patrol → suspicious → chase → catch → BUSTED → return

State definitions — v0.1 draft
State 	Description
Patrol 	Default behavior. Authorities move along routes/areas.
Suspicious 	Authority has noticed something. Investigates noise, looks around, approaches last known area.
Chase 	Authority actively pursues Roger.
Catch 	Authority reaches Roger; triggers BUSTED.
BUSTED 	Comedic consequence sequence runs (~30 seconds).
Return 	Roger respawns after punishment; heat clears; partial reset applies; sandbox resumes.

TODO:

    Transition conditions and timers per state.
    Can suspicion decay back to patrol if Roger is unreachable?
    Can chase end in escape and return to patrol?
    Does a caught state always trigger BUSTED, or can Roger squirm free? Assume BUSTED for now.
    Which authorities can enter which states in which zones.

Chase and escape rules v0.3

Canon escape methods

    Break line of sight.
    Enter another zone.
    Hide in a classroom.
    Hide in a locker. TODO: Is locker-hiding a real mechanic using locker props? Assume yes as stub; details in 04/05.
    Use safe zones correctly.

Safe zone — cafeteria walk-in cooler

    Location: Cafeteria kitchen.
    Canon effect: Safe from chase if Roger “plays it cool.”
    Condition: Only works if Roger does not get Mario or the Lunch Lady mad.
    Implementation TODO: Define “playing it cool” — e.g., no recent Mario annoyance, no active Mario anger meter high, no Lunch Lady heat in cafeteria.

Canon rule: The walk-in cooler is a safe zone, not a magic invisibility box. It must be entered and used under the canon conditions. If Mario/Lunch Lady are angry, the cooler does not protect Roger.

Other escape behaviors

    Authorities should lose track if Roger moves far enough or sightline is broken for long enough. TODO: escape timer values.
    Zone transitions should break chase if they enter different authority operating area.
    Classrooms are excellent hide spots because they are enterable, often have two hallway doors, and have courtyard/exterior windows.
    Lockers: TODO: confirm whether Roger can physically hide in a locker or only interact/stash. ASSUMPTION: locker-hiding is a stub for full implementation later.

BUSTED sequence v0.3

Canon

    Triggered when Roger is caught.
    Length target: 30 seconds.
    Format: hybrid — chore/cutscene/mini-interaction.
    Outcome selection: based on prank/catch context.
    Funny first, reversible, short.
    Cutscenes (including BUSTED framing) pause the game and can be skipped immediately.

BUSTED outcome table v0.1
Context 	Outcome candidate 	Implementation priority
Cafeteria prank/chase, Mario/Lunch Lady context 	Peel potatoes 	P0
Hallway vandalism/graffiti, hall monitor/teacher catch 	Clean graffiti 	P0
General trash/garbage, hallway catch 	Take out garbage 	P0
Classroom/teacher context 	Help teachers 	P0
Detention (higher severity) 	Detention 	Deferred
In-school suspension (highest severity) 	In-school suspension 	Deferred
Extreme heat / principal or mom call 	Call to Mom 	Deferred

TODO:

    Which prank/catch combos map to which outcome.
    Is the player able to control the chore or only watch?
    Are chores minigame-optional or forced short sequences?
    Does the outcome vary by heat at catch time?
    Skippability: yes, immediate.

After BUSTED

    Heat clears to 0.
    Partial reset applies.
    Roger respawns in the hallway nearest the punishment area.
    Inventory is not kept (collectibles are lost for now).

Reset and persistence rules v0.3

Partial reset after BUSTED

Canon: partial reset, not full session wipe.

TODO: implement and tune:

    Which prank props reset? Assume prankable props reset to usable state.
    Which world decor/messes persist? Assume temporary VFX/mess resets or fades.
    Does Roger keep non-collectible equipment? Assume vehicle placement is world-state, not inventory.
    Collectibles: not kept after BUSTED for now.
    Stashed locker items: TODO — do they survive BUSTED? Recommend yes, with locker state persisting as stash on purpose so the player can try to recover later.

Sandbox progress persistence (v0.1 save)

    Settings persist.
    Unlocks/progress: assume minimal for first build.
    Cutscene watched states persist so cutscenes don’t repeat.
    Challenge best scores: TODO.
    Sandbox state: enough to satisfy v0.1 — likely settings + watched cutscenes + maybe stash contents.

Inventory and locker stash system v0.3

Canon

    Roger has a backpack. He can put it in his locker.
    Inventory system exists.
    Roger can stash items in a locker when he is not actively spotted.
    Roger can try to come back later to recover stashed items.
    Roger does not keep collectibles after BUSTED for now.

Proposed rules — needs confirmation

    Roger can carry a small number of items in backpack.
    Stashing requires being at a locker and not actively spotted by an authority.
    Stashed items persist in locker state and can be recovered later.
    Collectibles in inventory are lost on BUSTED.
    Stashed items in lockers: TODO — recommend survive BUSTED so recovery is meaningful.

Interfaces needed:

    inventory.add/remove/has
    locker.stash/retrieve/list
    stealth.isActivelySpotted(roger)

Contraband stashing with Fat Freddy

    Separate from lockers.
    Roger can stash contraband with Fat Freddy while being chased.
    Rules TODO in 02_CHARACTERS.md:
        Whether food bribe required.
        How long stash lasts.
        Whether authorities search Freddy.

Challenge layer v0.3 (deferred)

Canon

    Leave space for a challenge layer; not the primary mode.
    First challenge: serving Sloppy Joes to a rowdy bunch of kids.
    Mechanics: speed and accuracy.
    Kids grab at the serving line.
    Roger can slap them back with the serving spoon.

TODO:

    Challenge trigger location/time.
    Scoring rules (served correctly, spilled, slapped kids, etc.).
    Difficulty scaling.
    Reward type (cosmetic, score record, unlock). Suggest score record first.
    Whether it is a menu-selected challenge or in-world optional event.

Implementation guidance for agents: Build the challenge as an optional module that depends on the core interaction/score systems. Do not hardcode challenge logic into the core loop.

Cutscene rules v0.3

Canon

    Cutscenes pause the game.
    They can be skipped immediately.
    Infrequent for now.
    Actively looking for trouble should hit one every few minutes.

Proposed implementation

    Cutscene manager enters a paused state; input for skip is available from frame one.
    On skip or end: resume previous sandbox state.
    No cutscene should block sandbox for long; treat all as short scenes.
    First cutscene set is defined in 02_CHARACTERS.md.

TODO:

    Skip button mapping and UI.
    Whether cutscenes have a “pause menu” option.
    Whether cutscenes auto-resume after last frame.

Morning PA announcements

    Occur in the opening context (7:50 AM, school starts in 10 minutes).
    Canon flavor, not mandatory. Assume flavor/ambient first; may later become quest/system hooks.

TODO:

    PA speaker locations/audio behavior.
    First lines and voice.
    Whether PA announcements can trigger challenges or cutscenes later.

Acceptance criteria for core loop implementation v0.1

A core-loop task is complete when:

    Player spawns at north entrance with morning arrival context.
    Heat 0–3 exists, increases from defined sources, and cools down over 180 seconds.
    Authority state machine patrol → suspicious → chase → catch → BUSTED → return runs end-to-end for at least one authority.
    Breaking line of sight, changing zones, and hiding reduce detection.
    Walk-in cooler safe zone works only under canon conditions.
    BUSTED selection uses catch context, lasts ~30 seconds, pauses gameplay, and can be skipped.
    Heat clears after BUSTED; partial reset applies; respawn is nearest hallway to punishment area.
    Inventory/locker stash stubs exist; locker stash survives to be recovered later.
    No hardcoded BUSTED, challenge, or prank behavior inside unrelated systems.
    Cutscenes pause and are skippable immediately.

Agent handoff notes

    Core loop agent owns: game state, heat system, authority state machine, chase/escape rules, BUSTED manager, reset manager, cutscene pause/skip manager.
    Must coordinate with: character agent for authority behavior hooks; prank agent for heat sources; map agent for zone transitions and safe zones; inventory agent for reset interactions.
    Must not touch: prank definitions, character models, map layout, audio asset implementation unless assigned.
    First core-loop task acceptance: one teacher authority patrols a hallway, sees Roger pranking, becomes suspicious, chases, catches, plays a skippable 30-second BUSTED, clears heat, respawns Roger, partial-resets world.

