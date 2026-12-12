File: 01_CANON_WORLD.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical world, setting, mode, consequences, campus layout, and authority rules for Redbulls Rampage 2.

Decision log — world canon
ID 	Decision 	Source
D-101 	RBR2 is a 3D browser game, not a side-scroller. 	Project direction
D-102 	RBR2 starts as a sandbox-first, pure-exploration game. 	User answer
D-103 	The school has 3 floors plus a basement, multiple wings, a rectangular footprint, and a large open courtyard in the middle. 	User answer
D-104 	Roger can run, jump, climb, vault, parkour, ragdoll-stunt, ride vehicles, and possibly ride an ebike/pop wheelies. 	User answer
D-105 	Mario is a recurring rival, not a boss. If angered enough, he complains to the Cafeteria Lunch Lady, who is an authority. 	User answer
D-106 	Fat Freddy and Crazy Freddy are the other two Redbulls. They appear in-school and in cutscenes. Their punk band is intentionally bad: banging on stuff, noise, shouted singing. 	User answer
D-107 	Audio starts with SFX and barks, evolving later toward generated voice. 	User answer
D-108 	Art style is TBD; reference/inspiration samples are still pending. 	User answer
D-109 	Copyright/trademark is not a blocker for this project; it is not shipping. Names are dev canon. 	User answer
D-110 	v1 was a JavaScript side-scroller, never developed far: https://github.com/dcaulton/redbulls-rampage.git. RBR2 is a different game; no v1 review is needed. 	User answer
D-111 	The school is Hinsdale South High School. Mascot is the Hornet. Colors are black and yellow. 	User answer
D-112 	The school has 3 floors plus a basement. Basement contains janitor stuff, book/desk storage rooms, an underground track with a low ceiling, and a caged weight room in the center of the track. 	User answer
D-113 	All classrooms are enterable. Many have two doors to the same hallway. All have windows facing the courtyard or building exterior. 	User answer
D-114 	Floor traversal is by stairs and parkour. 	User answer
D-115 	Hallway authorities are teachers and hall monitors. Vice principal and principal operate only near the main office. The Lunch Lady operates only near the cafeteria. 	User answer
D-116 	Detection is a hybrid model: line-of-sight, noise/attention, alarms, and NPC reports are in scope; exact tuning belongs in 03_CORE_LOOP.md. 	User answer
D-117 	BUSTED is a hybrid chore/cutscene/mini-sequence, currently targeted at 30 seconds. 	User answer
D-118 	After BUSTED, heat is cleared and Roger respawns in the hallway nearest the area where he performed his punishment. 	User answer
D-119 	Cutscenes are infrequent for now, skippable, and should be encounterable every few minutes if the player is actively looking for trouble. 	User answer
D-120 	The courtyard is the supreme stunt space. Canon stunt examples include a motorcycle ramp jump to the roof, bottle rockets, trees, and a stage where the Redbulls sometimes perform. 	User answer
D-121 	The ebike is “maybe later.” It is a vehicle asset Roger could find, possibly in the basement. 	User answer
D-122 	No v1 code/asset/lore review is needed. This game is different. 	User answer
kkKKkk
World summary

Redbulls Rampage 2 is set at Hinsdale South High School, a stylized 3D campus with three floors plus a basement, multiple wings, and a large central courtyard.

Roger — an orangutan high-school student, cafeteria sous chef, prankster, and member of the three-orangutan punk-noise band The Redbulls — can explore the school, trigger pranks and stunts, annoy Mario, deal with authorities, and either escape or get caught in a comedic BUSTED sequence.

The initial game mode is sandbox-first pure exploration. There are no mandatory missions in v0.1. The world creates opportunities for self-directed mischief: pranks, props, stunts, NPC reactions, chases, consequences, and optional goals later.

Tone: Cartoon slapstick. Mischief is exaggerated, low-violence, and reversible. Mario is a comic rival, not a villain. Getting caught is part of the fun, not a hard fail.

ASSUMPTION: The school layout is inspired by Hinsdale South High School but will be stylized/blocked-out for gameplay, not a surveyed architectural replica.

Canon setting facts

School identity

    Name: Hinsdale South High School
    Mascot: Hornet
    Colors: Black and yellow
    Signage/visual identity: Hornet motifs, black/yellow school colors, stylized high-school signage. Exact logo treatment TODO in 06_AUDIO_AND_VISUAL_STYLE.md.
    Footprint: Rectangular building complex.
    Courtyard: Large open central courtyard.
    Floors: 3 floors plus a basement.
    Wings: Multiple wings. Exact count and names are TODO: confirm; use generic zone names until then.
    Traversal: Stairs and parkour. No elevators canon unless added later.
    Classrooms: All enterable. Many have two doors to the same hallway. All have windows facing either the courtyard or the building exterior.
    Zone streaming: The campus must be divided into streamable zones for WebGPU/WebGL2 performance.

