File: 05_CONTENT_AND_SCHOOL_MAP.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical school map, campus layout, interactable density, prop taxonomy, prank/vehicle placements, food sources, PA/stage/safe-zone content, authoring rules, and agent handoff for Redbulls Rampage 2.

Decision log — content and map canon
ID 	Decision 	Source
D-501 	Map dimensions and default blockout metrics are chosen by the map agent unless a later decision record overrides them. 	User answer
D-502 	Interactable placement target: roughly one meaningful interactable every 15 seconds at normal walking speed along primary traversal routes. 	User answer
D-503 	Fart-boost food sources: sometimes stashed in lockers; teacher’s lounge refrigerator; cafeteria kitchen walk-in cooler; cafeteria serving trays during lunch serving hours. Eating an entire tray grants a mega fart boost that propels Roger down the hallway like a jet engine. 	User answer
D-504 	Bottle rockets are always available at a couple of specific lockers; sometimes a generic NPC may have one in their backpack, and Roger can steal or trade for it. 	User answer
D-505 	Basement is accessible from the northeast corner stairwell. Courtyard doors are in the middle of each wall facing the courtyard. 	User answer
D-506 	Roof access: windows and parkour can reach the roof, and the courtyard motorcycle ramp stunt can land on the roof. But only the motorcycle can take Roger off the roof to the end-game state. Roger can throw things and shoot bottle rockets from the roof. 	User answer
D-507 	Courtyard stage exists only in the afternoon. Talent Show signs get posted in hallways when the stage is active. 	User answer
D-508 	The outside world beyond the fence is planned as parking lot, road, sidewalk, grassy area, trees, sky, and clouds. It will be rendered later; not required for v0.1. 	User answer
D-509 	Buses stop at the north and east entrances. The west entrance has a U-shaped driveway near the main office. 	User answer
D-510 	PA speakers are in hallways. PA audio will later indicate quests and collectibles. 	User answer
D-511 	School map is Hinsdale South High School: 3 floors + basement, rectangular footprint, central courtyard, Hornet mascot, black/yellow colors. 	01_CANON_WORLD.md

Content design principles

    Pranks and props are data, not hardcoded scenes. Every prankable prop, food source, locker, vehicle, and zone hook is content-definable.
    Props are reusable. A locker, fire alarm, bottle rocket cache, mop bucket, floor waxer, food source, PA speaker, stage sign, or safe zone should be a generic interactable with configurable behavior.
    Zones are logical first, geometrically final later. Start with functional zones and blockout metrics; polish layout after movement/stunt feel is proven.
    Interactable density is a route rule. Aim for about one meaningful interactable opportunity every 15 seconds of normal walking along primary traversal routes. Side rooms and optional loops may cluster content.
    Only selected lockers are interactable. All locker banks exist visually, but interactable lockers must be explicitly tagged.
    Every prank needs a world reaction. NPCs, authorities, audio, UI/heat, and environment respond.
    Keep scope bounded. One connected campus with streamable zones; no full open-world render for v0.1.
    Cartoon slapstick only. No realistic harm; consequences are comedic and reversible.
    Debug labels are mandatory. QA and agents must be able to identify what is interactable and why.

School map layout v0.3

Global layout canon

    School: Hinsdale South High School.
    Footprint: Rectangular building complex.
    Floors: 3 floors plus a basement.
    Courtyard: Large open central courtyard.
    Courtyard doors: Middle of each wall facing the courtyard.
    Basement access: Northeast corner stairwell.
    Roof: Reachable by windows/parkour and by the courtyard motorcycle ramp stunt; only motorcycle can leave the roof toward the end-game state.
    Outside world: Parking lot, road, sidewalk, grassy area, trees, sky, clouds — planned, rendered later, not v0.1.
    Streaming: Zones must be streamable for WebGPU/WebGL2 performance. Do not load the full campus at once.

ASSUMPTION: For blockout purposes, the map agent may organize the rectangular building into compass-based wings around the courtyard (north/east/south/west). Final wing naming and exact floor distribution are TODO.

