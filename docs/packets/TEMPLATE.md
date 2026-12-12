# Task packet template — locked

Reproduced verbatim from `docs/context/08_AGENT_WORKFLOW.md:91-160` so agents
can copy it without opening a context doc. **If the two ever disagree, 08 wins**
— context docs are read-only for agents (08:417) and this file is a convenience
mirror. Fill one copy per packet into `docs/packets/<PACKET-ID>.md`.

08:93 — "Agents must not begin work on a task that isn't expressed as a packet."
08:162 — "If a packet is missing any required section, the agent stops and
reports the incomplete packet instead of filling it in."

---

```markdown
# TASK PACKET: <PACKET-ID> — <short title>

## Packet ID
<e.g., ARCH-001>

## Workstream
<one of the workstreams above>

## Objective
<1–3 sentences. What the packet achieves and why.>

## Owned files / paths
- <explicit paths the agent may write>
- <explicit paths the agent may create>

## No-touch files / paths
- <paths the agent must not write, even to "fix" something>
- <other workstream directories under active ownership>

## Context docs to read
- Required: <list of docs from 00–09>
- Also always for lead/architecture packets: 07_TECH_ARCHITECTURE.md, 08_AGENT_WORKFLOW.md

## Canon references
- <decision IDs, e.g., D-302, D-403, D-507>

## Contracts consumed
- <interfaces from packages/shared or other packages this packet imports>

## Contracts produced or changed
- <new interfaces, events, content IDs this packet introduces>
- <if any change touches packages/shared, note: requires architecture packet + human approval>

## Content IDs touched
- <prank.*, prop.*, zone.*, cutscene.*, bark IDs>

## Deliverable
- <what the PR must contain: code, data, tests, docs-update note, debug labels, assets>

## Acceptance tests
- Unit: <what unit tests must exist and pass>
- Integration: <what integration tests must exist and pass>
- Content validation: <what must validate>
- Manual/smoke: <steps and expected result; attach screenshot/video if applicable>

## Definition of done checklist
- [ ] Lint passes
- [ ] Typecheck passes
- [ ] Unit tests added and passing
- [ ] Integration tests added and passing (if applicable)
- [ ] Content validation passes (if content changed)
- [ ] Build passes
- [ ] Container build passes (if deploy files touched)
- [ ] Playwright smoke passes (if boot/gameplay touched)
- [ ] Debug labels added for new interactables/entities
- [ ] Docs updated (context docs via change request only)
- [ ] Smoke screenshot/video attached to PR
- [ ] No-touch paths untouched
- [ ] No new canon invented

## Scope budget
<estimate: 1–2 hours typical>

## Notes / open questions
<anything the agent should flag rather than decide>
```
