/**
 * CUT-001 — the simulation gate (`pause-gate.ts`), the seam that turns "a cutscene is playing" into
 * "the world's systems do not tick".
 * 
 * D-315 says a cutscene pauses the game; game-core's `FixedLoop` has no pause (XWR-1), so the freeze
 * is realised here, in the wrapper `apps/web` registers in place of its systems. The two properties
 * that make that sound rather than clever:
 *
 *   - **No catch-up.** A gated system is *not ticked*, so it never receives the accumulated real time
 *     a stopped-and-restarted loop would hand it. `physics.step()` is not the only thing that would
 *     notice (see the file header), and this is the test that would notice.
 *   - **Nothing else moves.** The gate wraps systems only: the loop, the render path, the HUD's TTL
 *     sweep and the cutscene timeline are untouched (07:143-144).
 *
 * The wrapper's `name` is asserted too, because game-core reports a failing system by name
 * (`onSystemError`) — a wrapper that dropped it would make a throwing system anonymous.
 */

import { describe, expect, it } from "vitest";
import { createSimulationGate } from "./pause-gate";
import { FakeSystem } from "./__tests__/cutscene-test-doubles";

/** A gate whose answer the test controls. */
function rig(running = true) {
  let open = running;
  let questions = 0;
  const gate = createSimulationGate(() => {
    questions += 1;
    return open;
  });
  return {
    gate,
    open: (value: boolean): void => {
      open = value;
    },
    questions: (): number => questions,
  };
}

describe("gating a system", () => {
  it("withholds the tick while the simulation is not running", () => {
    const { gate, open } = rig(false);
    const physics = new FakeSystem("physics");
    const wrapped = gate.gate(physics);

    wrapped.tick(1 / 60);
    wrapped.tick(1 / 60);
    expect(physics.ticks).toEqual([]);

    open(true);
    wrapped.tick(1 / 60);
    expect(physics.ticks).toEqual([1 / 60]);
  });

  it("hands the system the same delta it was given — the gate rescales nothing", () => {
    const { gate } = rig(true);
    const physics = new FakeSystem("physics");
    const wrapped = gate.gate(physics);

    wrapped.tick(1 / 60);
    wrapped.tick(0.5);
    wrapped.tick(0);
    expect(physics.ticks).toEqual([1 / 60, 0.5, 0]);
  });

  it("gives a closed period back as nothing, not as a backlog to burn", () => {
    const { gate, open } = rig(false);
    const physics = new FakeSystem("physics");
    const wrapped = gate.gate(physics);

    // Three frames of a cutscene: the world receives no steps at all.
    for (let frame = 0; frame < 3; frame += 1) wrapped.tick(1 / 60);
    open(true);
    // The frame the cutscene ends on is a single ordinary tick.
    wrapped.tick(1 / 60);
    expect(physics.tickCount).toBe(1);
  });

  it("asks whether the simulation is running exactly once per tick", () => {
    // The callback is the manager's flag read; polling it twice, or not at all, would both be wrong
    // (the first is wasteful, the second could not notice a skip mid-frame).
    const { gate, open, questions } = rig(true);
    const wrapped = gate.gate(new FakeSystem("physics"));

    wrapped.tick(1 / 60);
    expect(questions()).toBe(1);
    open(false);
    wrapped.tick(1 / 60);
    expect(questions()).toBe(2);
  });

  it("lets a system's own failure through, so game-core's onSystemError still sees it", () => {
    const { gate, open } = rig(true);
    const broken = {
      name: "heat",
      tick: (): never => {
        throw new Error("heat system exploded");
      },
    };
    const wrapped = gate.gate(broken);

    expect(() => wrapped.tick(1 / 60)).toThrow("heat system exploded");
    // Frozen, the same system cannot explode: the tick never reaches it.
    open(false);
    expect(() => wrapped.tick(1 / 60)).not.toThrow();
  });
});

describe("the gate's bookkeeping", () => {
  it("copies `name` onto the wrapper instead of wrapping it", () => {
    const { gate } = rig(true);
    const wrapped = gate.gate(new FakeSystem("physics"));
    expect(wrapped.name).toBe("physics");
  });

  it("leaves an unnamed system unnamed rather than inventing a label", () => {
    const { gate } = rig(true);
    const wrapped = gate.gate({
      tick: (): void => undefined,
    });
    expect("name" in wrapped).toBe(false);
  });

  it("reports what it has gated, in registration order", () => {
    const { gate } = rig(true);
    gate.gate(new FakeSystem("physics"));
    gate.gate(new FakeSystem("heat"));
    gate.gate({ tick: (): void => undefined });
    expect(gate.gated()).toEqual(["physics", "heat", "(unnamed)"]);
  });

  it("hands out a frozen snapshot of its registry, not its registry", () => {
    const { gate } = rig(true);
    gate.gate(new FakeSystem("physics"));
    const names = gate.gated();
    expect(Object.isFrozen(names)).toBe(true);
    expect(() => {
      (names as string[]).push("pretend");
    }).toThrow(TypeError);
    expect(gate.gated()).toEqual(["physics"]);
  });

  it("freezes each wrapper, so a host cannot swap a system's behaviour mid-loop", () => {
    const { gate } = rig(true);
    expect(Object.isFrozen(gate.gate(new FakeSystem("physics")))).toBe(true);
  });

  it("gates every system registered with it, independently", () => {
    const { gate, open } = rig(false);
    const physics = new FakeSystem("physics");
    const heat = new FakeSystem("heat");
    const wrappedPhysics = gate.gate(physics);
    const wrappedHeat = gate.gate(heat);

    wrappedPhysics.tick(1 / 60);
    wrappedHeat.tick(1 / 60);
    expect([physics.tickCount, heat.tickCount]).toEqual([0, 0]);

    open(true);
    wrappedPhysics.tick(1 / 60);
    expect([physics.tickCount, heat.tickCount]).toEqual([1, 0]);

    wrappedHeat.tick(1 / 60);
    expect([physics.tickCount, heat.tickCount]).toEqual([1, 1]);
  });
});
