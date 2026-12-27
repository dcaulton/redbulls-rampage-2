/**
 * Strict validation (CHRP-002).
 *
 * `06_designer_converter.md:78-88` lists five families of rule and says plainly that
 * **all of them are errors**. CHRP-001 wrote each family next to the thing it checks
 * (schema/tier/geometry beside the hierarchy, budgets beside the built asset), which
 * is why they are still there. This module is the half CHRP-002 adds: the one place
 * that decides, for a whole pack, whether a record may be built at all — and the two
 * rules that are invisible from inside a single record:
 *
 * - `06:81`'s shared body. One `.glb` is meant to serve the whole generic tier, so two
 *   generic records that disagree about `rig`, proportions or slots are reported. As of
 *   `CRWD-002` (`docs/ws5/02_change_requests.md` **CR-5-5**) that report is a *warning*
 *   and the second body is built: the crowd needs three authored student bodies, which is
 *   three records, which is three base keys. The rule still earns its keep as the line the
 *   pipeline prints when the tier starts costing more `.glb` files than canon planned.
 * - `06:64-65`'s closed node vocabulary, asserted on the emitted hierarchy rather than
 *   assumed from the builder's fixed order.
 *
 * The other thing that lives here is the discipline the packet's acceptance test
 * asks for: *each rejection yields exactly one error*. So family 1 (AJV) gates the
 * line — once a prefab does not match its schema, every semantic rule below is
 * reading a shape that does not exist, and reporting those too turns one mistake into
 * six. Fixtures under `fixtures/failing/` hold exactly one defect each and the test
 * asserts one message per file, while the cases JSON cannot carry (budgets, emitted
 * features, malformed geometry) are module-level.
 */

import {
  ATTACH_PIECES,
  BASE_NODE_NAMES,
  RIG_NAME,
  checkAttachmentResolution,
  checkBuiltAsset,
  checkRecordUniqueness,
  genericBaseKey,
  validateRecordPrefab,
  type BuiltAsset,
  type CharacterRecord,
  type Issue,
  type Prefab,
  type PrefabChecker,
} from './builder.ts';
import { assertFeatureFree } from './gltf.ts';

/**
 * The node names `charpipe` is allowed to emit: the 16 base parts plus the four
 * `attach_*` sockets (`06:64-65`, `CHRP-001`'s contract). Restated as data here so
 * the ban is a rule with a test, not a property of one loop's source order.
 */
export const CLOSED_NODE_NAMES: readonly string[] = [
  ...BASE_NODE_NAMES,
  ...ATTACH_PIECES.map((piece) => `attach_${piece}`),
];

/** One record plus the pack file it came from — the pair a failure is printed against. */
export interface LocatedRecord {
  file: string;
  record: CharacterRecord;
}

/** What `inspectRecord` decided about one record. */
export type Verdict =
  /** Not convertible *yet* — no `prefab` block. Reported under `skipped`, exit 0. */
  | { kind: 'skip' }
  | { kind: 'invalid'; issues: Issue[] }
  | { kind: 'convertible'; prefab: Prefab };

/** One `Issue`, phrased so `formatReport`'s `record:path: message` reads as a sentence. */
function issue(record: string, path: string, message: string): Issue {
  return { record, path, message };
}

/** How to name a prefab that is present but not an object, without dumping its value. */
function shapeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

/**
 * Quote the value a schema rejection is about, when one can be found.
 *
 * `PrefabChecker.errors()` gives a path (`attachments[0].socket`) and ajv's own sentence
 * ("must be equal to one of the allowed values"), which is accurate but anonymous: the
 * designer who has to fix it needs the value that was rejected as much as the rule it
 * broke. This walks the checker's own path syntax back onto the prefab and quotes a
 * scalar. It stays quiet for `required` errors, where the path names the *parent* object
 * and quoting it would dump the whole block.
 */
function quotedValueAt(prefab: Prefab, path: string): string | null {
  let node: unknown = prefab;
  for (const segment of path.split(/[.[\]]+/).filter((part) => part !== '')) {
    if (Array.isArray(node)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= node.length) return null;
      node = node[index];
      continue;
    }
    if (typeof node === 'object' && node !== null) {
      node = (node as Record<string, unknown>)[segment];
      continue;
    }
    return null;
  }
  if (node === null || typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
    return JSON.stringify(node);
  }
  return null;
}

/**
 * Decide whether one record may be built, and if not, say so once.
 *
 * `requested` is the `--record <charId>` case. It changes one rule: a record with no
 * `prefab` block at all is normally a *skip* — `06:46` defines the inputs as "every
 * `char.*` record … that carries a `prefab`", and a pack is allowed to hold a
 * character before anyone has authored its body — but when the caller named that
 * record, silence would be a lie. A `prefab` that is present and `null` is the same
 * case (a pack carrying the placeholder is ordinary); a `prefab` that is present and
 * *not* an object is not, and is refused by name.
 */
