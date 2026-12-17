import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const source = dirname(require.resolve("occt-import-js"));
const destination = new URL("../public/step-engine/", import.meta.url);
await mkdir(destination, { recursive: true });
await Promise.all([
  "occt-import-js.js",
  "occt-import-js.wasm",
  "license.occt-import-js.txt",
  "license.occt.txt",
].map((name) => copyFile(join(source, name), new URL(name, destination))));