Entrance canon
Entrance 	Location 	Canon content
North entrance 	North side 	Roger’s fresh-session spawn; buses stop here; students stream in before school.
East entrance 	East side 	Buses stop here.
West entrance 	West side near main office 	U-shaped driveway; office-adjacent arrival/drop-off.
Courtyard doors 	Middle of each courtyard-facing wall 	Ground-floor access to courtyard from surrounding wings.

Campus zones v0.3

    North Entrance and Bus Loop
    Purpose: Fresh-session spawn, morning arrival context, ambient students, PA setup.
    Key content: North entrance doors, bus stop, students streaming in, morning PA speakers, notice boards.
    Interactions: Ambient crowd, optional morning PA, entry to main halls.

    Hallways and Locker Banks
    Purpose: Primary prank/traversal space, locker interactions, fire alarms, authority patrols.
    Key content: Locker banks, select interactable lockers, fire alarms, water fountains, bulletin boards, trophy cases, classroom doors, stairwells, janitor closets.
    Interactions: Locker pranks, bottle rocket caches, fire alarm, hallway stunts, PA announcements.

    Cafeteria and Kitchen
    Purpose: Roger’s workplace, Mario’s domain, Lunch Lady authority, food/fart sources, challenge content.
    Key content: Serving line, kitchen prep, walk-in cooler safe zone, serving trays, refrigerators, pantry shelves, dish station, carts, mop buckets, floor waxers.
    Interactions: Mess with Mario, food eating/fart meter, Sloppy Joe serving challenge stub, Lunch Lady chase.

    Teacher’s Lounge / Support Room
    Purpose: Fart-boost food source and staff-area content.
    Key content: Refrigerator, staff tables, coffee area, notices.
    Interactions: Fart-boost food pickup.
    TODO: Exact location relative to cafeteria/admin. ASSUMPTION: near cafeteria/admin support corridor.

    Classrooms and Music Room
    Purpose: Enterable classrooms, hide/evasion spaces, band context, disruption opportunities.
    Key content: All classrooms enterable; many have two doors to the same hallway; all have courtyard/exterior windows. Music room, instruments, practice space.
    Interactions: Hide from chase, classroom pranks, window/parkour roof routes, Redbulls practice cutscene trigger.

    Administration / Main Office
    Purpose: High-risk authority zone; VP/principal only operate near here.
    Key content: Principal’s office, front office, detention room, security desk, filing cabinets, PA/intercom base maybe TODO.
    Interactions: High-heat risk, detention/call-to-mom BUSTED stubs later, office escape routes.

    Courtyard, Outdoor Yard, Parking and Loading Area
    Purpose: Supreme stunt space; motorcycle ramp to roof; bottle rockets; trees; Redbulls stage.
    Key content: Central courtyard, courtyard doors, motorcycle ramp, trees, stage, outdoor yard, parking/loading area, fences.
    Interactions: Stunts, bottle rockets, Redbulls stage performance (afternoon), motorcycle roof jump, roof throwing/shooting.

    Basement
    Purpose: Low-ceiling underground playground; janitor/storage; track; caged weight room; motorcycle closet.
    Access: Northeast corner stairwell.
    Key content: Janitor stuff, book/desk storage rooms, underground track with low ceiling, caged weight room in the center of the track, basement storage closet with motorcycle, possible ebike later.
    Interactions: Vehicle theft, basement stunts, storage-prop pranks, parkour routes.

    Roof
    Purpose: Stunt destination and end-game launch point.
    Access: Windows/parkour routes; courtyard motorcycle ramp stunt.
    Key content: Rooftop surfaces, HVAC props, edges, billboard/signage maybe TODO, bike/rocket throwing sightlines.
    Interactions: Throw things, shoot bottle rockets, motorcycle-only route off roof toward the outside world/end-game state.
    Boundary rule: Roof exploration must not let Roger reach the outside world by normal parkour; only the motorcycle end-game path does that.

    Connective Spaces
    Purpose: Stairs, breezeways, ramps, maintenance corridors, courtyard perimeter.
    Key content: Stairwells, ramps, maintenance halls, courtyards edge, parkour shortcuts.
    Interactions: Traversal, chases, hidden routes, shortcuts.

