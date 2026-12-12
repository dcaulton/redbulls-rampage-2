File: 06_AUDIO_AND_VISUAL_STYLE.md
Status: Draft v0.3 — canon locked for v0.1 planning
Purpose: Canonical visual direction, camera behavior, UI/HUD style, character/environment presentation, audio direction, Redbulls audio separation, voice/bark plan, cutscene style, performance budgets, asset conventions, and agent handoff for Redbulls Rampage 2.

Decision log — audio and visual canon
ID 	Decision 	Source
D-601 	Art style direction is TBD; three style directions are proposed below. Recommendation: Chunky Low-Poly Cartoon with limited graffiti/comic accents. 	User answer
D-602 	Camera is hybrid: third-person follow with player orbit/control assist. 	User answer
D-603 	UI/HUD style is school notebook / graffiti. 	User answer
D-604 	Soundtrack direction is game-brass hybrid with funny cartoon/sitcom-style sound effects. 	User answer
D-605 	The Redbulls’ bad punk-noise sound is a separate audio layer from the main soundtrack. 	User answer
D-606 	Voice scope starts with short grunts and lines. The user will generate 5–10 voice clips for most characters. 	User answer
D-607 	Performance budgets: defaults are proposed below. 	User answer
D-608 	Hinsdale South High School visual identity is stylized, using Hornet/black-and-yellow motifs, not a strict architectural replica. 	User answer
D-609 	Accessibility is not launch-critical for v0.1. Do not block first playable on accessibility work. Keep cheap stubs where free. 	User answer
D-610 	Cutscene style is hybrid: in-engine staging plus comic-panel/still overlays where useful. Cutscenes pause and skip immediately. 	User answer
D-611 	Asset pipeline has no hard preference. Recommended v0.1 defaults: GLB/glTF models, OGG audio, PNG/WebP textures, JSON content data. 	User answer

Visual style directions

Three proposed directions. Pick one, or approve the recommended hybrid.

Direction A — Chunky Low-Poly Cartoon（Recommended）

Pitch: A bright, readable, performance-friendly cartoon school with chunky silhouettes, bold color blocking, exaggerated props, and clean cartoon VFX.

Reference energy: modern low-poly school games, Hanna-Barbera-style squash/stretch, early-2000s school-comedy games, cartoon punk zine accents for the Redbulls.

Look:

    Low-poly geometry with strong silhouette shapes.
    Baked or simple lighting; limited real-time shadows.
    Characters defined by 3–5 bold color regions and simple facial features.
    Props slightly oversized and comedic.
    School identity: black/yellow Hornet accents, stylized signage, bold hallway color coding.
    VFX: flat smoke puffs, stars, dust clouds, rocket trails, cartoon splashes.
    UI: school notebook/graffiti texture layered on top.

Pros: Excellent WebGL2 fallback viability, readable at speed, easy for agents to generate and iterate, strong slapstick readability.
Cons: Less “premium” first impression unless lighting/UI are polished.

Recommendation: Use Direction A as the base, with limited Direction B accents for Redbulls/zine/cutscene panels.

Direction B — Cel-Shaded Graffiti Comic

Pitch: Ink-outlined, high-contrast cartoon with zine/graffiti textures, punk poster energy, and comic-panel cutscenes.

Look:

    Toon/cel shading with ink outlines.
    Heavy school-notebook scribbles, stickers, graffiti tags, high-contrast UI.
    Redbulls visuals lean into punk zine, photocopied flyers, messy band posters.
    Cutscenes heavily use comic panels/stills.

Pros: Strong identity, fits Redbulls and prankster tone, memorable.
Cons: Outline/shader tuning can be fussy; more visual noise; readability at speed and WebGL2 parity need testing.

Direction C — Stylized Retro 3D Sitcom

Pitch: Slightly naive PS2-era 3D with warm sitcom lighting, chunky props, and lived-in school clutter.

Look:

    Retro polygon count and simple textures.
    Warm cafeteria/office lighting, cool hallway lighting, bright courtyard.
    Sitcom-style framing and cutscene staging.

Pros: Nostalgic school-comedy feel; fits funny soundtrack/SFX.
Cons: Texture workload; risks looking unintentionally cheap; less instantly readable than A.

Recommended art direction decision

Use Direction A as the v0.1 production target.
Borrow from Direction B for:

    School-notebook/graffiti UI.
    Redbulls zine/punk poster accents.
    Comic-panel/still cutscene inserts.

This gives readable 3D gameplay plus punk-comedy personality without making the whole game visually noisy.