export function inspectRecord(
  entry: LocatedRecord,
  checker: PrefabChecker | null,
  options: { requested: boolean },
): Verdict {
  const { record } = entry;
  const say = (path: string, message: string): Verdict => ({
    kind: 'invalid',
    issues: [issue(record.id, path, message)],
  });

  const prefab = record.prefab;
  // Absent *or* explicitly null both mean "nobody has authored this body yet". `06:46`
  // defines the inputs as the records that carry a `prefab`, and a pack is allowed to hold
  // a character ahead of its silhouette. Skipping is still a report — the id appears under
  // `skipped` and in `--json`'s count — so `built: 0` never reads as "empty pack".
  if (prefab === undefined || prefab === null) {
    if (!options.requested) return { kind: 'skip' };
    return say('prefab', 'was asked for by name but carries no prefab block to convert');
  }
  if (typeof prefab !== 'object' || Array.isArray(prefab)) {
    return say('prefab', `must be an object, got ${shapeOf(prefab)}`);
  }

  // Family 1, and the gate. Everything below this line reads fields, so a prefab that
  // does not match `definitions.prefab` stops here rather than cascading.
  if (checker !== null && !checker.test(prefab)) {
    return {
      kind: 'invalid',
      issues: checker.errors().map((error) => {
        const quoted = quotedValueAt(prefab as Prefab, error.path);
        return issue(
          record.id,
          error.path,
          `schema: ${error.message}${quoted === null ? '' : ` — got ${quoted}`}`,
        );
      }),
    };
  }

  const body = prefab as Prefab;
  const issues = [
    ...validateRecordPrefab(record, checker),
    ...checkAttachmentResolution(record, body),
    ...checkRecordUniqueness(record, body),
  ];
  if (issues.length > 0) return { kind: 'invalid', issues };
  return { kind: 'convertible', prefab: body };
}

/** A record that passed the per-record families and is waiting to be grouped. */
export interface Candidate {
  record: CharacterRecord;
  prefab: Prefab;
}

export interface GenericResolution {
  issues: Issue[];
  /**
   * Generic bodies that diverge from the tier's shared one — reported, and built.
   *
   * `CRWD-002` / **CR-5-5**: the crowd is three authored student records, so a pack is now
   * allowed to hold more than one generic base. These lines are how the run says so out
   * loud instead of quietly spending the `.glb` budget `06:386` sized for one.
   */
  warnings: Issue[];
  /** What the run may build: every named record, plus every generic body. */
  buildable: Candidate[];
}

/**
 * `06:81`: the generic tier is meant to be one body, so a pack with a second generic base
 * is asked to notice.
 *
 * `genericBaseKey` is the identity of a body — `rig`, the fourteen proportions and
 * the slot table, never the variation menu — so two keys means two `.glb` files, and a
 * second file needs a second sidecar for the same cast. CHRP-001 grouped generics by key
 * and quietly emitted one asset per group; CHRP-002 made the second group an error naming
 * the record that owns the shared body, because the fix usually belongs in the record that
 * diverged, not in the converter.
 *
 * `CRWD-002` relaxes the *refusal*, not the rule. `docs/ws5/02_change_requests.md`
 * **CR-5-5** asks Content for `char.generic_student_a|b|c` — three students whose bodies
 * differ in proportions, which is precisely what the rule used to forbid — and the crowd
 * renderer looks a `.glb` up per member. So a divergent base is a warning naming the
 * shared body's owner, and the record ships its own asset. Pack-level authority to diverge
 * is the pack's, not the converter's: nothing here *encourages* a second body, and the
 * line printed at every run is the audit trail.
 *
 * The owner of the shared body stays the group the *lowest content id* sits in: ids are
 * stable strings (`07:312`) and lowest-id is the tie-break already used for
 * `sourceRecords`, so the choice does not depend on file walk order.
 */
export function resolveGenericBases(candidates: readonly Candidate[]): GenericResolution {
  const named = candidates.filter((entry) => entry.prefab.tier !== 'generic');
  const generics = candidates
    .filter((entry) => entry.prefab.tier === 'generic')
    .sort((left, right) => left.record.id.localeCompare(right.record.id));
  const issues: Issue[] = [];
  const warnings: Issue[] = [];
  const buildable: Candidate[] = [];
  if (generics.length > 0) {
    const owner = generics[0] as Candidate;
    const base = genericBaseKey(owner.prefab);
    for (const entry of generics) {
      if (genericBaseKey(entry.prefab) === base) {
        buildable.push(entry);
        continue;
      }
      warnings.push(
        issue(
          entry.record.id,
          'proportions',
          `is generic, but its rig, proportions or slots differ from the shared body owned by ` +
            `${owner.record.id}, so it ships a second generic .glb — 06:81 wants the generic ` +
            `tier to be one body (CRWD-002 / CR-5-5)`,
        ),
      );
      buildable.push(entry);
    }
  }
  return {
    issues,
    warnings,
    buildable: [...named, ...buildable].sort((left, right) => left.record.id.localeCompare(right.record.id)),
  };
}

/**
 * The closed vocabulary, asserted on the hierarchy that was actually assembled.
 *
 * Nothing in the builder can name a node outside the list today, which is exactly why
 * the rule is stated: `06:64-65` fixes the order *and* the membership, and the day a
 * part is added casually, the binder sidecar RNDR-002 reads would carry a name no
 * renderer knows how to tint.
 */
