File: 04_PRANKS_AND_STUNTS.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical prank/stunt framework, execution contract, data shapes, prank definitions, vehicle/stunt specs, fart meter, bottle rockets, score system, physics/ragdoll rules, and the final win condition for Redbulls Rampage 2.

Decision log — pranks and stunts canon
ID 	Decision 	Source
D-401 	Pranks are hybrid implementations: data-authored definitions plus code hooks for complex sequences. 	User answer
D-402 	All pranks use the flow interact → setup → trigger → effect → react for now. The framework will grow into missions and fancier sequences later. 	User answer
D-403 	Bottle rockets must be hidden in clothing, backpack, or under a hat. Roger lights them, then throws them or sets them on the ground pointed in a direction. They travel for 1 second and produce a loud bang and smoke. Aim is a game mechanic. Bottle rockets are a challenge level. 	User answer
D-404 	Mop buckets are placed in the world. Roger can steal one and push it into a classroom or down the stairs for a huge mess, or run with it in the hallway then hop in to ride it as it crashes through people. 	User answer
D-405 	The motorcycle is stored in the basement storage closet. Roger can ride it up stairs. A ramp in the courtyard allows a jump onto the roof. From the roof, there is a route to the outside world. Reaching the outside world is “School's out for Roger!” — the final win condition of the game. 	User answer
D-406 	Pull my finger can target any NPC except authorities. Mario gets mad; everyone else laughs. Available anywhere. 	User answer
D-407 	Crop dusting uses a fart meter. Eating food increases the meter. Chili, cabbage, and similar items in the backpack give an extra big boost. Cooldown: 180 seconds. 	User answer
D-408 	Locker pranks include open/jam, stuff item, surprise pop-out, graffiti. Only select lockers are interactable. 	User answer
D-409 	Prank severity uses a simple tier system (low/medium/high) for now. Numeric heat deltas can be layered later. 	User answer
D-410 	Pranks and stunts award points. A score layer exists in v0.1. 	User answer
D-411 	Vehicle physics are arcade-style for now. 	User answer
D-412 	Ragdoll should be used as much as possible. 	User answer

Prank execution contract

Every prank, canonically, uses the same flow for v0.1:

interact → setup → trigger → effect → react

Stage definitions
Stage 	Meaning 	Example (Fire Alarm)
Interact 	Player initiates with a valid prop/NPC in range. 	Roger grabs the alarm pull-handle.
Setup 	Optional short prepare state — animation, wind-up, target select, aim. 	Roger looks around, reaches up.
Trigger 	The decisive action fires. 	Roger pulls the handle.
Effect 	World response — VFX, physics, audio, state change. 	Bell rings, alarm loop, students react.
React 	NPC and authority response — barks, suspicion, heat, chase. 	Teachers look around; heat rises; nobody can ID Roger.

Agent rule: Every prank implementation must expose these stages as distinct hooks or state transitions. Do not collapse them into one function unless the prank is a deliberately trivial stub.

Growing later

The framework is designed to grow into missions and fancier sequences. Do not build mission logic now; but expose enough state that missions could be layered on top later (e.g., multi-stage setum, multi-target triggers, timed events).

Prank data schema v0.3
json

{
  "id": "prank.fire_alarm",
  "displayName": "Fire Alarm Pull",
  "tier": "high",
  "flow": ["interact", "setup", "trigger", "effect", "react"],
  "triggerVerb": "pull",
  "requiredProps": ["prop.fire_alarm.basic"],
  "allowedZones": ["hallway.*", "cafeteria.*"],
  "authorityIdentifiable": false,
  "heat": { "tier": "high", "delta": 2 },
  "points": { "base": 150, "bonus": [] },
  "setupSteps": [],
  "effectSteps": ["alarm.ring", "vfx.steam_burst", "audio.fire_bell_loop"],
  "reactSteps": ["authority.investigate_noise", "npc.panic_barks"],
  "npcReactionIds": ["barks.student.panic"],
  "audioCueIds": ["audio.sfx.fire_alarm_pull", "audio.amb.fire_bell_loop"],
  "animationIds": ["roger.pull_handle"],
  "failureModes": ["not_in_range", "already_active"],
  "cooldownSeconds": 30,
  "notes": "Source unknown to authorities; immediately triggers school-wide attention."
}

Rules for agents:

    id must be namespaced (prank.*, stunt.*, challenge.*).
    tier must be low, medium, or high.
    Numeric heat.delta may be authored in data but must map back to the tier system.
    points must be defined; value tunable.
    flow is fixed for v0.1; do not add new stages without a decision record.
    effectSteps and reactSteps must reference content IDs, not inline code.
    authorityIdentifiable must be set — default false for pranks like farts/alarms.

