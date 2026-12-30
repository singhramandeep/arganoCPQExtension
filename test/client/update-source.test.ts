// The calls to GitHub, answered by a server on this computer. It gets the real address in a header of its own.
import "../helpers/vscode-stub.ts";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingHttpHeaders, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { githubReleases } from "../../src/client/update-source.ts";

const REPO = "https://github.com/singhramandeep/arganoCPQExtension";
const FILE = `${REPO}/releases/download/v0.1.127/argano-oracle-cpq-bml-0.1.127.vsix`;
const API = "https://api.github.com/repos/singhramandeep/arganoCPQExtension/releases/tags/v0.1.127";
const HEX = "a".repeat(64);

type Answer = (response: ServerResponse) => void;
let answers: Record<string, Answer> = {};
let asked: { url: string; headers: IncomingHttpHeaders }[] = [];
const server = createServer((request, response) => {
  const url = String(request.headers["x-real-address"]);
  asked.push({ url, headers: request.headers });
  (answers[url] ?? ((r) => r.writeHead(404).end()))(response);
});
let base = "";
before(async () => {
  await once(server.listen(0, "127.0.0.1"), "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  answers = {};
  asked = [];
});

const source = githubReleases((url, init) => fetch(base, { ...init, headers: { ...(init.headers as Record<string, string>), "x-real-address": url } }));
const live = (): AbortSignal => new AbortController().signal;
const redirect = (location: string): Answer => (r) => r.writeHead(302, { location, "set-cookie": "track=1" }).end();
const body = (text: string, status = 200, headers = {}): Answer => (r) => r.writeHead(status, headers).end(text);

test("the check calls one address, and sends no version, cookie or token", async () => {
  answers[`${REPO}/releases/latest`] = redirect(`${REPO}/releases/tag/v0.1.127`);
  assert.equal(await source.newestVersion(), "0.1.127");
  assert.equal(await source.newestVersion(), "0.1.127");
  assert.deepEqual(asked.map((a) => a.url), [`${REPO}/releases/latest`, `${REPO}/releases/latest`]);
  for (const { headers } of asked) {
    assert.equal(headers["user-agent"], "oracle-cpq-bml-workbench");
    assert.deepEqual(Object.keys(headers).filter((name) => /cookie|authorization|referer|origin/.test(name)), []);
    delete headers["x-real-address"];
    delete headers.host;
    assert.doesNotMatch(JSON.stringify(headers), /0\.1\.\d+|acme/i);
  }
});

test("a check fails with a reason when GitHub names no release of this extension", async () => {
  await assert.rejects(source.newestVersion(), /status 404/);
  answers[`${REPO}/releases/latest`] = redirect("https://example.com/v0.1.127");
  await assert.rejects(source.newestVersion(), /did not name a release/);
  answers[`${REPO}/releases/latest`] = body("<html>");
  await assert.rejects(source.newestVersion(), /status 200/);
});

test("no connection gives a sentence, not 'fetch failed'", async () => {
  const offline = githubReleases(() => Promise.reject(new TypeError("fetch failed", { cause: Object.assign(new Error("x"), { code: "ENOTFOUND" }) })));
  await assert.rejects(offline.newestVersion(), { message: "GitHub could not be reached (ENOTFOUND)" });
});

test("the checksum comes from the API, which can refuse when it was asked too often", async () => {
  answers[API] = body(JSON.stringify({ assets: [{ name: "argano-oracle-cpq-bml-0.1.127.vsix", digest: `sha256:${HEX}` }] }));
  assert.equal(await source.checksumOf("0.1.127", live()), HEX);
  answers[API] = body("not json");
  assert.equal(await source.checksumOf("0.1.127", live()), null);
  answers[API] = body("{}", 403, { "x-ratelimit-remaining": "0" });
  await assert.rejects(source.checksumOf("0.1.127", live()), /no more requests from your network/);
  answers[API] = body("{}", 403);
  await assert.rejects(source.checksumOf("0.1.127", live()), /status 403/);
  answers[API] = body("x".repeat(1024 * 1024 + 1));
  await assert.rejects(source.checksumOf("0.1.127", live()), /GitHub response exceeds/);
});

test("the download follows GitHub to its own file server, and nowhere else", async () => {
  const assets = "https://release-assets.githubusercontent.com/file?sig=1";
  answers[FILE] = redirect(assets);
  answers[assets] = body("the file");
  assert.equal(new TextDecoder().decode(await source.download("0.1.127", live())), "the file");
  assert.deepEqual(asked.map((a) => a.url), [FILE, assets]);
  assert.equal(asked[1].headers.cookie, undefined);

  for (const elsewhere of ["https://example.com/file", "http://github.com/file", ""]) {
    asked = [];
    answers[FILE] = redirect(elsewhere);
    await assert.rejects(source.download("0.1.127", live()), elsewhere === "" ? /too often/ : /not its own/);
    assert.ok(asked.every((a) => a.url === FILE), elsewhere);
  }
});

test("a time limit says what took too long", async (t) => {
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort(new DOMException("x", "TimeoutError")));
  await assert.rejects(source.newestVersion(), /did not answer within 15 seconds/);
  await assert.rejects(source.download("0.1.127", live()), /the download took longer than 5 minutes/);
});

test("a cancelled download stops at once", async () => {
  const cancel = new AbortController();
  answers[FILE] = (r) => {
    r.writeHead(200).write("half");
    cancel.abort();
  };
  await assert.rejects(source.download("0.1.127", cancel.signal), { name: "AbortError" });
});
