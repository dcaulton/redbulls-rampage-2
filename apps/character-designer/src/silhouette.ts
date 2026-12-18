/**
 * The 2D silhouette preview (DSGN-001 v1a).
 *
 * It is SVG, not Three.js: 07:25 makes the game the only place a WebGL context appears, and
 * `@rbr2/render-three` is DSGN-002's route to 3D — a second mesh loader in this app would be a second
 * way to build a body, which is what CCR-1 forbids. What v1a must answer is the question 06 poses about
 * a prefab ("does this read as the right shape?"), and that is a question of outline and proportion,
 * which a front-view silhouette answers honestly at a fraction of the risk.
 *
 * Nothing here is authored art: every shape comes out of `proportions`, `morphs` and the attachment
 * sockets, walking the same stack charpipe walks (`packages/charpipe/src/build/builder.ts`: legs →
 * torso → head → attach nodes). A figure drawn by hand would drift from the converter; a derived one
 * cannot.
 *
 * Three things are drawn that a designer can otherwise get wrong silently, because they are the ones
 * the 05 contract states as requirements rather than preferences:
 *
 * - the expected-height line, which is what makes a hand-edited `legUpperMetres` visible (05:27-29);
 * - the generic variant envelope, `variation.heightScaleRange`, so a widened window shows up as bodies;
 * - worn pieces solid and catalogued-only pieces dashed, which is the difference between the two tiers
 *   (05:66: a generic prefab "names no wardrobe").
 */

import { heightConsistency, type AttachmentRow, type PrefabState } from "./state";

/** Drawing units per metre. 100 keeps the numbers in the generated SVG legible. */
const UNITS = 100;
/** Metres of slack around the figure so a wide backpack or a cap brim is not clipped. */
const PAD = 0.12;

/**
 * A shape in metre-space: x centred on the body, y measured up from the floor. `toSvg` is the only
 * place the y-axis flips, which is why the geometry below reads like a person, not like a screen.
 */
type Prim =
  | { readonly kind: "rect"; readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly rx: number }
  | { readonly kind: "circle"; readonly cx: number; readonly cy: number; readonly r: number }
  | { readonly kind: "ellipse"; readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number }
  | { readonly kind: "poly"; readonly points: readonly (readonly [number, number])[] };

export interface SilhouetteDrawing {
  readonly viewBox: string;
  /** The body and what it is wearing, in black. */
  readonly body: readonly string[];
  /** Catalogue pieces the prefab carries but does not currently wear — outlines only. */
  readonly catalogued: readonly string[];
  /** Guides with labels: expected height, the floor, the variant envelope. */
  readonly guides: readonly string[];
  /** Metres from floor to the top of the head as drawn, for the status line. */
  readonly drawnHeight: number;
}

/** The vertical landmarks of the stack, in metres above the floor, before morphs. */
interface Landmarks {
  readonly ankle: number;
  readonly hip: number;
  readonly shoulder: number;
  readonly headCentre: number;
  readonly headTop: number;
}

function landmarks(p: PrefabState["proportions"]): Landmarks {
  const ankle = p.legLowerMetres;
  const hip = ankle + p.legUpperMetres;
  const shoulder = hip + p.torsoHeightMetres;
  return { ankle, hip, shoulder, headCentre: shoulder + p.headRadiusMetres, headTop: shoulder + 2 * p.headRadiusMetres };
}

/**
 * The vertical scale `squash`/`stretch` apply, and the counter-hint the widths get.
 *
 * The morph targets are baked into the shared body by charpipe, so their exact vertex falloff lives in
 * the converter and not here. The preview only needs the first-order read — a squash flattens and
 * broadens, a stretch lengthens and narrows — and says so in the panel rather than claiming to be the
 * same arithmetic.
 */
function morphScale(state: PrefabState): readonly [number, number] {
  const squash = state.morphs?.squash ?? 0;
  const stretch = state.morphs?.stretch ?? 0;
  return [Math.max(0.2, 1 + 0.2 * squash - 0.15 * stretch), Math.max(0.2, 1 - 0.35 * squash + 0.35 * stretch)];
}

