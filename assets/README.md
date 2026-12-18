# `assets/` — generated game art, do not hand-edit

Everything here is **output**. The only source of truth for character art is the content pack
(`packages/content/json/characters/*.json`, one `prefab` block per record) plus
[`tools/charpipe/`](../tools/charpipe/), which walks the prefab, builds a 16-node rigid assembly, and writes
a `.glb` and a binder sidecar per distinct body. Editing a `.glb` by hand guarantees the next regeneration
silently throws the edit away.

```
assets/
  characters/
    manifest.json                              { assets: [ { id, path } ] }
    roger/                 roger_body_base.glb, roger_binder.json
    generic_hall_monitor/  generic_hall_monitor_body_base.glb, generic_hall_monitor_binder.json
```

Directory and file names derive from the content id: `char.roger` → `characters/roger/roger_body_base.glb`.
Nothing may be added under a name the pack did not produce.

## Build it, then check it

There is **no root script yet** (debt XWR-5), so run the converter through the workspace filter:

```bash
pnpm --filter @rbr2/charpipe start -- --check --json                        # hash-compare with what is committed, write nothing
pnpm --filter @rbr2/charpipe start -- --only char.roger --out /tmp/out --json  # rebuild one record elsewhere
pnpm --filter @rbr2/charpipe start -- --pack packages/content/json --out assets --json  # regenerate everything in place
pnpm assets:validate                                                         # manifest ids → files on disk
```

`--check` is the gate that matters: it rebuilds every asset in memory, hashes each file, and compares against
`assets/`. Today it reports `recordsFound: 5, built: 2, triangles: 968, bytes: 64844, exit: 0`. Both
generations and the check are deterministic — same pack, same bytes — which is what makes the hash
comparison meaningful and the files reviewable in a diff.

## What is actually here

Five character records produce **two** bodies. `charpipe` dedupes identical prefabs, so
`char.generic_principal`, `char.generic_student` and `char.generic_teacher` build *into*
`char.generic_hall_monitor`; only `char.roger` is authored apart. Consequences worth stating out loud: four
of the five characters currently look identical, and neither `.glb` is loaded by the shipped game —
[apps/web](../apps/web/README.md) has no glTF loading call and no route to this directory. The one browser
surface that renders them is [the dev-only designer](../apps/character-designer/README.md).

| | |
| --- | --- |
| Bodies | 2 (`roger`, `generic_hall_monitor`) |
| Geometry | 484 triangles and 20 nodes each; 968 / 40 total |
| Size | 32,448 bytes + 32,396 bytes |
| Binders | One `<name>_binder.json` per body — the attachment-slot → node-name map `bindCharacter` in `render-three` consumes, plus the AABB bounds the designer uses to frame its camera |

## Rules

- Regenerate, never patch. If a `.glb` changes, its prefab changed; if the prefab did not change, the
  `.glb` must not either — `--check` will say so.
- Commit the manifest and the binder sidecars with the geometry; an asset the manifest does not mention is
  invisible to every consumer, and `pnpm assets:validate` is what catches that.
- This directory is not a Vite `publicDir`. Making these files loadable in the game is [Wave 3 work
  described in `docs/ARCHITECTURE.md`](../docs/ARCHITECTURE.md#what-is-built-what-is-wired).