export function checkNodeVocabulary(asset: BuiltAsset): Issue[] {
  const allowed = new Set<string>(CLOSED_NODE_NAMES);
  const issues: Issue[] = [];
  for (const node of asset.nodes) {
    if (!allowed.has(node.name)) {
      issues.push(
        issue(
          asset.assetId,
          'nodes',
          `node "${node.name}" is outside the closed ${RIG_NAME} vocabulary (06:64-65)`,
        ),
      );
    }
  }
  return issues;
}

/**
 * Everything measurable on a built asset: family 4's budgets and origin rule, plus
 * the node vocabulary. One call so a caller cannot run half the gate.
 */
export function checkBuiltAssetRules(asset: BuiltAsset): Issue[] {
  return [...checkBuiltAsset(asset), ...checkNodeVocabulary(asset)];
}

/**
 * `06:85`'s "0 textures; 0 animations", asserted on the finished document, plus the
 * one malformed-geometry symptom that is visible without decoding a single vertex.
 *
 * `assertFeatureFree` is the writer's own ban (`gltf.ts`); calling it on the parsed
 * container rather than on the in-memory document it came from means a committed `.glb`
 * that grew a texture by hand is still refused. It throws naming the key, so one
 * violation is one error, and the key it names is the one the fix has to delete.
 *
 * The accessor half is `06:83`'s "no NaN; non-degenerate bounds" read off the emitted
 * document: glTF requires bounds on every position accessor, and a NaN in a vertex
 * propagates into them and out as `null`, because JSON has no NaN. `@rbr2/engine`'s
 * importer would stop far later and say far less, which is the whole argument for
 * checking it here.
 */
export function checkEmittedFeatures(assetId: string, glbJson: Record<string, unknown>): Issue[] {
  const issues: Issue[] = [];
  try {
    assertFeatureFree(glbJson);
  } catch (error) {
    issues.push(issue(assetId, 'features', error instanceof Error ? error.message : String(error)));
  }
  const accessors = Array.isArray(glbJson['accessors']) ? (glbJson['accessors'] as unknown[]) : [];
  const components: Record<string, number> = {
    SCALAR: 1,
    VEC2: 2,
    VEC3: 3,
    VEC4: 4,
    MAT2: 4,
    MAT3: 9,
    MAT4: 16,
  };
  // Which accessors are POSITIONs: glTF requires bounds on those and only those, so
  // `gltf.test.ts:…`'s "gives POSITION the min/max glTF requires and NORMAL none" stays true.
  const positions = new Set<number>();
  for (const mesh of Array.isArray(glbJson['meshes']) ? (glbJson['meshes'] as unknown[]) : []) {
    const primitives = (mesh as { primitives?: unknown } | null)?.primitives;
    for (const primitive of Array.isArray(primitives) ? (primitives as unknown[]) : []) {
      const index = (primitive as { attributes?: Record<string, unknown> } | null)?.attributes?.POSITION;
      if (typeof index === 'number') positions.add(index);
    }
  }
  const finite = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
  accessors.forEach((entry, index) => {
    const accessor = (entry ?? {}) as { min?: unknown; max?: unknown; type?: unknown };
    const at = `accessors[${index}]`;
    const declared = components[String(accessor.type ?? '')];
    for (const key of ['min', 'max'] as const) {
      const bound = accessor[key];
      if (bound === undefined) {
        if (positions.has(index)) {
          issues.push(issue(assetId, `${at}.${key}`, `a POSITION accessor must carry "${key}" (06:83)`));
        }
        continue;
      }
      const values = Array.isArray(bound) ? (bound as unknown[]) : null;
      if (values === null || values.length === 0 || !values.every(finite)) {
        issues.push(
          issue(
            assetId,
            `${at}.${key}`,
            `accessor "${key}" must be a non-empty list of finite numbers — malformed geometry (06:83)`,
          ),
        );
        continue;
      }
      if (declared !== undefined && values.length !== declared) {
        issues.push(
          issue(
            assetId,
            `${at}.${key}`,
            `accessor "${key}" lists ${values.length} value(s) for a ${String(accessor.type)} accessor, which holds ${declared}`,
          ),
        );
      }
    }
    // Inverted bounds are what a mis-encoded float looks like: CHRP-003's builder wrote float64
    // bytes into a float32 slot, so the pair a loader read back was ordered the wrong way round.
    const min = Array.isArray(accessor.min) ? (accessor.min as unknown[]) : null;
    const max = Array.isArray(accessor.max) ? (accessor.max as unknown[]) : null;
    if (min !== null && max !== null && min.length === max.length && min.every(finite) && max.every(finite)) {
      min.forEach((value, component) => {
        const high = max[component];
        if (typeof value === 'number' && typeof high === 'number' && value > high) {
          issues.push(
            issue(
              assetId,
              `${at}.min`,
              `accessor bounds are inverted at component ${component}: min ${String(value)} > max ${String(high)} (06:83)`,
            ),
          );
        }
      });
    }
  });
  return issues;
}