Canonical prank definitions v0.3

1. Pull My Finger
Field 	Value
ID 	prank.pull_my_finger
Tier 	low
Trigger verb 	offer_finger
Targets 	Any NPC except authorities
Zones 	Anywhere (hallways, cafeteria, classrooms, courtyard, basement)
Authority identifiable 	Yes if watched — Roger's own action, not a remote event
Heat 	Low; Mario targets escalate to Lunch Lady complaint
Points 	Small base for pulling it off; bonus if Mario or Freddys present
Cooldown 	None by default; per-target cooldown TODO

Setup: Roger extends finger toward target.
Trigger: Target grasps and pulls.
Effect: Cartoon fart SFX, cloud puff VFX, screen shake for nearby.
React:

    Mario → gets mad (anger meter rises; may trigger Lunch Lady complaint at threshold).
    Fat Freddy → laughs deeply.
    Crazy Freddy → high-pitched cackle.
    Generic students → laugh.
    Generic teachers are not targetable (authority exclusion is canon).

Notes: Canonically non-miss — a special case of the hybrid flow where setup is skipped and trigger auto-fires once the target is valid.

2. Crop Dusting Fart
Field 	Value
ID 	prank.crop_dust
Tier 	medium
Trigger verb 	crop_dust
Zones 	Anywhere with NPCs nearby; best in hallways and classrooms
Authority identifiable 	No — smell/sound event detectable, source unknown
Heat 	Medium tier event; authorities investigate but cannot ID Roger
Points 	Base + bonus for number of NPCs affected
Cooldown 	180 seconds (canon)

Fart meter system — canon:

    Roger has a fart meter meter that increases when he eats food.
    Backpack foods: chili, cabbage, and similar give an extra big fart boost.
    Fart meter powers crop-dusting farts. Bigger meter → bigger cloud/reaction.

Setup: Roger looks around, maybe steps behind a group.
Trigger: Roger lets loose a dust cloud.
Effect: Green cloud VFX, cartoon stink wave, crowd reaction.
React: NPCs wave hands, cough, back away; authorities investigate area; authorityIdentifiable is false.

TODO: Fart meter numeric scale (proposed 0–100), fill rates per food, cooldown vs meter interplay, whether meter is consumed fully or partially per use.

3. Mess With Mario
Field 	Value
ID 	prank.mess_with_mario
Tier 	medium (cafeteria-scoped)
Trigger verb 	varies by context: steal_ingredient, swap_label, flour_smoke, square_pizza_comment, etc.
Targets 	Mario
Zones 	Cafeteria, kitchen
Authority identifiable 	Yes if Mario/Lunch Lady see Roger
Heat 	Medium; high if Lunch Lady is triggered
Points 	Base; bonus if Mario anger meter crosses a threshold
Cooldown 	Mario anger cooldown TODO

Setup: Roger sneaks around the kitchen.
Trigger: Roger does something annoying (e.g., makes a square pizza, swaps salt for sugar, drops something on the line).
Effect: Kitchen chaos, Mario reaction animation, anger meter rise.
React: Mario gets mad. At sufficient anger, he complains to the Lunch Lady. She shouts “ROGER!” and starts chasing.

Notes: Mario is not a boss; the "mess with Mario" prank is the gateway to the cafeteria authority sequence. Need to define Mario's anger meter or complaint threshold in 03_CORE_LOOP.md.

4. Fire Alarm
Field 	Value
ID 	prank.fire_alarm
Tier 	high
Trigger verb 	pull
Zones 	Hallways
Authority identifiable 	No (unless seen pulling)
Heat 	High; school-wide event
Points 	High base; bonus for escaping the scene without being identified
Cooldown 	30 seconds (per prop)

Setup: Roger reaches up.
Trigger: Roger pulls handle.
Effect: Alarm loop, steam burst, red lights, students stream out of doors.
React: All authorities investigate; student panic; possible emergency-response NPCs; no direct ID of Roger.

5. Locker Pranks

Multiple pranks grouped here.

Canon options:
Sub-prank 	ID 	Effect 	Notes
Open/Jam Locker 	prank.locker_open / prank.locker_jam 	Door pops open, spills contents; jam requires a wrench or specific action 	Select lockers only
Stuff Item 	prank.locker_stuff 	Roger shoves an item into a locker (can be prank contraband) 	Can interact with Fat Freddy stash
Surprise Pop-Out 	prank.locker_surprise 	Item thrusts out at next open 	Requires a set prop
Graffiti 	prank.locker_graffiti 	Draws on locker 	Vandalism → clean graffiti chore in BUSTED

