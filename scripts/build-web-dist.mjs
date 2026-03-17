import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const webRoot = path.join(projectRoot, "web");

const requireFromWeb = createRequire(path.join(webRoot, "package.json"));
const { build } = requireFromWeb("vite");
const reactPlugin = requireFromWeb("@vitejs/plugin-react");
const react = reactPlugin.default ?? reactPlugin;

await build({
  configFile: false,
  root: webRoot,
  plugins: [react()],
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
});