Floor-specific notes

    Floors 1–3 and basement exist. Exact classroom/teacher distribution is TODO.
    Courtyard-facing windows exist on classrooms and hallways where applicable.
    Courtyard doors are on ground floor at the middle of each wall facing the courtyard.
    Parkour and window routes must be authored as deliberate traversal paths; map agents should validate that they do not accidentally allow non-motorcycle roof exits to the outside world.

Interactable density and placement rules

Canon placement target

    Roughly one meaningful interactable every 15 seconds at normal walking speed along primary traversal routes.
    “Meaningful interactable” means a usable prop, prank opportunity, food source, locker, vehicle, PA speaker, stage sign, or readable world hook — not decorative clutter.
    Map agents choose blockout metrics and exact counts; calibrate after Roger’s walking speed is final.

Rules

    Primary routes should hit the 15-second interactable target.
    Side rooms, classrooms, basement, and courtyard may cluster interactables more densely or sparsely based on function.
    Only select lockers are interactable. Tag them explicitly in data and debug view.
    Every interactable must have a clear prompt or visual affordance without cluttering the cartoon look.
    Do not place interactables in unreachable geometry without a debug warning.
    Interactable density must respect performance budgets; use lightweight prompts and stream zone data.

Interactable prop taxonomy v0.3

Use a shared content schema so agents don’t invent their own.

Interactable base schema
json

{
  "id": "prop.locker.interactable_a",
  "displayName": "Interactable Locker",
  "kind": "interactable",
  "zone": "hallway.main",
  "floor": 1,
  "tags": ["locker", "prankable", "stashable", "interactable"],
  "interactionPoints": ["front", "handle"],
  "requiredVerb": "interact",
  "cooldownSeconds": 0,
  "states": ["closed", "open", "jammed", "stuffed"],
  "hooks": {
    "onInteract": "prank.locker_surprise",
    "onOpen": "audio.locker_squeak"
  },
  "debugLabel": "LOCKER_INTERACTABLE_A",
  "notes": "Only tagged lockers are interactable in v0.1."
}

Canon prop categories
Category 	Example IDs 	Notes
Locker 	prop.locker.*, prop.locker.bottle_rocket_cache 	Only tagged lockers interactable. Some always contain bottle rockets.
Alarm 	prop.fire_alarm.basic 	High-tier prank; source unknown if unseen.
Vehicle 	vehicle.mop_bucket.*, vehicle.floor_waxer.*, vehicle.motorcycle.* 	Placed in world; arcade physics.
Food 	food.fart_boost.chili, food.fart_boost.cabbage, food.tray.mega_fart 	Increases fart meter; tray may grant mega fart.
Safe zone 	zone.safe.walk_in_cooler 	Requires playing it cool / Mario and Lunch Lady not mad.
PA speaker 	pa.speaker.hallway.* 	Hallway speakers; later quest/collectible announcer.
Stage sign 	sign.talent_show.afternoon 	Posted in hallways when courtyard stage is active.
Bottle rocket 	item.bottle_rocket 	Hidden in clothing/backpack/hat; lights, throws/places, 1s travel, bang/smoke.
Roof interaction 	roof.throwable.*, roof.bottle_rocket_point 	Throw things/shoot from roof.
Storage/vehicle closet 	room.basement.motorcycle_closet 	Motorcycle location in basement.

Locker schema
json

{
  "id": "prop.locker.bottle_rocket_cache_a",
  "displayName": "Bottle Rocket Locker",
  "kind": "locker",
  "zone": "hallway.main",
  "floor": 1,
  "interactable": true,
  "tags": ["locker", "bottle_rocket_cache", "stashable"],
  "contents": ["item.bottle_rocket"],
  "hooks": {
    "onInteract": "prank.locker_basic",
    "onRetrieve": "inventory.add('item.bottle_rocket')"
  },
  "debugLabel": "LOCKER_BOTTLE_ROCKET_A",
  "notes": "Bottle rockets are always available at a couple of specific lockers."
}

