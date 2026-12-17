#!/usr/bin/env node
// Local fixture only. Instruments actual gl.render without changing production code.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const { createRequire } = require("node:module");
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], {
  encoding: "utf8",
}).trim();
const req = createRequire(path.join(root, "package.json"));
const before = process.argv.includes("--before");
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "graph-browser-"));
fs.symlinkSync(
  path.join(root, "node_modules"),
  path.join(temp, "node_modules"),
  "dir",
);
if (before) {
  const archive = execFileSync("git", [
    "archive",
    "6ad8403b406fb638694c61cb716fc28f79332721",
    "packages/3d-graph-ui/src",
  ]);
  execFileSync("tar", ["-x", "-C", temp], { input: archive });
  fs.symlinkSync(
    path.join(temp, "packages/3d-graph-ui/src"),
    path.join(temp, "src"),
    "dir",
  );
} else
  fs.symlinkSync(
    path.join(root, "packages/3d-graph-ui/src"),
    path.join(temp, "src"),
    "dir",
  );
for (const name of ["index.html", "fixture.tsx", "probe.tsx"])
  fs.copyFileSync(path.join(__dirname, name), path.join(temp, name));
(async () => {
  const { createServer } = req("vite");
  const { default: react } = await import(
    pathToFileURL(req.resolve("@vitejs/plugin-react-swc")).href
  );
  const server = await createServer({
    configFile: false,
    root: temp,
    define: { __BEFORE__: JSON.stringify(before) },
    plugins: [
      {
        name: "fixture-render-probe",
        enforce: "pre",
        transform(code, id) {
          if (id.endsWith("/src/GraphRenderer.tsx"))
            return (
              "import { useProbe } from '/probe';\n" +
              code.replace(
                "const GraphRenderer: React.FC = observer(() => {",
                "const GraphRenderer: React.FC = observer(() => { useProbe();",
              )
            );
        },
      },
      react(),
    ],
    server: {
      host: "127.0.0.1",
      port: before ? 5188 : 5187,
      strictPort: true,
      fs: { allow: [temp, root] },
    },
  });
  await server.listen();
  console.log(
    `Fixture: http://localhost:${before ? 5188 : 5187}/?nodes=113 (${
      before ? "before" : "after"
    })`,
  );
  process.on("SIGTERM", async () => {
    await server.close();
    fs.rmSync(temp, { recursive: true, force: true });
    process.exit(0);
  });
})();
