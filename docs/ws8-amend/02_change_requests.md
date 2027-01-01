# WS8 Amendment change requests

## CR-8A-1 — Shared boot.ts or debug-panel.ts

If two amendment packets both need an edit in `boot.ts` or `debug-panel.ts` in the same unmerged
window, the second files this and waits. Prefer a new module plus one call site.

## CR-8A-2 — Zone adjacency field

`RNDR-011` prefers to hard-code or derive "courtyard is adjacent to hallway" in the shell. If a
content field is required, file this rather than editing zone JSON without Content ownership.

## CR-8A-3 — Character role colour field

`CHAR-006` prefers a code-side tint map keyed by character id or role. If a content field is
required, file this rather than editing character JSON.

## CR-8A-4 — Ambient content record

`AMB-001` prefers an existing cue or a code-owned placeholder. If a content record is required,
file this.

## CR-8A-5 — Higher-fidelity asset drop-in

A later packet may replace the generated glTF under the same ids with Blender exports. No change
request is required for the asset files themselves. A change request is required only if the
renderer must grow a new material or animation contract to consume them.