Visual style pillars

    Readable at speed. Characters, props, authorities, and stunt routes must read instantly during chases.
    Cartoon slapstick. Exaggerated animation and VFX; no realistic harm.
    Lived-in school energy. Hallways are cluttered, cafeteria is loud, courtyard is open, basement is weird and low-ceiling.
    Black/yellow Hornet identity, stylized. Hinsdale South motifs appear in signage, colors, mascot graphics, and school props — not a 1:1 replica.
    Performance-friendly stylization. Baked lighting, simple materials, pooled VFX, limited dynamic lights.
    Clear interactable language. Prankable props get subtle highlight/prompt cues without breaking the cartoon look.
    Notebook/graffiti UI contrast. The HUD feels like a scribbled school notebook, but gameplay-critical info must remain readable.

Camera behavior — hybrid

Canon

    Hybrid third-person camera: follow by default, with player orbit/control assist.
    Desktop input: mouse look/orbit; keyboard movement. Gamepad optional later.
    During chases, camera should widen and lower slightly for readability.
    During vehicle/stunt segments, camera should stabilize and avoid clipping.
    Auto-recenter is gentle when moving; orbit control remains available.

Proposed defaults
Setting 	Default
Default distance 	~4–5 m behind Roger
Height 	~1.2–1.8 m above Roger baseline
FOV exploration 	~65°
FOV chase 	~72–76°
Orbit speed 	Medium; invert-Y toggle later
Recenter delay 	~1.5s after manual orbit
Collision 	Camera pulls in on obstruction
Stunt/vehicle 	Wider camera, slower recenter, no violent snap

TODO: Exact tuning after movement controller feel is proven.

UI / HUD — school notebook / graffiti

Style

    Lined paper, grid paper, sticky notes, marker scribbles, doodles, graffiti tags.
    Black/yellow Hornet accents.
    Handwritten-style labels and score popups.
    Cartoon icons for heat, score, interactions, and prank/stunt notifications.
    Keep critical info high-contrast and readable; texture is flavor, not clutter.

Core HUD components
Component 	Purpose 	v0.1 priority
Heat indicator 	0–3 heat state; simple flame/scribble meter 	Must
Score display 	Current sandbox score 	Must
Interaction prompt 	“Pull,” “Open,” “Ride,” etc. 	Must
Score popup 	Pranks/stunts award points 	Must
Prank/stunt notification 	Small callout, e.g. “CROP DUSTED +50” 	Must
Subtitle stub 	For barks/cutscene lines 	Recommended stub
Pause/menu stub 	Basic escape/pause 	Must
Cutscene skip prompt 	Immediate skip control 	Must
Challenge UI stub 	Sloppy Joe serving score/time 	Later stub
Fart meter 	Visual meter with silly icon 	P1
Inventory/locker stash UI 	Basic item list 	P1
PA/quest hint UI 	Later, hook-ready only 	Deferred

Rule: Do not let the notebook/graffiti skin reduce contrast for heat, score, or interaction prompts.

Character visual specs

Roger Clapsaddle

    Orangutan teen, grade 10, age 14.
    Orange Bears jersey, black sideways baseball cap, orange Bears jumpsuit underneath.
    Apron only in the kitchen.
    Backpack carried; can be stored in locker.
    Silhouette priorities: orangutan arms, sideways cap, orange jersey block, loose limbs.
    Animation: squash/stretch, parkour poses, ragdoll, vehicle awkwardness.

Mario Ricotta

    Chimp, Italian transfer student, full cafeteria chef.
    Proud, fussy, bossy. Heavy Italian accent, food metaphors.
    Chef uniform more official than Roger’s sous-chef look. White/red/black palette distinct from Roger.
    Silhouette priorities: toque/head covering, chef coat, stocky chimp frame, ladle/wooden spoon.
    Animation: cooking, angry gesture, complaint-storming, disgusted recoil.

Beulah Lancaster

    Big, fat white woman in her 60s.
    Apron and serving clothes.
    One-note cafeteria authority; shouts “ROGER!” first, then charges.
    Silhouette: big, unmistakable serving-line shape and apron.
    Animation: charging run, pointing, scolding, mopping fury.

Fat Freddy

    Very overweight 14-year-old orangutan.
    Rock-band T-shirts, flashy pants, flashy hats.
    Deep voice, food-focused, interactable stash NPC.
    Silhouette: round, colorful, hat/pants flash.

Crazy Freddy

    Tall, skinny 14-year-old orangutan.
    Punk hair, leather jacket, outlandish T-shirts.
    High-pitched weird accent, parkour/stunt maniac.
    Silhouette: lanky, spiky hair, jacket.

