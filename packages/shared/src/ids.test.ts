/**
 * The ID grammar is the single contract shared by content files, the validators
 * in tools/content-validate, and every branded runtime type. Canon
 * (07_TECH_ARCHITECTURE.md "Content loading"): "Content IDs are stable strings;
 * changing IDs is a breaking content change."
 *
 * Pinning it here is what lets CONTENT-001 ship content without re-deciding
 * naming, and it is why the validator imports these helpers instead of keeping
 * a private regex (08 D-813: no second source of truth).
 */
import { describe, expect, it } from "vitest";
import {
  CONTENT_ID_PREFIXES,
  contentIdPrefixOf,
  type AudioCueId,
  type BarkId,
  type ContentId,
  type VfxId,
} from "./index";

// Compile-time assertions: the template-literal brands must accept namespaced
// literals and reject everything else. These are checked by `tsc --noEmit`, not
// at runtime, which is the point — a bad id should fail the build, not a test.
const cue: AudioCueId = "cue.lobby_ambience";
const bark: BarkId = "bark.nice_shot";
const vfx: VfxId = "vfx.slime_trail";
// @ts-expect-error an un-namespaced literal does not satisfy a branded content id.
const unnamespaced: VfxId = "slime_trail";
// @ts-expect-error the wrong namespace does not satisfy a differently branded id.
const wrongNamespace: BarkId = "cue.lobby_ambience";

describe("content id brands", () => {
  it("accept namespaced literals and reject the rest at compile time", () => {
    const ids: ContentId[] = [cue, bark, vfx, unnamespaced, wrongNamespace];
    expect(ids).toHaveLength(5);
  });
});

describe("CONTENT_ID_PREFIXES", () => {
  it("namespaces every record kind the content packs reference", () => {
    for (const prefix of [
      "zone.",
      "prank.",
      "stunt.",
      "prop.",
      "challenge.",
      "char.",
      "bark.",
      "cutscene.",
      "cue.",
      "vfx.",
      "flag.",
      "item.",
    ]) {
      expect(CONTENT_ID_PREFIXES).toContain(prefix);
    }
  });

  it("keeps every prefix terminated by the separator", () => {
    for (const prefix of CONTENT_ID_PREFIXES) expect(prefix.endsWith(".")).toBe(true);
  });
});

describe("contentIdPrefixOf", () => {
  it("resolves a namespaced id to its prefix", () => {
    expect(contentIdPrefixOf("vfx.slime_trail")).toBe("vfx.");
    expect(contentIdPrefixOf("cue.lobby_ambience")).toBe("cue.");
    expect(contentIdPrefixOf("cutscene.opening_prank")).toBe("cutscene.");
    expect(contentIdPrefixOf("item.rubber_chick")).toBe("item.");
  });

  it("returns null for ids with no namespace", () => {
    for (const id of ["", "slime_trail", "vfx", "VFX.slime_trail", "sfx_explosion"]) {
      expect(contentIdPrefixOf(id)).toBeNull();
    }
  });

  it("matches on the prefix only, leaving suffix rules to the validator", () => {
    // "vfx." is namespaced but has an empty suffix; tools/content-validate is
    // what rejects it, so this helper must stay grammar-only.
    expect(contentIdPrefixOf("vfx.")).toBe("vfx.");
  });
});
