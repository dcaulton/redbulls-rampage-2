/**
 * The one glTF importer in the repo, isolated so it can be code-split and stubbed.
 *
 * `parseGltfScene()` imports *this* module rather than three's addon directly for two
 * reasons: it gives the bundler a local seam to cut a lazy chunk at (three's `GLTFLoader`
 * is the heaviest thing `render-three` could pull into the boot chunk), and it keeps the
 * deep `three/examples/jsm/**` import - a path three's package `exports` map exposes but
 * which has moved between releases - to a single line in the one package 07:25 allows to
 * import three at all.
 *
 * Tests stub this module instead of standing up an asset server.
 */
export { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