Mrs. Fortuna

    Short Italian lady, head hall monitor, knows Roger.
    Sharp, knowing authority look. Generic hall monitors around her.
    Silhouette: small but commanding; clipboard/vest/proctor accessories TODO.

Generic authorities/students

    Generic teachers, hall monitors, VP/principal, students.
    Must be visually distinguishable by role at a glance.
    Student crowd can be simple, shared skeletons, low-cost reactions.

Rule: Every named character must pass a black-silhouette readability test.

Environment visual specs

Hinsdale South identity

    Stylized Hornet mascot and black/yellow school branding.
    Signage, banners, trophy case, bulletin boards, gym-ish accents everywhere appropriate.
    Do not attempt photorealistic replica. Stylized school-comedy energy wins.

Zone palettes
Zone 	Palette / mood
North entrance / bus loop 	Morning yellow-blue, black/yellow school banners
Hallways 	Cool neutrals, black/yellow lockers/signage, graffiti/notebook accents
Cafeteria / kitchen 	Warm serving-line colors, stainless kitchen accents, food clutter
Classrooms 	Chalkboard green, paper whites, courtyard/exterior window light
Administration 	Formal wood/red/black, Hornet signage, imposing office props
Courtyard 	Bright daylight, open sky, trees, stage, ramp, bottles/rocket sightlines
Basement 	Low ceiling, maintenance lights, concrete, track lines, caged weight room
Roof 	Sky, HVAC, rooftop edges, city/outside backdrop placeholder
Outside world 	Parking lot, road, sidewalk, grass, trees, sky/clouds — render later

Lighting rules

    Prefer baked/static lighting for school zones.
    Small dynamic light budget for VFX and important spots.
    Courtyard/daylight is bright and readable.
    Basement is moodier but playable; low ceiling must be obvious.
    Roof/outside use placeholder skybox for v0.1.

VFX rules

    Pool all frequently used VFX.
    Cartoon-first effects:
        Fart clouds: green/yellow puffs.
        Smoke/stink waves.
        Bottle rocket fuse spark, launch trail, bang pop, smoke.
        Splashes/mop water.
        Wax trails.
        Impact stars/boings.
        Ragdoll dust puffs.
        Score popups/notebook scribbles.
    Avoid realistic gore or harm.
    Keep VFX readable and short-lived.

Audio direction

Soundtrack — game-brass hybrid

Canon: Game-brass hybrid with funny cartoon/sitcom-style sound effects.

Proposed palette:

    Pep-band brass stabs and riffs.
    Funk bass.
    School-band percussion.
    Light chiptune/synth accents.
    Sitcom transition stings.
    Cartoon chase cues.
    Short loop-friendly exploration beds.
    Big celebratory brass for stunts/endgame.

Mood: Upbeat, mischievous, energetic, school-comedy chaos.

Cartoon/sitcom SFX

Use liberally:

    Boings, honks, slide whistles, record scratch, cymbal tings, xylophone runs.
    Crowd “ooh” / “aww” / laugh stabs.
    Cartoon footsteps, slide-whistle falls, bonks.
    Sitcom drumsting for punchlines.
    Alarm bells, rocket zips, pops, smoke hiss.
    Ragdoll flops and springy recoveries.

Rule: SFX should be funny and readable, but gameplay-critical cues — alarm, authority alert, heat, score — must cut through the mix.

Audio buses and Redbulls separation

Required buses
Bus 	Purpose
master 	Final output
music.soundtrack 	Main game soundtrack
music.redbulls 	The Redbulls’ bad punk-noise and performances; separate from soundtrack
sfx.world 	World SFX, props, vehicles, pranks
sfx.ui 	UI, score popups, prompts
amb 	Ambience
voice 	Barks, grunts, generated clips
cutscene 	Cutscene mix; ducks world buses

Redbulls audio canon

    The Redbulls have their own audio bus and source category.
    Their music/noise is intentionally bad: banging on stuff, noise, shouted singing.
    Their sound is separate from the main soundtrack bus.
    When the band performs or practices:
        Use positional/world audio from their stage/room.
        Duck soundtrack modestly, not to zero.
        Keep their noise readable but not deafening.
    In cutscenes, Redbulls audio may be featured but still routed as its own source.

Rule: Do not treat The Redbulls as part of the soundtrack. They are a world sound event.

Voice and bark plan v0.3

Canon

    Start with short grunts and lines.
    The user will generate 5–10 voice clips for most characters.
    Generated voice comes later for deeper dialogue.
    Barks must have subtitle stubs.