Tier: Low–medium depending on which.
Authority identifiable: Yes if watched.
Cooldown: Per locker.
Select lockers only: All locker banks exist, but only tagged lockers are interactable in v0.1.

6. Bottle Rockets
Field 	Value
ID 	prank.bottle_rocket / stunt.bottle_rocket
Tier 	high
Trigger verb 	light_and_throw / light_and_place
Zones 	Anywhere with clearance; best in hallways and courtyard
Authority identifiable 	No unless seen lighting it
Heat 	High
Points 	Base launch + bonus for hitting targets
Cooldown 	TODO — proposed 2 in backpack at a time

Canon mechanics:

    Hidden in clothing, backpack, or under a hat until drawn.
    Roger lights it, then either throws it (arc trajectory) or sets it on the ground and points it in a direction.
    It travels for 1 second — a fixed physics window regardless of direction.
    It ends with a loud bang and smoke.

Aim mechanic:

    Bottle rockets are a challenge level — aim is a proper mechanic.
    Proposed: hold-to-aim with a visible trajectory/arc line, release to fire.
    Thrown rockets use arc; ground-placed rockets fly straight along aimed direction.
    Scoring for near-misses/hits.

TODO: Number of rockets carried; whether a prank prop (lantern) exists; VFX/SFX for fuse, launch, pop; aim UI.

7. Mop Bucket
Field 	Value
ID 	stunt.mop_bucket_push / stunt.mop_bucket_ride
Tier 	Medium (mess) to High (stair ride)
Trigger verb 	push / mount
Hex 	Placed in world by map data
Authority identifiable 	Yes if watched
Heat 	Medium for a spill, High for a stair/people crash
Points 	Bonus for mess size, riders hit, stair length
Physics 	Arcade

Canon mechanics:

    Buckets are placed (world-authored). Roger can steal one.
    Push mode: Roger pushes the bucket. Can shove it into a classroom or down the stairs — huge mess, high attention.
    Ride mode: Roger runs with the bucket in the hallway, hops in, and rides it, crashing through people.

TODO: Water/suds physics; spill volume; whether pushing has a spin-up; whether buckets are one-time-use per room or reusable; ragdoll triggers on crashes.

8. Floor Waxer
Field 	Value
ID 	stunt.floor_waxer_ride
Tier 	Medium–High depending on chaos
Trigger verb 	mount
Zones 	Hallways, maintenance, basement
Physics 	Arcade
Notes 	Same vehicle family as mop bucket; motorized variant

Canon mechanics: Canon vehicle. Rideable. TODO: exactly where it lives and how it enters play — assume placed in janitor/maintenance areas, rideable into halls. Sliding/wobbling under control. Wax trails as VFX.

9. Motorcycle
Field 	Value
ID 	stunt.motorcycle_ride / stunt.motorcycle_roof_jump
Tier 	High
Trigger verb 	mount
Location 	Basement storage closet
Routes 	Can ride up stairs to reach other floors and the courtyard
Physics 	Arcade
Final win 	Yes — see below

Canon mechanics:

    Stored in a basement storage closet.
    Roger can ride it indoors, up stairs.
    There is a ramp in the courtyard.
    Proper execution of the ramp jump lets Roger land on the roof.
    From the roof, there is a route to jump to the outside world.

Final win condition — “School's out for Roger!”:

    Reaching the outside world via the roof route is the final win condition of the game.
    Implementation should present a celebratory sequence, recap/score summary, and end-state handling.
    Should not permanently lock the sandbox unless the game design says so — recommend allowing the player to continue after the win.

TODO: Layout of ramp; required speed/angle; crash consequences; whether mastery is multi-attempt; whether the game teaches it via hints/stunts; the "outside world" as a limited stunt space.

10. Ebike (deferred)

    “Maybe later.”
    Asset Roger could find, possibly in the basement.
    It is a vehicle.
    Do not implement in v0.1 unless a stub is trivial.

Vehicle/stunt physics rules v0.3

Canon

    Arcade physics for all vehicles for now.
    Vehicles: mop bucket, floor waxer, motorcycle, ebike (later).

Arcade rules v0.1

    Vehicles have tunable maxSpeed, accel, turnRate, friction.
    Vehicles do not need realistic wheeled simulation on v0.1; they may use a capsule/character controller with vehicle flavor.
    Fair, lightweight, forgiving collisions.
    Collisions with NPCs use ragdoll for the NPC hit (canon: ragdoll "as much as we can").
    Vehicle crash on Roger may trigger his own ragdoll; recoverable.

Agent rule: Do not implement full racing physics in v0.1. Optimize for the mop bucket ride and motorcycle ramp first. Keep physics independent of content — vehicle definitions in data.

Ragdoll policy v0.3

Canon

    Ragdoll as much as possible.

