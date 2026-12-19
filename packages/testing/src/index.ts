/**
 * @rbr2/testing — shared test utilities and mock adapters (07: Testing package
 * "shared test utilities, mock adapters, golden-path fixtures").
 *
 * Nothing here is imported by production code. Mock adapters implement the
 * @rbr2/shared contracts so integration tests exercise real wiring without
 * Three.js, Rapier, or WebAudio.
 */

export { MockRenderer, type MockRendererStats, type MockSceneQuery } from "./mock-renderer";
export { MockPhysics } from "./mock-physics";
export { MockAudio, type MockAudioStats } from "./mock-audio";
export { MockInput, type MockInputStats } from "./mock-input";
export { TestEventBus, type RecordedEvent } from "./test-event-bus";
export {
  ENTRY_ZONES,
  FIXED_STEP_HZ,
  makeCamera,
  makeFrame,
  makeTransform,
  makeVec3,
  makeZone,
  stepDt,
} from "./fixtures";