Bottle rocket NPC backpack schema
json

{
  "id": "npc.generic_student.backpack_bottle_rocket_a",
  "kind": "npc_inventory",
  "tags": ["bottle_rocket", "stealable", "tradeable"],
  "hooks": {
    "onSteal": "prank.steal_bottle_rocket",
    "onTrade": "interaction.trade_bottle_rocket"
  },
  "debugLabel": "NPC_BOTTLE_ROCKET_A",
  "notes": "Sometimes a generic NPC has a bottle rocket in their backpack; Roger can steal or trade for it."
}

Food source schema
json

{
  "id": "food.fart_boost.chili_locker",
  "displayName": "Stashed Chili",
  "kind": "food_source",
  "zone": "hallway.main",
  "tags": ["fart_boost", "chili", "locker_stash"],
  "effects": {
    "fartMeter": 25,
    "megaTray": false
  },
  "hooks": {
    "onConsume": "stats.fart_meter.add",
    "audio": "audio.eat_chili"
  },
  "debugLabel": "FART_FOOD_CHILI_LOCKER_A",
  "notes": "Sometimes stashed in lockers."
}

Vehicle placement schema
json

{
  "id": "vehicle.mop_bucket.hallway_01",
  "displayName": "Mop Bucket",
  "kind": "rideable_vehicle",
  "zone": "hallway.main",
  "tags": ["vehicle", "stunt", "janitor"],
  "movement": "wheeled_grindy",
  "stealable": true,
  "hooks": {
    "onMount": "stunt.mop_bucket_ride",
    "onCollision": "physics.splash"
  },
  "debugLabel": "MOP_BUCKET_HALLWAY_01"
}

Safe zone schema
json

{
  "id": "zone.safe.walk_in_cooler",
  "displayName": "Walk-In Cooler",
  "kind": "safe_zone",
  "zone": "cafeteria.kitchen",
  "condition": {
    "playItCool": true,
    "marioAngry": false,
    "lunchLadyAngry": false
  },
  "hooks": {
    "onEnterSafe": "detection.suppress_chase",
    "onFailCondition": "authority.trigger_chase"
  },
  "debugLabel": "SAFE_WALK_IN_COOLER",
  "notes": "Canon safe zone only when Roger plays it cool and does not get Mario or Lunch Lady mad."
}

PA speaker schema
json

{
  "id": "pa.speaker.hallway_north_01",
  "kind": "pa_speaker",
  "zone": "hallway.main",
  "tags": ["pa", "announcement_point"],
  "hooks": {
    "onAnnouncement": "pa.play_clip",
    "futureQuestHook": "quest.pa_hint",
    "futureCollectibleHook": "collectible.pa_hint"
  },
  "debugLabel": "PA_HALLWAY_NORTH_01",
  "notes": "PA audio in hallways; later indicates quests and collectibles."
}

Stage sign schema
json

{
  "id": "sign.talent_show.afternoon",
  "kind": "world_sign",
  "zone": "hallway.main",
  "activeDuring": ["afternoon"],
  "hooks": {
    "onActive": "ui.show_talent_show_sign",
    "onInteract": "info.talent_show"
  },
  "debugLabel": "SIGN_TALENT_SHOW_AFTERNOON",
  "notes": "Posted in hallways when the courtyard stage is up in the afternoon."
}