Clip quotas per character
Character 	Clips target 	Suggested categories
Roger 	5–10 	Prank laugh, effort grunt, caught yelp, frustration, stunt success, “Aw man,” “Busted,” taunt
Mario 	5–10 	Outraged shout, bossy order, food metaphor, disgust, “Roger!”, complaint, angry grunt
Beulah 	5–10 	“ROGER!”, chase shout, scolding, “I just mopped that!”, out-of-breath threat
Fat Freddy 	5–8 	Food question, deep laugh, “I didn’t see anything,” stash line, eating grunt
Crazy Freddy 	5–10 	High weird-accent hype, parkour callout, band shout, laugh, “Almost!”
Mrs. Fortuna 	5–8 	Knowing scold, hall-pass question, “Back to class,” sigh
Generic teachers/monitors 	5 shared 	Scold, report, alarm reaction, surprise
Generic students 	5 shared 	Gasp, laugh, “Whoa,” panic

Bark implementation rules

    Every bark is an event with an ID.
    Every event has a subtitle stub placeholder.
    Reusable bark groups should share IDs by character category.
    Do not hardcode clips into prank logic; pranks emit bark event IDs.
    Keep voice volume balanced against brass-heavy soundtrack and SFX.
    The user-generated clips should be easy to swap per character via manifest.

Suggested manifest shape
json

{
  "characterId": "char.roger",
  "clips": [
    {
      "id": "voice.roger.prank_laugh",
      "file": "audio/voice/roger/roger_prank_laugh_01.ogg",
      "subtitle": "[laughs]",
      "durationMs": 900,
      "tags": ["prank", "laugh"]
    },
    {
      "id": "voice.roger.caught_yelp",
      "file": "audio/voice/roger/roger_caught_yelp_01.ogg",
      "subtitle": "Aw, man!",
      "durationMs": 800,
      "tags": ["busted", "caught"]
    }
  ]
}

Cutscene style — hybrid

Canon

    Cutscenes pause the game.
    They can be skipped immediately.
    Style is hybrid: in-engine staging plus comic-panel/still overlays where useful.

Proposed visual language

    Start and end in-engine.
    Use comic-panel/still inserts for beats, jokes, flashes, and exposition.
    Panels use notebook/graffiti/zine textures for Redbulls and prank beats.
    Keep scenes short; skip from frame one.
    No cutscene should block sandbox return.

Cutscene UI

    Skip prompt visible immediately.
    Subtitle stub for voice lines.
    Optional pause menu access.
    Auto-resume after last frame or skip.

TODO: Cutscene trigger table and exact first-four cutscene storyboards live in 02_CHARACTERS.md / content data.

Performance budgets — proposed defaults

These are tunable starting points, not hard locks. Profile on target hardware.
Budget 	WebGPU target 	WebGL2 fallback
Frame rate target 	60 fps 	60 fps desired; 30 fps acceptable floor
Frame budget 	~16.6 ms 	~16.6 ms; watch CPU
Draw calls per active zone 	≤ 700 	≤ 450
Visible triangles per frame 	≤ 1.5M 	≤ 900k
Dynamic shadow-casting lights 	≤ 2 	≤ 1
Other dynamic lights 	≤ 8 	≤ 4
Active VFX particles 	≤ 1,500 	≤ 800
Animated skinned NPCs per zone 	≤ 24 	≤ 16
Active ragdoll NPCs 	≤ 6 	≤ 3
Active Rapier rigid bodies per zone 	≤ 300 	≤ 200
Active colliders per zone 	≤ 800 	≤ 500
Simultaneous audio voices 	≤ 24 	≤ 16
Streamed texture memory per active zone 	≤ 128 MB compressed 	≤ 96 MB compressed
Total resident memory target 	< 512 MB 	< 384 MB
Zone load target 	< 2 s 	< 3 s
Physics update 	60 Hz fixed 	60 Hz fixed or 30 Hz fallback

Rules:

    Budgets are per active streaming zone, not whole campus.
    Pool VFX, audio, NPC reaction states, physics props.
    Baked/static lighting default; dynamic lights are exceptions.
    Do not let the WebGL2 fallback path degrade below playable.
    Profile the mop bucket ride, motorcycle ramp, and authority chase scenes first.

Accessibility v0.1

Canon: No launch concerns per user. Do not block first playable on accessibility work.

Keep cheap stubs where free:

    Skip-cutscene prompt.
    Master volume.
    Subtitle placeholders for barks/cutscene lines.
    Basic pause/menu.
    Optional reduce-screen-shake toggle later.
    Colorblind-safe heat/score icon-support later.