function attachBlob(row: AttachmentRow, mark: Landmarks, p: PrefabState["proportions"]): Prim {
  if (row.part === "head") {
    // `top` is the only head socket the closed vocabulary allows (char.schema.json:366-388).
    const r = p.headRadiusMetres;
    return { kind: "circle", cx: 0, cy: mark.headCentre + r * 0.35, r: r * 1.15 };
  }
  const torsoW = Math.max(p.shoulderWidthMetres, p.hipWidthMetres);
  if (row.socket === "back") {
    return { kind: "rect", x: -torsoW * 0.62, y: mark.hip + p.torsoHeightMetres * 0.2, w: torsoW * 1.24, h: p.torsoHeightMetres * 0.7, rx: 0.05 };
  }
  if (row.socket === "front") {
    const w = p.hipWidthMetres * 1.1;
    return { kind: "poly", points: [[-w / 2, mark.hip], [w / 2, mark.hip], [(w * 0.62) / 2, mark.hip + p.torsoHeightMetres * 0.62], [-(w * 0.62) / 2, mark.hip + p.torsoHeightMetres * 0.62]] };
  }
  return { kind: "rect", x: -p.shoulderWidthMetres * 0.58, y: mark.shoulder - p.torsoHeightMetres * 0.18, w: p.shoulderWidthMetres * 1.16, h: p.torsoHeightMetres * 0.32, rx: 0.04 };
}

/**
 * Build the preview from live reducer state, so it moves with every control — including the tier: on a
 * generic record every catalogue piece comes out dashed, which is the honest picture of a body whose
 * wardrobe is a menu rather than a choice.
 */
export function drawSilhouette(state: PrefabState): SilhouetteDrawing {
  const p = state.proportions;
  const mark = landmarks(p);
  const [sx, sy] = morphScale(state);
  const body: Prim[] = [];

  // Legs: spaced by hip width, thickness from legRadius, one shape for shin and one for thigh, plus the foot block.
  const legHalf = Math.max(0.01, p.legRadiusMetres);
  const legOffset = Math.max(legHalf, p.hipWidthMetres / 2 - legHalf);
  for (const side of [-1, 1]) {
    const x = (side * legOffset - legHalf) * sx;
    body.push({ kind: "rect", x, y: mark.ankle * sy, w: legHalf * 2 * sx, h: (mark.hip - mark.ankle) * sy, rx: legHalf * 0.6 });
    body.push({ kind: "rect", x, y: 0, w: legHalf * 2 * sx, h: mark.ankle * sy, rx: legHalf * 0.4 });
    body.push({ kind: "rect", x: x - legHalf * 0.4 * sx, y: 0, w: (legHalf * 2.8) * sx, h: 0.06 * sy, rx: 0.02 });
  }

  // Torso: the trapezoid 05's hipWidth→shoulderWidth pair describes, with the belly as an ellipse on the waist.
  const hipHalf = (p.hipWidthMetres / 2) * sx;
  const shoulderHalf = (p.shoulderWidthMetres / 2) * sx;
  body.push({
    kind: "poly",
    points: [[-hipHalf, mark.hip * sy], [hipHalf, mark.hip * sy], [shoulderHalf, mark.shoulder * sy], [-shoulderHalf, mark.shoulder * sy]],
  });
  if (p.bellyMetres > 0) {
    body.push({ kind: "ellipse", cx: 0, cy: (mark.hip + p.torsoHeightMetres * 0.28) * sy, rx: hipHalf + p.bellyMetres * sx, ry: p.torsoHeightMetres * 0.34 * sy });
  }

  // Arms hang outside the shoulder box; the gap between them and the torso is the silhouette's waist cue.
  const armHalf = Math.max(0.01, p.armRadiusMetres);
  const armLength = Math.min(p.armUpperMetres + p.armLowerMetres, mark.shoulder);
  for (const side of [-1, 1]) {
    const cx = (side * (p.shoulderWidthMetres / 2 + armHalf)) * sx;
    body.push({ kind: "rect", x: cx - armHalf * sx, y: (mark.shoulder - armLength) * sy, w: armHalf * 2 * sx, h: armLength * sy, rx: armHalf * 0.8 });
  }

  body.push({ kind: "circle", cx: 0, cy: mark.headCentre * sy, r: p.headRadiusMetres * Math.min(sx, sy) });

  const worn = state.attachments.filter((row) => row.visible).map((row) => attachBlob(row, mark, p));
  const catalogued = state.attachments.filter((row) => !row.visible).map((row) => attachBlob(row, mark, p));

  const drawn = [...body, ...worn];
  const top = Math.max(mark.headTop * sy, ...drawn.map((prim) => extent(prim)[2]), ...catalogued.map((prim) => extent(prim)[2]));
  const halfWidth = Math.max(...drawn.map((prim) => Math.abs(extent(prim)[0])), ...drawn.map((prim) => Math.abs(extent(prim)[1])), ...catalogued.map((prim) => Math.abs(extent(prim)[0])), ...catalogued.map((prim) => Math.abs(extent(prim)[1])), shoulderHalf + armHalf * 2);

  const check = heightConsistency(p);
  const guides = [guide(-halfWidth - PAD, halfWidth + PAD * 1.6, 0, "floor", top), guide(-halfWidth - PAD, halfWidth + PAD * 1.6, check.expected, `expected ${check.expected.toFixed(2)} m`, top)];
  if (state.variation !== null) {
    const height = mark.headTop * sy;
    const [low, high] = state.variation.heightScaleRange;
    guides.push(guide(-halfWidth - PAD, halfWidth + PAD * 1.6, height * low, `variant ${low.toFixed(2)}×`, top));
    guides.push(guide(-halfWidth - PAD, halfWidth + PAD * 1.6, height * high, `variant ${high.toFixed(2)}×`, top));
  }

  return {
    viewBox: `${round(-halfWidth * UNITS - PAD * UNITS)} 0 ${round((halfWidth * 2 + PAD * 2) * UNITS)} ${round((top + PAD) * UNITS)}`,
    // Worn pieces belong to the silhouette, not to the catalogue: they are drawn with the body, in
    // black. `drawn` above already treats `body + worn` as what the prefab shows, and the viewBox is
    // sized from it — emitting only `body` here would size the frame for shapes it never draws.
    body: [...body, ...worn].map((prim) => toSvg(prim, top)),
    catalogued: catalogued.map((prim) => toSvg(prim, top)),
    guides,
    drawnHeight: mark.headTop * sy,
  };
}

