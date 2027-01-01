// Bundles the extension client and the language server into dist/. Run: node scripts/build.mjs [--watch] [--sourcemap]
import { build, context } from "esbuild";

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  sourcemap: process.argv.includes("--watch") || process.argv.includes("--sourcemap"),
  logLevel: "info",
  external: ["vscode"],
};

const targets = [
  { ...common, entryPoints: ["src/client/extension.ts"], outfile: "dist/client.cjs" },
  { ...common, entryPoints: ["src/server/server.ts"], outfile: "dist/server.cjs" },
  { ...common, entryPoints: ["src/mcp/stdio.ts"], outfile: "dist/mcp.cjs" },
  { ...common, entryPoints: ["src/mcp/claude-hook.ts"], outfile: "dist/claude-hook.cjs" },
  { ...common, entryPoints: ["src/mcp/assistant-write-hook.ts"], outfile: "dist/assistant-write-hook.cjs" },
];

if (process.argv.includes("--watch")) {
  for (const target of targets) await (await context(target)).watch();
} else {
  await Promise.all(targets.map((target) => build(target)));
}