Rule: These are recommended, not v0.1 acceptance blockers unless requested.

Asset pipeline and naming conventions

Recommended defaults

    Models: glTF/GLB.
    Textures: PNG/WebP.
    Audio: OGG Vorbis for music/SFX; WAV acceptable for short generated barks if needed, but prefer OGG for shipping.
    Content data: JSON.
    Source tools: no preference.

Naming conventions
text

art/characters/roger/roger_body_base.glb
art/characters/mario/mario_chef_base.glb
art/characters/beulah/beulah_apron_base.glb
art/characters/freddy_fat/freddy_fat_base.glb
art/characters/freddy_crazy/freddy_crazy_base.glb
art/characters/fortuna/fortuna_hall_monitor_base.glb

art/props/locker/locker_variant_a.glb
art/props/fire_alarm/fire_alarm.glb
art/props/vehicle/mop_bucket/mop_bucket.glb
art/props/vehicle/floor_waxer/floor_waxer.glb
art/props/vehicle/motorcycle/motorcycle.glb
art/props/courtyard_ramp/courtyard_ramp.glb

art/vfx/fart_cloud/fart_cloud_material.json
art/vfx/rocket_pop/rocket_pop_particles.json
art/vfx/mop_splash/mop_splash_particles.json

audio/music/soundtrack/menu_theme.ogg
audio/music/soundtrack/hallway_loop.ogg
audio/music/soundtrack/chase_brass_loop.ogg
audio/music/redbulls/redbulls_practice_noise_loop.ogg
audio/music/redbulls/redbulls_stage_chaos_loop.ogg

audio/sfx/prank_fire_alarm_pull.ogg
audio/sfx/prank_bottle_rocket_pop.ogg
audio/sfx/vehicle_mop_bucket_wheel.ogg
audio/sfx/vehicle_floor_waxer_rev.ogg
audio/sfx/ui_score_pop.ogg

audio/voice/roger/roger_prank_laugh_01.ogg
audio/voice/mario/mario_outraged_01.ogg
audio/voice/beulah/beulah_roger_shout_01.ogg

ui/notebook/heat_meter_texture.png
ui/notebook/score_paper_background.png

Rule: All content IDs must match naming conventions and be referenced from data, not scattered strings.

First vertical slice visual/audio acceptance criteria

    Roger reads clearly in third person and during one basic stunt.
    One hallway blockout has consistent lighting and no unlit visual holes.
    Locker, fire alarm, bottle rocket cache, mop bucket, floor waxer, and motorcycle are visually identifiable.
    Fire alarm has distinct pull SFX, alarm loop, and authority-alert cue.
    Mop bucket has distinct movement/splash SFX; floor waxer has distinct motor/wax SFX.
    Bottle rocket has fuse spark, launch trail, bang, smoke, and score cue.
    Redbulls audio routes through music.redbulls, separate from music.soundtrack.
    Main soundtrack is brass/game hybrid with sitcom/cartoon stingers.
    Barks have subtitle stubs and manifest entries.
    Camera behaves in chase and vehicle/stunt stubs.
    UI uses notebook/graffiti styling while keeping heat, score, and interaction prompts readable.
    Cutscenes pause and can be skipped immediately.
    WebGL2 fallback remains playable per budget table or has documented degradations.
    Outside world is placeholder-only; roof/endgame backdrop exists.

Agent handoff notes

    Audio/visual style agent owns: style guide enforcement, asset naming manifest, VFX/SFX hook IDs, UI art stubs, audio bus definitions, performance budget checks, cutscene style stubs.
    Must coordinate with: map/content agent for prop IDs and zone palettes; character agent for model/bark manifests; prank agent for VFX/SFX cue IDs; core-loop agent for chase camera and heat/score UI; rendering agent for material/VFX budgets.
    Must not touch: movement controller internals, authority AI internals, prank execution internals, map layout, or core game state unless assigned.
    First style task acceptance: produce a one-page visual target using Direction A + notebook UI accents, a one-page audio direction with the separate Redbulls bus, a bark manifest for the P0 cast, and an asset manifest mapping every P0 prop/prank to art and audio IDs.

Remaining style TODOs — non-blocking

    Final approval of art direction after sample board.
    Final camera tuning after movement controller.
    Final HUD layout and readability pass.
    Final soundtrack track list and loop lengths.
    Final Redbulls practice/stage noise assets.
    User-generated voice clip delivery and manifest mapping.
    Cutscene storyboard style samples.
    WebGL2 visual degradation list.
    Accessibility stubs, later.
    Outside world visual render plan.

