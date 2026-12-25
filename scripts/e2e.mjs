// Runs the extension inside a real VS Code (downloaded on first use). Run: node --use-system-ca scripts/e2e.mjs
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { runTests } from "@vscode/test-electron";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workspace = mkdtempSync(join(tmpdir(), "bml-e2e-"));

function write(relative, text) {
  const full = join(workspace, relative);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

function seedWorkspace() {
  const lib = "acme/dev/developerTools/bmlLibrary";
  const meta = (name, parameters = []) => JSON.stringify({ name, variableName: name, description: "Formats.", libraryFunctions: [], returnType: "String", parameters });
  write(`${lib}/helper/helper.bml`, "return p;\n");
  write(`${lib}/helper/helper-meta.json`, meta("helper", [{ name: "p", type: "String" }]));
  write(`${lib}/caller/caller.bml`, 'x = util.helper("a");\nreturn x + util.missing(1);\n');
  write(`${lib}/caller/caller-meta.json`, meta("caller"));
  write(`${lib}/selectme/selectme.bml`, "total = p + 1;\nreturn total + p;\n");
  write(`${lib}/selectme/selectme-meta.json`, meta("selectme", [{ name: "p", type: "Integer" }]));
  write(`${lib}/messy/messy.bml`, "x=1;y=2;\n");
  write(`${lib}/twice/twice.bml`, 'headers = dict("string");\ncount = 1;\nheaders = dict("string");\nput(headers, "a", "b");\nreturn string(count);\n');
  write(`${lib}/twice/twice-meta.json`, meta("twice"));
  write(`${lib}/nometa/nometa.bml`, "return price * 2;\n");
  write(
    "acme/dev/metadata/oraclecpqo/attributes.json",
    JSON.stringify({
      processVarName: "oraclecpqo",
      transactionVarName: "transaction",
      transactionLineVarName: "transactionLine",
      transaction: [{ variableName: "transactionNumber_t", label: "Tx Num", description: "", userDefault: null, type: "String", usageType: "Standard", dateModified: null }],
      transactionLine: [{ variableName: "holdCode_l", label: "Hold", description: "", userDefault: null, type: "String", usageType: "Standard", dateModified: null }],
    }),
  );
  // In an environment of its own, so the suggestions of the scripts in acme/dev stay the same.
  const sizeAttribute = { variableName: "size", label: "Size", description: "", userDefault: null, type: "Menu", usageType: "Standard", dateModified: "2026-03-09", required: true };
  const menuItems = Array.from({ length: 12 }, (_, i) => ({ displayText: `Size ${i + 1}`, value: `S${i + 1}` }));
  const sizes = { processVarName: "oraclecpqo", transactionVarName: "transaction", transactionLineVarName: "transactionLine", transaction: [sizeAttribute], transactionLine: [{ ...sizeAttribute, menuItems }] };
  write("acme/uat/metadata/oraclecpqo/attributes.json", `${JSON.stringify(sizes, null, 2)}\n`);
  write("acme/uat/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/sizes/sizes.bml", "for line in transactionLine {\n  s = line.size;\n}\nreturn \"\";\n");
  write(
    "acme/dev/commerceAndDocuments/processDefinition/oraclecpqo/transaction/libraries/autosuggest/autosuggest.bml",
    [
      'recd = bmql("Select TransactionVersion, VersionReason from VersionDetails");',
      "for rec in recd {",
      "  a = get(rec, );",
      '  b = get(rec, "");',
      "}",
      'sbappend(retVal, "1");',
      "return retVal;",
    ].join("\n") + "\n",
  );
}

/** A free port, so a run never meets another VS Code. */
async function freePort() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  server.close();
  await once(server, "close");
  return port;
}

try {
  seedWorkspace();
  const debugPort = await freePort();
  await build({ entryPoints: [join(root, "test/e2e/suite.ts")], outfile: join(root, "dist-test/suite.cjs"), bundle: true, platform: "node", format: "cjs", external: ["vscode"], logLevel: "error" });
  execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { cwd: root, stdio: "inherit" });
  await runTests({
    extensionDevelopmentPath: root,
    extensionTestsPath: join(root, "dist-test/suite.cjs"),
    extensionTestsEnv: { BML_E2E_DEBUG_PORT: String(debugPort) },
    launchArgs: [workspace, "--disable-extensions", "--disable-workspace-trust", `--remote-debugging-port=${debugPort}`],
  });
} finally {
  rmSync(workspace, { recursive: true, force: true });
  rmSync(join(root, "dist-test"), { recursive: true, force: true });
}
