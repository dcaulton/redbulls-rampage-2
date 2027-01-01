# docs/

Two kinds of document live here, and the difference matters: **canon** says what the game must be and
is read-only for agents; **working documents** describe what exists and are maintained by whoever ran
the packet.

| Kind | Where | Who may change it |
| --- | --- | --- |
| Canon | `docs/context/` | The human. Agents file a change request (CCR) in a PR body instead — 08:417. |
| Working documents | `docs/*.md` (this level), `docs/ws2/` | The workstream whose packet changed the thing being described. |
| Delivery records | `docs/packets/` | Written by the packet that earned them, before its PR opens. |
| Execution state | `../PACKETS.md` | Same PR as the work it describes. |
| Code-adjacent READMEs | `../apps/**`, `../packages/**`, `../tools/**`, `../assets/`, `../test/`, `../e2e/`, `../deploy/` | The owner of that path (08:63-90). |

## The canon (`docs/context/`)

Locked for v0.1 planning. Everything in this repo cites them by file and line — `06:419` is
`06_AUDIO_AND_VISUAL_STYLE.md` line 419 — and that citation style is how claims stay checkable.

| File | Governs | Decision log |
| --- | --- | --- |
| `00_PROJECT_BRIEF.md` | What the game is, tone, the IP constraint on the codename | — |
| `01_CANON_WORLD.md` | The world, the school, the day | `D-1xx` |
| `02_CHARACTERS.md` | The cast, rosters, model stages | `D-2xx` |
| `03_CORE_LOOP.md` | Heat, authorities, save, the moment-to-moment loop | `D-3xx` |
| `04_PRANKS_AND_STUNTS.md` | Five-stage prank flow, stunts, scoring intent | `D-4xx` |
| `05_CONTENT_AND_SCHOOL_MAP.md` | Zones, the school map, content record shapes | `D-5xx` |
| `06_AUDIO_AND_VISUAL_STYLE.md` | Art direction, silhouettes, perf budget tables, asset naming | `D-6xx` |
| `07_TECH_ARCHITECTURE.md` | Packages, interfaces, boot sequence, bundling, error handling | `D-7xx` |
| `08_AGENT_WORKFLOW.md` | Packets, workstreams and path ownership, branching, PR rules | `D-8xx` |
| `09_ACCEPTANCE_AND_RISKS.md` | **The v0.1 definition (16 rows)**, shipped means deployed, risks | `D-9xx` |

Start at `00_PROJECT_BRIEF.md`; start *working* at `08` (how work moves) and `09` (what "done" means).

**Never edit `docs/context/**`.** If canon and reality disagree, write the contradiction down — in the
packet's Findings, in `STATE_OF_THE_GAME.md`, or as a CCR — and let a human apply it.

## Working documents

| File | What it answers |
| --- | --- |
| [ARCHITECTURE.md](ARCHITECTURE.md) | How the code is arranged, what `boot()` actually does, what talks to what, where the seams are. As built, not as intended. |
| [STATE_OF_THE_GAME.md](STATE_OF_THE_GAME.md) | What `pnpm dev` really shows, scored against all 16 v0.1 features, with file:line evidence for every verdict. |
| [RUNNING.md](RUNNING.md) | Every command, port, URL flag and env var, plus what each one builds and how long it takes. |
| [packets/](packets/README.md) | One file per packet: objective, owned paths, deviations, findings, verification. Plus [LOG.md](packets/LOG.md), the delivery log. |
| [ws2/](ws2/README.md) | The Wave 2 plan: decisions, sequence, specs, the parameter schema, the designer and converter contracts, the mobile deck. |
| [ws6/](ws6/README.md) | The Wave 6 plan: the school tells the truth. |
| [ws7/](ws7/README.md) | The Wave 7 plan: make the foundation observable and exercisable. |
| [ws8/](ws8/README.md) | The Wave 8 plan: make the vertical slice feel like a game. |
| [ws8-amend/](ws8-amend/README.md) | WS8 amendment: visible school (hallway, courtyard, character colour, ambient, cutscene trigger). |

## Directory guides

The tables above describe the game; these describe folders, and they are the ones to edit when a folder's
shape changes. Each states what it owns, how to run it, and what is deliberately absent.

| Guide | Covers |
| --- | --- |
| [../apps/README.md](../apps/README.md) | The two browser apps, and which one ships |
| [../apps/web/README.md](../apps/web/README.md) | The game shell: `boot()`, URL flags, Vite quirks |
| [../apps/character-designer/README.md](../apps/character-designer/README.md) | The dev-only designer, and why it is not in the game |
| [../packages/README.md](../packages/README.md) | The nine packages, the import rule, test conventions |
| [../tools/README.md](../tools/README.md) | The offline CLIs and how to invoke the converter |
| [../assets/README.md](../assets/README.md) | Generated art: how to rebuild it, what is in it |
| [../test/README.md](../test/README.md) | The integration project and its seams |
| [../e2e/README.md](../e2e/README.md) | The Playwright gate, its seven assertions, its fragilities |
| [../tools/ci/README.md](../tools/ci/README.md) | Gate inventory, skip policy, container gate |
| [../deploy/README.md](../deploy/README.md) | Image, manifests, what an operator must still supply |
| [../PACKETS.md](../PACKETS.md) | Execution state: what has run, what is next, debt carried forward |

## Conventions

- **Cite, don't paraphrase.** "07:190" beats "the architecture doc says". A line cite is checkable; a
  summary is not.
- **Provenance words are load-bearing.** *canon* = a context doc says it. *proposal* = a plan doc
  suggests it and nobody ratified it. *measured* = an agent ran the command. *asserted* = someone
  believed it without running anything — the word this repo exists to catch.
- **Change requests carry names.** `CCR-n` (canon change) and `XWR-n` (cross-workstream) are per-wave,
  so always cite one with its wave or packet: `XWR-1` is "`visualState`" in Wave 2 and "no score
  system" in PRNK-001's notes.
- **Numbers must be current or dated.** A baseline that stops being true gets a date and a superseded
  line rather than a quiet edit.