Canon placements table v0.3
Content 	Canon location / rule 	Implementation note
Roger fresh spawn 	North entrance, 7:50 AM, buses and students 	Morning arrival context; PA soon.
Buses 	North and east entrances 	Visible set dressing; rideability TODO.
West U-shaped driveway 	Near main office 	Office-adjacent arrival.
Interactable density 	~1 per 15s normal walk on primary routes 	Map agent tunes after movement speed.
Interactable lockers 	Select lockers only 	Tag explicitly; not every locker bank.
Bottle rocket lockers 	A couple of specific lockers 	Always available there.
NPC with bottle rocket 	Generic NPC backpack sometimes 	Roger can steal or trade.
Fire alarms 	Hallways 	High-tier prank; no source ID if unseen.
Mop buckets 	Placed in world 	Stealable; push or ride; arcade physics.
Floor waxers 	TODO: janitor/maintenance/basement placement 	Rideable; arcade physics.
Motorcycle 	Basement storage closet 	Ride upstairs; courtyard ramp; final roof jump.
Fart foods 	Lockers, teacher’s lounge fridge, walk-in cooler, serving trays during lunch 	Mega fart for entire tray.
Walk-in cooler 	Cafeteria kitchen 	Safe zone under “play it cool” conditions.
Courtyard stage 	Courtyard, afternoon only 	Talent Show signs in halls when active.
Courtyard doors 	Middle of each courtyard-facing wall 	Ground-floor access.
Basement access 	Northeast corner stairwell 	Canon route.
Roof access 	Windows/parkour; motorcycle ramp 	Motorcycle-only roof exit to endgame.
Roof interactions 	Throw things; shoot bottle rockets 	No normal outside-world exit from roof.
Outside world 	Parking lot, road, sidewalk, grass, trees, sky/clouds 	Planned render later; not v0.1.
PA speakers 	Hallways 	Later quest/collectible indication.

Prank and stunt placement matrix v0.3
Prank / Stunt 	Best Zones 	Primary Props / Sources 	Authority Risk 	Notes
Pull my finger 	Anywhere 	Roger, only non-authority NPCs 	Low 	Mario gets mad; others laugh.
Crop dusting 	Hallways, classrooms, cafeteria 	Roger, fart meter, fart foods 	Medium 	Detected as event; source unknown.
Mess with Mario 	Cafeteria / Kitchen 	Mario, food props 	Medium–High 	Mario anger → Lunch Lady complaint.
Fire alarm 	Hallway 	Fire alarm 	High 	Source unknown if unseen.
Locker interactions 	Hallway 	Select lockers 	Low–Medium 	Open/jam/stuff/surprise/graffiti.
Bottle rockets 	Hallway, courtyard, roof 	Bottle rocket lockers, NPC backpacks, Roger’s stash 	High 	1s travel; bang/smoke; aim mechanic.
Mop bucket push/ride 	Hallway, cafeteria, stairs 	Placed mop buckets 	Medium–High 	Huge mess; crash through people.
Floor waxer ride 	Hallway, maintenance, basement 	Placed floor waxers 	Medium–High 	Arcade physics; wax VFX.
Motorcycle ride 	Basement → stairs → courtyard → roof 	Motorcycle closet, courtyard ramp 	High 	Final roof/endgame route.
Mega fart propulsion 	Hallway 	Entire serving tray of fart food 	High 	Jet-engine hallway propulsion; needs 04 addendum.
Sloppy Joe serving 	Cafeteria serving line 	Serving tray, kids 	Challenge 	Speed/accuracy; slap back grabby kids.
Bottle rocket aim 	Authored challenge 	Bottle rockets, targets 	Challenge 	Aim is a real mechanic.

Lunch, afternoon, and world-state flags

These are content hooks, not necessarily fully simulated in v0.1.
Flag 	Meaning 	Canon use
world.time.morning_arrival 	7:50 AM before school; buses/students 	Fresh spawn.
world.lunch.serving_hours 	Cafeteria serving period 	Fart-food trays; Sloppy Joe challenge eligibility.
world.afternoon.stage_active 	Afternoon courtyard stage period 	Redbulls stage; Talent Show signs.
world.motorcycle.available 	Motorcycle accessible in basement closet 	Endgame route eligibility.
world.roof.accessible 	Roof reachable by window/parkour routes 	Roof stunts/throwing.
world.endgame.roof_escape 	Motorcycle roof escape available 	“School’s out for Roger!” win trigger.

TODO: Whether day/time advances automatically, is menu-selected, or is toggled by player actions. For v0.1, recommend explicit flags and a debug toggle.

