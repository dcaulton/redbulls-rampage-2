<!--
One PR per packet (08:415). Title format: `<PACKET-ID>: <short title>`
(08:202). Delete this comment block; keep every heading.
-->

## Packet ID

`<PACKET-ID>` — packet file: `docs/packets/<PACKET-ID>.md`

## Objective

<1–3 sentences, copied from the packet.>

## Owned paths

- <paths from the packet's "Owned files / paths">

## No-touch confirmation

- [ ] No file outside the packet's owned paths was modified (`git diff --name-only main...HEAD` reviewed).
- [ ] `docs/context/**` untouched — context changes go through the section below.
- Cross-workstream edits (must be empty unless human pre-approved): <none | list>

## Context change requests

> Agents do not edit `docs/context/*` (08:417). Describe the doc change you need.

- <none | doc + section + requested change + why>

## Cross-workstream / shared-interface requests

> `packages/shared/**` is Architecture-owned (08:84). Request, don't edit.

- <none | request + owning workstream>

## Acceptance tests run

| Gate | Command | Result |
| --- | --- | --- |
| Lint | `pnpm lint` | pass / fail / skipped-why |
| Typecheck | `pnpm typecheck` | |
| Unit | `pnpm test` | |
| Integration | `pnpm test:integration` | |
| Content validation | `pnpm content:validate` | |
| Asset manifest | `pnpm assets:validate` | |
| Build | `pnpm build` | |
| Container | `pnpm docker:build` | |
| Browser smoke | `pnpm test:e2e` | |

## Smoke evidence

<Screenshot or short video for any visible change (08:178). Attach, don't describe.>

## Definition of done (all fourteen — 08:166-183)

- [ ] Lint passes
- [ ] Typecheck passes in strict mode
- [ ] Unit tests are added and passing for new logic
- [ ] Integration tests are added and passing where the packet touches cross-system behavior
- [ ] Content validation passes if JSON content, schemas, or content IDs changed
- [ ] Build (`pnpm build`) passes
- [ ] Container build passes if `deploy/**` or build config changed
- [ ] Playwright smoke passes if the packet affects boot, renderer selection, game loop, or gameplay
- [ ] Debug labels exist for any new interactable, entity, zone hook, or content record
- [ ] Docs: needed context-doc changes noted here; no `docs/context/*` edits
- [ ] Smoke evidence attached for any visible change
- [ ] No-touch compliance
- [ ] No invented canon
- [ ] Commit and PR hygiene: conventional commits, this template filled, packet ID linked

## Notes / open questions

<Flag rather than decide. Report incomplete packet sections instead of guessing (08:388).>
