# Wave 8 change requests

Edits this wave wants and may not make itself. None block the first packet of either stream.

## CR-8-1 — Shared boot.ts or debug-panel.ts edit

If a Stream A packet and a Stream B packet both need a change in `apps/web/src/boot.ts` or
`apps/web/src/debug-panel.ts` in the same unmerged window, the second agent files this request and
waits. The first agent to push owns the file until merge. Prefer a new module plus a one-line call
site so the conflict is a single insertion.

## CR-8-2 — Line-of-sight query for AUTH-005

`AUTH-005` may want a LOS or occlusion signal. If none exists on the physics or renderer seam, the
packet files this request rather than adding a query in `packages/physics-rapier` or
`packages/render-three`. Preferred: consume an existing optional raycast if Wave 7 or earlier left
one; otherwise ship the feedback cue without LOS and note the gap.

## CR-8-3 — Ambient content record

`AMB-001` prefers an existing cue or a code-owned placeholder. If a content record is required, the
packet files this request rather than editing `packages/content/json/**` without Content ownership.

## CR-8-4 — Shared contract for feedback cue

If `AUTH-005` or `PRNK-006` needs a new event type in `packages/shared`, the packet files this
request. Preferred: reuse an existing event (`authority.suspicious`, `prank.effect`, `heat.changed`)
or a shell-local callback.
