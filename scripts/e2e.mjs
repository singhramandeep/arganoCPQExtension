// Runs the extension inside a real VS Code (downloaded on first use). Run: node --use-system-ca scripts/e2e.mjs
// Each part runs in a VS Code with its own profile and workspace. To run one: scripts/e2e.mjs cpq
// scripts/e2e.mjs cpq --only "Get Latest" stops after the checks with that text in their name.
// "scripts/e2e.mjs cpq cpq cpq" runs it three times at once, to find a check that fails only sometimes.
// The editor part runs alone: its suggestion lists need the keyboard focus, which a second window can take.
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { downloadAndUnzipVSCode, runTests } from "@vscode/test-electron";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PARTS = ["editor", "cpq", "access"];

function seedWorkspace(workspace) {
  const write = (relative, text) => {
    const full = join(workspace, relative);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  };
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

/** VS Code can hold a file of its profile for a moment after it closed. What stays is in the temporary folder. */
function removeFolder(folder) {
  try {
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  } catch (error) {
    console.log(`Could not remove ${folder}: ${error.code}`);
  }
}

async function runPart(part, vscodeExecutablePath) {
  const workspace = mkdtempSync(join(tmpdir(), `bml-e2e-${part}-`));
  // A profile of its own: VS Code refuses a second instance on one profile, also while the first one is still closing.
  const profile = mkdtempSync(join(tmpdir(), "bml-e2e-profile-"));
  // Menus drawn by VS Code can be read in a test. Changing this later restarts the window.
  mkdirSync(join(profile, "User"));
  writeFileSync(join(profile, "User/settings.json"), JSON.stringify({ "window.menuStyle": "custom" }));
  // Only the part "access" has an access service; the others work without one.
  const service = part === "access" ? { BML_SERVICE_URL: `http://127.0.0.1:${await freePort()}`, BML_SERVICE_KEY: "e2e-key", BML_SERVICE_FOLDER: join(profile, "argano-bml") } : {};
  const report = join(profile, "report.txt");
  writeFileSync(report, "");
  try {
    seedWorkspace(workspace);
    const debugPort = await freePort();
    await runTests({
      vscodeExecutablePath,
      extensionDevelopmentPath: root,
      extensionTestsPath: join(root, "dist-test/suite.cjs"),
      extensionTestsEnv: { BML_E2E_DEBUG_PORT: String(debugPort), BML_E2E_PART: part, BML_E2E_REPORT: report, BML_E2E_ONLY: only, ...service },
      launchArgs: [workspace, "--disable-extensions", "--disable-workspace-trust", `--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`],
    });
  } finally {
    console.log(`\ne2e ${part}:\n${readFileSync(report, "utf8")}`);
    for (const folder of [workspace, profile]) removeFolder(folder);
  }
}

const args = process.argv.slice(2);
const onlyAt = args.indexOf("--only");
const only = onlyAt === -1 ? "" : (args.splice(onlyAt, 2)[1] ?? "");
if (onlyAt !== -1 && (only === "" || args.length !== 1)) throw new Error('Use --only with one part and a text: e2e.mjs cpq --only "Get Latest"');
const chosen = args;
const unknown = chosen.find((part) => !PARTS.includes(part));
if (unknown !== undefined) throw new Error(`Unknown part ${unknown}: use ${PARTS.join(" or ")}`);
const parts = chosen.length === 0 ? PARTS : chosen;
try {
  await build({ entryPoints: [join(root, "test/e2e/suite.ts")], outfile: join(root, "dist-test/suite.cjs"), bundle: true, platform: "node", format: "cjs", external: ["vscode"], logLevel: "error" });
  execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { cwd: root, stdio: "inherit" });
  const vscodeExecutablePath = await downloadAndUnzipVSCode();
  const results = [];
  for (const together of [...parts.filter((p) => p === "editor").map((p) => [p]), parts.filter((p) => p !== "editor")]) {
    const ended = await Promise.allSettled(together.map((part) => runPart(part, vscodeExecutablePath)));
    ended.forEach((result, i) => results.push(`e2e ${together[i]}: ${result.status === "fulfilled" ? "passed" : `FAILED (${result.reason})`}`));
    if (ended.some((result) => result.status === "rejected")) process.exitCode = 1;
  }
  console.log(results.join("\n"));
} finally {
  rmSync(join(root, "dist-test"), { recursive: true, force: true });
}