Campus zones v0.3

    Cafeteria and Kitchen — Roger’s sous-chef workplace, Mario’s domain, Lunch Lady authority presence, food props, carts, mops, waxers.
    Hallways and Locker Banks — primary prank/traversal space, lockers, fire alarms, bottle rockets, teacher/hall-monitor patrols.
    Classrooms and Music Room — all classrooms enterable; many with two hallway doors and courtyard/exterior windows. Quiet areas, hide spots, disruption opportunities, band context.
    Administration / Main Office — principal’s office, front office, detention room, VP/principal presence. High-risk area.
    Courtyard, Outdoor Yard, Parking, and Loading Area — supreme stunt space, open traversal, bottle rockets, trees, Redbulls stage, motorcycle ramp jump to roof, escape routes.
    Basement — janitor stuff, book/desk storage rooms, underground track with low ceiling, caged weight room in the center of the track. Potential ebike placement later.
    Connective Spaces — stairs, breezeways, ramps, maintenance corridors, courtyard perimeter.
    Roof (stunt-access) — reachable at least via the courtyard motorcycle ramp stunt. Not yet a full exploration zone; treat as stunt destination/rooftop traversal space.

Floor and wing notes

    3 floors + basement. Floor labels and floor-specific content are TODO.
    Multiple wings around the central courtyard. Exact wing layout is TODO; map agents should use blockout zones first.
    Classroom rules are strong canon: every classroom is enterable, many have two doors to the same hallway, and every classroom has courtyard or exterior windows. Map/classroom prefabs must respect this.
    Parkour routes should connect floors, courtyards, classrooms, stairs, and possibly roof access stunts.
    Basement track: low ceiling, track loop, weight room in the center behind a chain-link cage. This should be a distinct traversal/stunt/prank space with its own audio and lighting mood.

Sandbox mode rules

    Primary mode: Sandbox exploration.
    Required objectives: None at first.
    Optional content: Pranks, stunt routes, collectibles, challenges, score attacks, photo mode maybe later.
    Player expression: Explore, experiment, cause mischief, evade, get caught, recover, repeat.
    Session shape: Open-ended; no fixed mission structure unless later added as optional objectives.
    World state: TODO: confirm whether pranks/messes persist, reset after BUSTED, or reset on session reload. Heat is explicitly cleared after BUSTED.

Core sandbox loop v0.2

    Explore the school across floors, wings, basement, and courtyard.
    Discover props, NPCs, routes, and stunt opportunities.
    Interact: prank, stunt, mess with Mario, ride a vehicle, trigger alarm, perform music, etc.
    World reacts: NPC barks, authorities notice, heat/attention changes, audio/VFX fire.
    Evade or get caught.
    If caught: play a BUSTED sequence lasting about 30 seconds.
    Heat clears; Roger respawns in the hallway nearest the punishment area.
    Return to sandbox and repeat.

This is a consequence loop, not a mission loop.

Authorities and consequences

Authority roster v0.3
Authority 	Operating area 	Notes
Teachers 	Hallways, classrooms 	React to pranks, scold, report, or chase. Exact behavior TODO in 03_CORE_LOOP.md.
Hall monitors 	Hallways 	Patrol hallway zones. Detection/chase role.
Vice Principal 	Main office area only 	Higher authority near administration.
Principal 	Main office area only 	Highest school authority near administration.
Cafeteria Lunch Lady 	Cafeteria area only 	Canon authority. Triggered by Mario complaints and cafeteria chaos.
Mario 	Cafeteria/kitchen 	Rival, not an authority. Can complain to Lunch Lady when angry enough.

Canon rule: Principal and VP do not patrol general hallways; they operate near the main office. Lunch Lady does not patrol the whole school; she operates near the cafeteria.

Detection model — hybrid, high-level

Detection is hybrid and should combine:

    Line-of-sight — authorities see Roger doing suspicious things.
    Noise/attention — alarms, crashes, bottle rockets, yelling, band noise, floor waxer revs, etc.
    Alarm escalation — fire alarms and major chaos increase response.
    NPC reports — teachers, hall monitors, Mario/Lunch Lady complaints, student reactions.
    Heat/wanted state — aggregate attention that escalates authority behavior.

Detailed tuning, cones, timers, and state transitions belong in 03_CORE_LOOP.md.

BUSTED sequence

When Roger is caught, the game enters a comedic BUSTED sequence rather than a generic fail screen.

Canon outcomes:

    Chore — mopping the floor, banging erasers for a teacher, making copies for a teacher, passing out papers for a class, etc.
    Detention
    Call to Mom

Rules v0.3:

    BUSTED is funny first.
    Target length: 30 seconds for now.
    Format: hybrid — chore/cutscene/mini-sequence, not purely a cutscene and not a long minigame.
    After BUSTED: heat is cleared.
    After BUSTED: Roger respawns in the hallway nearest the area where he did his punishment.
    Consequences are short and reversible.
    The player returns to sandbox afterward.
    Whether pranks/messes are cleaned up on BUSTED is TODO.

BUSTED severity table v0.1 — needs implementation confirmation:
Caught by / context 	Likely BUSTED outcome 	Severity
Teacher, minor prank 	Chore (erasers, papers, copies) 	Low
Hall monitor, repeated mischief 	Chore or short detention 	Medium
Principal / VP near main office, high heat 	Detention 	High
Mario complaint via Lunch Lady 	Cafeteria chore / Lunch Lady scolding 	Medium–High
Fire alarm / extreme chaos 	Call to Mom or detention 	High

