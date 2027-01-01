// Starts the access console for a super admin: builds it and serves it on this computer only. `npm run console`.

import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { SERVICE_ADDRESS } from "../src/shared/service-address.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const PORT = 4178;
const PREFIX = "argano.bml.";

/** `connect` are the places that the page may call. */
const policyOf = (connect) =>
  `default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; connect-src ${connect}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;

export async function startConsole({ port = PORT } = {}) {
  const { commands } = JSON.parse(readFileSync(`${root}package.json`, "utf8")).contributes;
  const titles = Object.fromEntries(commands.map(({ command, title }) => [command.slice(PREFIX.length), title]));
  const { outputFiles } = await build({
    entryPoints: [`${root}console/src/main.ts`], bundle: true, write: false, format: "iife", platform: "browser", target: "es2022", legalComments: "none",
    define: { ACTION_TITLES: JSON.stringify(titles) },
  });
  const files = {
    "/": ["text/html", readFileSync(`${root}console/index.html`)],
    "/style.css": ["text/css", readFileSync(`${root}console/src/style.css`)],
    "/main.js": ["text/javascript", outputFiles[0].contents],
  };
  const policy = policyOf(SERVICE_ADDRESS === null ? "https: http://127.0.0.1:* http://localhost:*" : new URL(SERVICE_ADDRESS.url).origin);
  const server = createServer((request, response) => {
    const file = files[request.url ?? ""];
    const headers = { "content-security-policy": policy, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" };
    if (file === undefined || request.method !== "GET") return void response.writeHead(404, headers).end();
    response.writeHead(200, { ...headers, "content-type": `${file[0]}; charset=utf-8` }).end(file[1]);
  });
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}/`, stop: () => server.close() };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = await startConsole().catch((error) => {
    if (error.code !== "EADDRINUSE") throw error;
    console.error(`The console runs already, or another program uses port ${PORT}. Open http://127.0.0.1:${PORT}/`);
    process.exit(1);
  });
  console.log(`The access console is open at ${url}\nPress Ctrl+C to stop it.`);
  const [program, args] = process.platform === "win32" ? ["explorer.exe", [url]] : [process.platform === "darwin" ? "open" : "xdg-open", [url]];
  execFile(program, args, () => undefined);
}
