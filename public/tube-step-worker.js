/* global occtimportjs, importScripts, postMessage */
const enginePath = "/step-engine/";

self.onmessage = async ({ data: tubeId }) => {
  try {
    const response = await fetch(`/api/boxTubes/${tubeId}/step`);
    if (!response.ok) throw new Error("The STEP file is unavailable.");
    const file = new Uint8Array(await response.arrayBuffer());
    importScripts(enginePath + "occt-import-js.js");
    const engine = await occtimportjs({ locateFile: (name) => enginePath + name });
    const result = engine.ReadStepFile(file, null);
    const meshes = result.success ? result.meshes.filter((mesh) => mesh.index.array.length > 0) : [];
    if (!meshes.length) throw new Error("The STEP file has no previewable geometry.");

    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const mesh of meshes) {
      const vertices = mesh.attributes.position.array;
      for (let i = 0; i < vertices.length; i++) {
        const axis = i % 3;
        min[axis] = Math.min(min[axis], vertices[i]);
        max[axis] = Math.max(max[axis], vertices[i]);
      }
    }

    const center = min.map((value, axis) => (value + max[axis]) / 2);
    const size = max.map((value, axis) => value - min[axis]);
    const scale = Math.hypot(...size);
    if (!Number.isFinite(scale) || scale <= 0) throw new Error("The STEP geometry is empty.");
    const longAxis = size.indexOf(Math.max(...size));
    const geometry = meshes.map((mesh) => ({
      positions: Float32Array.from(mesh.attributes.position.array, (value, i) => (value - center[i % 3]) / scale),
      normals: Float32Array.from(mesh.attributes.normal?.array ?? []),
      indices: Uint32Array.from(mesh.index.array),
    }));
    const transfer = geometry.flatMap(({ positions, normals, indices }) => [positions.buffer, normals.buffer, indices.buffer]);
    postMessage({ longAxis, meshes: geometry }, transfer);
  } catch (error) {
    postMessage({ error: error instanceof Error ? error.message : "The STEP preview couldn’t load." });
  }
};