Content authoring rules for agents

    Never hardcode prank logic in UI or character scripts. Add a prank.* definition and a hook ID.
    Props must be prefab/content-driven. Use parameters for zone, floor, tags, cooldowns, hooks, and NPC reaction IDs.
    Each prank definition must include: id, name, tier, flow, triggerVerb, requiredProps, setupSteps, effectSteps, heat, points, cooldownSeconds, npcReactionIds, audioCueIds, animationIds, failureModes, acceptanceNotes.
    Zones must be streamable. No whole-campus load by default; zone-based lazy loading.
    Blockout metrics first. Movement/stunt feel before final art.
    Every interactable needs a debug label and a visible prompt affordance.
    Bottle rockets must respect hiding/lighting/throw-or-place/1-second-travel rules. Data defines where caches live and how NPC backpack acquisitions work.
    Fart food sources must be data-authored with fart-meter values and mega-tray behavior.
    Select lockers only. Do not make all lockers interactable just because they exist.
    Roof rule: normal parkour and windows can get Roger onto the roof, but only the motorcycle endgame route can get him off into the outside world.
    Do not render the outside world for v0.1 unless assigned; keep placeholder skybox/backdrop.
    PA and stage signs are hooks. Do not invent quests/collectibles now; just expose announcement and sign hooks.

Streaming and performance notes

    Divide campus into zones matching the zone table plus floor slices.
    Stream visual meshes, physics colliders, NPC sets, audio emitters, and interactable metadata per zone.
    Keep high-density interaction data out of unreachable zones.
    Roof and outside world are separate streaming contexts.
    Basement track and weight room may be its own streaming slice.
    Courtyard and surrounding wings need careful occlusion because the courtyard is visible from multiple floors.

TODO: Final streaming slice list and budget numbers in 06_AUDIO_AND_VISUAL_STYLE.md.

First map/content task acceptance criteria

A map/content task is complete when:

    North entrance blockout exists with bus stop context, student stream stub, and PA speaker hook.
    At least one hallway blockout includes select interactable lockers, one fire alarm, one bottle-rocket locker, and a placed mop bucket.
    Cafeteria/kitchen blockout includes walk-in cooler safe-zone stub, serving trays/fart-food source stubs, and one mop bucket/floor waxer placement stub.
    Teacher’s lounge refrigerator exists as a fart-food source stub.
    Basement northeast stairwell exists and connects to basement; motorcycle closet and basement track/weight room stubs exist.
    Courtyard blockout has courtyard doors at middle of each wall, motorcycle ramp stub, trees, and stage stub with afternoon activation.
    Roof access stub exists via window/parkour route and motorcycle ramp landing; roof-only endgame route is separately marked.
    Interactables carry debug labels and are data-authored, not hardcoded.
    Primary routes approximate the one-interactable-per-15-seconds target, with map agent defaults.
    Outside world is placeholder-only and not reachable except via endgame stub.

Agent handoff notes

    Map/content agent owns: zone prefabs, interactable prop data, prank/stunt placement metadata, blockout scenes, content schemas, courtyard/basement/roof layouts, PA sign/stage hooks.
    Must coordinate with: prank agent for prop hooks, character agent for NPC placement, audio/visual agent for streamable assets and VFX/SFX hooks, core-loop agent for safe zones and zone transitions.
    Must not touch: movement controller internals, authority AI internals, audio mixer implementation, or prank execution internals unless assigned.
    First map task: north entrance + one hallway + cafeteria/kitchen connection + courtyard door + PA speaker + select lockers + fire alarm + bottle rocket locker + mop bucket + walk-in cooler safe zone stub.

Remaining map TODOs — non-blocking

    Exact wing count/names and floor-by-floor room distribution.
    Floor waxer placement zones.
    Motorcycle closet exact coordinates and stairs route.
    Roof-to-outside motorcycle endgame stunt layout.
    Whether buses are rideable.
    PA announcement content and whether it is a system or ambient flavor in v0.1.
    Whether lunch serving hours / afternoon stage are automatic or debug-toggled in v0.1.
    Whether the roof has collectibles/throwables authored now or later.
    Exact interior dimensions/classroom sizes; map agent defaults.
    Outside world render timeline.