v0.1 coverage

    Roger can be knocked into ragdoll by:
        Vehicle collisions
        Hard landings
        Certain prank chain reactions
    NPCs ragdoll when hit by vehicles, bottle rockets, or major prank VFX (where feasible).
    Ragdoll should be funny and short, with a recover-to-idle path.
    Do not let ragdolls block core movement for more than a short window.

TODO: Ragdoll activation conditions per prank/vehicle; recovery timers; LOD/crowd constraints for NPC ragdolls.

Score and points layer v0.3

Canon

    Pranks and stunts award points.
    A score layer exists in v0.1.

Proposed scoring v0.1

    Base points per prank/stunt.
    Bonus points for:
        Number of NPCs affected
        Escaping unaware/without ID
        Vehicle stunts landed cleanly
        Near-miss bottle rocket aim
        Big mess distance
    Penalty TODO: get caught mid-stunt — points still awarded but reduced?

UI

    On-screen score pop-ups for pranks/stunts when they complete.
    Summary screen accessible in UI, not necessarily a mission objective.
    Persistent high-score records TODO in save.

Agent rule: Score values are data, not hardcoded. Keep the scorer decoupled from the prank execution; pranks emit score events.

Challenge definitions (bridging into 05)

Sloppy Joe Serving Challenge

    Canon: speed/accuracy serving line, kids grabbing, slap backs with serving spoon.
    TODO: scoring, difficulty, trigger.
    Tier: not a prank; treat as challenge.sloppy_joe_serving.
    Interactions: serve, slap child, spill, refill.

Bottle Rocket Aim Challenge

    Canon: bottle rockets are a challenge level due to aim mechanic.
    TODO: targets, scoring, layout.
    Treat as challenge.bottle_rocket_aim.

Motorcycle Roof Jump

    Canon: final challenge; jump to roof, then outside.
    Treat as challenge.motorcycle_roof. Final win condition.

Mop Bucket Stair Race? (not canon — reserve)

    Do not implement; leave space for later.

Tier/heat mapping v0.3

Simple mapping for v0.1 implementation:
Tier 	Heat delta proposal 	Cooldown flavor 	Example
Low 	+0.25 to +0.5 heat 	short 	Pull my finger
Medium 	+1 heat 	moderate 	Crop dust, mop bucket mess
High 	+2 heat 	long alarm/cooldown 	Fire alarm, bottle rocket, motorcycle chaos

Note: Heat caps at 3. High-tier events that exceed cap simply set heat to 3 or provide temporary chase override — see 03_CORE_LOOP.md. Values tunable.

Implementation priorities for agents

P0:

    Prank framework with interact/setup/trigger/effect/react states.
    Prank data schema validator.
    Pull my finger stub (non-authority target).
    Fire alarm prank (no source ID).
    Locker open/jam/graffiti.
    Mop bucket push + ride stubs.
    Bottle rocket light/throw/place + 1-second pop smoke.
    Score event emission for pranks.

P1:

    Crop dust with fart meter + food effects.
    Mario anger meter + Lunch Lady complaint trigger.
    Arcade motorcycle ride + basement → courtyard route.
    Motorcycle courtyard ramp + roof landing stub.
    Ragdoll on vehicle/NPC collisions.
    Bottle rocket aim UI + aim challenge stub.

P2:

    Phase in challenge layer with Sloppy Joe serving.
    Full final win sequence.
    Floor waxer polish.
    Ebike stub.

Acceptance criteria for prank framework v0.1

A prank is complete when:

    Its data definition exists in content with the v0.3 schema.
    It exposes all five flow stages as hooks or state transitions.
    It emits a score event with base and applicable bonuses defined in data.
    It contributes heat according to its tier.
    Its authorityIdentifiable flag is correctly set and respected by the detection system.
    It obeys canon cooldowns.
    It does not hardcode game logic outside its own data/code module.
    It has bark/audio/VFX stubs wired.
    It can be replayed/retriggered through the interaction system without manual reset.

Agent handoff notes

    Prank/stunt agent owns: prank definitions, prank framework, prank executor, score emitter, vehicle physics tuning, ragdoll trigger wiring, final win condition executor.
    Must coordinate with: core-loop agent (heat/score/detection), character agent (NPCs, bark hooks), content/map agent (prank placement, props, leaderboards, lockers), audio/visual agent (VFX/SFX stubs).
    Must not touch: authority state machine, cutscene manager, map layout, or any core-game state that isn't prank-related unless assigned.
    First prank task acceptance: Fire alarm prank end-to-end with VFX/SFX stubs, heat event, no source ID, score event. Pull my finger on Mario triggering anger meter + Lunch Lady complaint stub.