Mario and the Lunch Lady

Mario

    Species: Chimp.
    Role: Italian transfer student; full chef in the cafeteria.
    Relationship to Roger: recurring rival and comic foil.
    Mario is not a boss.
    Mario can become angry over Roger’s cafeteria pranks, food interference, kitchen chaos, etc.
    At sufficient anger, Mario complains to the Cafeteria Lunch Lady, who is an authority.

TODO in 02_CHARACTERS.md and 03_CORE_LOOP.md:

    Mario anger meter or complaint trigger.
    Mario’s idle/patrol behavior in the cafeteria.
    Whether Mario chases, throws food, blocks paths, or only reports.
    How Lunch Lady responds after a complaint.
    Whether Mario can be pranked repeatedly or has cooldowns.

Lunch Lady

    Canon authority near the cafeteria.
    Triggered by Mario complaints and/or cafeteria chaos.
    Does not patrol the whole school.
    Exact appearance, name, voice, and behavior are TODO in 02_CHARACTERS.md.

The Redbulls

    Roger — member; orangutan student, sous chef, prankster.
    Fat Freddy — member. Exact species/visuals TODO: confirm; presumed orangutan unless changed.
    Crazy Freddy — member. Exact species/visuals TODO: confirm; presumed orangutan unless changed.

Band canon:

    Three-orangutan band.
    They are not very good.
    They bang on stuff, make noise, and kind of sing like a punk band.
    They appear in the school and in cutscenes.
    The courtyard has a stage where they sometimes perform.

TODO:

    Where Fat Freddy and Crazy Freddy hang out or practice.
    Are they interactable NPCs, prank helpers, bandmates in a music minigame, or ambient characters?
    What triggers their cutscenes and courtyard performances?
    What are their exact visual designs and noise-making roles?

Movement and traversal canon

Roger’s movement set currently includes:

    Running
    Jumping
    Climbing
    Vaulting
    Parkour
    Ragdoll stunts
    Vehicle riding: mop bucket, floor waxer
    Motorcycle stunt in the courtyard (ramp jump to roof)
    Possibly ebike riding / wheelies later

Vehicles:

    Mop bucket — canon stunt vehicle.
    Floor waxer — canon stunt vehicle.
    Motorcycle — canon courtyard stunt vehicle for ramp jumps, including to the roof. Placement/spawn rules TODO.
    Ebike — deferred “maybe later.” Asset Roger could find, possibly in the basement.

TODO:

    Is wall-running in scope?
    Is ledge grabbing automatic or manual?
    How physics-heavy should ragdoll stunts be?
    Are vehicles usable anywhere or limited to certain zones?
    Are stunts scored, recorded, or purely physical sandbox toys?
    Motorcycle ownership, spawn, and stunt setup rules.

Cutscenes

    Frequency: Infrequent for now.
    Skippable: Yes.
    Encounter rate: A player actively looking for trouble should hit one every few minutes.
    Triggers: TODO — likely first-time pranks, Mario escalation, Redbulls moments, BUSTED variants, zone discoveries.
    Cast: Roger, Mario, Fat Freddy, Crazy Freddy, Lunch Lady, authority roles as needed.
    Rules: Cutscenes must be skippable and should not block sandbox return for long.

Legacy v1 relationship

v1 facts:

    Redbulls Rampage v1 was a JavaScript side-scroller.
    It was never developed very far.
    Repo: https://github.com/dcaulton/redbulls-rampage.git

RBR2 canon rule v0.3:

    v1 is historical only.
    No v1 code/asset/lore review is needed.
    RBR2 is a different 3D sandbox game.
    Agents must not treat v1 as a reference unless a future decision record explicitly says so.

World principles for agents

    Canon lives in context docs, not agent improvisation.
    Do not invent new named characters, wings, authorities, or lore without a TODO/decision.
    Sandbox-first. Do not add mandatory missions unless explicitly requested.
    BUSTED is comedy. It should be fun, short, and reversible.
    Cartoon safety. Pranks, chases, and consequences are exaggerated and non-realistic.
    Props and pranks are data-driven. Reference 04_PRANKS_AND_STUNTS.md and 05_CONTENT_AND_SCHOOL_MAP.md.
    Streamable zones. World layout must respect performance budgets.
    NPC reactions matter. A prank without world response is incomplete.
    Mario is a rival, not a boss. Escalation is social/comedic via Lunch Lady.
    The Redbulls are bad on purpose. Band audio/visual flavor is noisy, scrappy, funny.
    Classroom canon: Every classroom is enterable, many have two hallway doors, all have courtyard/exterior windows.
    Authority scope: Teachers/hall monitors in hallways; VP/principal near main office; Lunch Lady near cafeteria only.
    Courtyard is the stunt space. Motorcycle-to-roof ramp, bottle rockets, trees, Redbulls stage.
    Basement is its own playground. Low-ceiling track, caged weight room, storage, janitor props.
