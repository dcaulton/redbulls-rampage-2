File: 00_PROJECT_BRIEF.md
Status: Draft v0.2
Purpose: Canonical one-page brief for agents working on Redbulls Rampage 2.

Identity

    Codename: Redbulls Rampage 2 / RBR2
    Sequel to: Redbulls Rampage v1 (legacy status TODO: confirm)
    Platform: Browser-first, 3D, WebGPU renderer with WebGL2 fallback
    Genre: Explorable high-school stunt and prank sim
    Player character: Roger, an orangutan high-school student
    Roles: Smart student, cafeteria sous chef, prankster, member of the three-orangutan band The Redbulls
    Primary setting: One explorable high school campus
    Tone: Cartoon slapstick, mischievous, lively, low-violence
    Core fantasy: Explore the school, pull off pranks and stunts, mess with Mario, evade authorities, and cause comedic chaos.

Canon anchors

    Roger is an orangutan.
    Roger is a smart student.
    Roger works as a sous chef in the school cafeteria.
    Roger is a prankster.
    Roger is one of three members of The Redbulls.
    Mario is an Italian transfer student chimp.
    Mario is a full chef in the cafeteria.
    School authorities patrol and react to pranks.
    Canon pranks/props include: pull my finger, crop-dusting farts, messing with Mario, fire alarms, lockers, bottle rockets, mop buckets, floor waxers.
    There is a lively soundtrack and audio clips.

Technical baseline

    Renderer: Three.js WebGPU renderer, WebGL2 fallback
    Physics: Rapier (WASM) preferred; alternatives require a decision record
    Build: Vite + TypeScript
    Language: TypeScript strict mode
    Target: Desktop browser first, 60 fps target on mid-range hardware
    Input: Keyboard/mouse first; gamepad optional later
    Platforms at launch: Browser only unless explicitly expanded
    Single-player: Yes, unless multiplayer is explicitly added
    Persistence: Local save first; cloud/leaderboards optional later

Scope boundaries v0.1

In scope by default:

    One school campus with streamable zones
    Third-person Roger controller
    Interaction/prank framework
    Authority detection and evasion
    Data-driven props and pranks
    Audio and UI shell
    Performance fallback for WebGL2

Out of scope unless explicitly approved:

    Multiplayer
    Mobile parity at launch
    Full open world
    Realistic violence
    Licensed third-party characters/assets without clearance
    Full voice acting production pipeline

Legal / IP note

“Redbulls” and “Mario” are internally useful as canon names from your description, but both are trademark-sensitive for a shipped product.

Rule for agents: Treat “Redbulls Rampage 2,” “The Redbulls,” and “Mario” as internal codenames/placeholders until a ship-name and IP decision is recorded. Do not generate store listings, marketing copy, logos, or external-facing assets using them without an explicit decision record.

Success criteria v0.1

The project is on track when:

    Roger’s movement and one stunt feel good in a hallway blockout.
    A player can trigger at least three canon pranks with visible NPC/authority reactions.
    Authorities can detect, chase, and resolve a caught/escaped state.
    The school has at least two streamable zones with zone transitions.
    The game runs on WebGPU and remains playable on WebGL2 fallback.
    Every prank and prop is data-driven, not hardcoded into unrelated systems.
    An agent can pick up a task packet and ship a small PR without needing to re-litigate canon.

Non-success / failure modes to avoid

    Scope expanding into an open-world school sim.
    Prank logic scattered across UI, character, and map scripts.
    WebGPU-only implementation that breaks the fallback path.
    Unbounded asset/VFX/physics budgets.
    Agents inventing lore, characters, or mechanics not in context docs.
    Shipping with placeholder names/assets that create legal exposure.

## Legacy note
Redbulls Rampage v1 was a Python side-scroller that was never developed far.
RBR2 is a different game. v1 code/assets/lore are out of scope and must not be
treated as canon. See D-110, D-122, D-711.