function extent(prim: Prim): readonly [number, number, number] {
  switch (prim.kind) {
    case "rect":
      return [prim.x, prim.x + prim.w, prim.y + prim.h];
    case "circle":
      return [prim.cx - prim.r, prim.cx + prim.r, prim.cy + prim.r];
    case "ellipse":
      return [prim.cx - prim.rx, prim.cx + prim.rx, prim.cy + prim.ry];
    case "poly":
      return [Math.min(...prim.points.map((q) => q[0])), Math.max(...prim.points.map((q) => q[0])), Math.max(...prim.points.map((q) => q[1]))];
  }
}

function toSvg(prim: Prim, top: number): string {
  const at = (metres: number): number => round(metres * UNITS);
  const up = (metres: number): number => round((top - metres) * UNITS);
  switch (prim.kind) {
    case "rect":
      return `<rect x="${at(prim.x)}" y="${up(prim.y + prim.h)}" width="${at(prim.w)}" height="${at(prim.h)}" rx="${at(prim.rx)}"/>`;
    case "circle":
      return `<circle cx="${at(prim.cx)}" cy="${up(prim.cy)}" r="${at(prim.r)}"/>`;
    case "ellipse":
      return `<ellipse cx="${at(prim.cx)}" cy="${up(prim.cy)}" rx="${at(prim.rx)}" ry="${at(prim.ry)}"/>`;
    case "poly":
      return `<polygon points="${prim.points.map(([px, py]) => `${at(px)},${up(py)}`).join(" ")}"/>`;
  }
}

function guide(x0: number, x1: number, height: number, label: string, top: number): string {
  const y = round((top - height) * UNITS);
  return `<line x1="${round(x0 * UNITS)}" y1="${y}" x2="${round(x1 * UNITS)}" y2="${y}"/><text x="${round(x1 * UNITS)}" y="${y - 4}" text-anchor="end">${label}</text>`;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
