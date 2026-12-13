/**
 * Thrown by every `IPhysics` method this adapter has not built yet.
 *
 * Required by GRND-001: "Anything this packet does not implement must throw a
 * named `NotImplementedError` rather than return fake success." A silent no-op
 * in a physics adapter is worse than a crash — game-core would keep stepping a
 * world where joints or character speed limits quietly do nothing, and the
 * first sign would be gameplay that feels wrong rather than an error.
 */
export class NotImplementedError extends Error {
  constructor(
    readonly method: string,
    reason: string,
  ) {
    super(`${method} is not implemented by @rbr2/physics-rapier: ${reason}`);
    this.name = "NotImplementedError";
  }
}
