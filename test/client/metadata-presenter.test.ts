import { test } from "node:test";
import assert from "node:assert/strict";
import { MetadataFormPresenter } from "../../src/client/webviews/metadata-presenter.ts";
import type { MetadataFormUpdate } from "../../src/client/webviews/metadata-presenter.ts";

function fakeWebview(): { html: string; posted: unknown[]; postMessage(message: unknown): Promise<boolean> } {
  return {
    html: "",
    posted: [],
    postMessage(message: unknown) {
      this.posted.push(message);
      return Promise.resolve(true);
    },
  };
}

const update = (name: string): MetadataFormUpdate => ({ type: "update", lists: `<ul>${name}</ul>`, link: "", fields: { name, description: "", returnType: "String", parameters: [] } });

test("a form already on the page is updated in place, so focus and typing survive the form's own saves", async () => {
  const webview = fakeWebview();
  const presenter = new MetadataFormPresenter();
  await presenter.present(webview, "a.bml", { html: "<form a1>", update: update("a1") });
  await presenter.present(webview, "a.bml", { html: "<form a2>", update: update("a2") });
  assert.equal(webview.html, "<form a1>");
  assert.deepEqual(webview.posted, [update("a2")]);
});

test("the page is replaced for another script, and after a page that is not the form", async () => {
  const webview = fakeWebview();
  const presenter = new MetadataFormPresenter();
  await presenter.present(webview, "a.bml", { html: "<form a>", update: update("a") });
  await presenter.present(webview, "b.bml", { html: "<form b>", update: update("b") });
  assert.equal(webview.html, "<form b>");
  await presenter.present(webview, "b.bml", { html: "<generate b>" });
  assert.equal(webview.html, "<generate b>");
  await presenter.present(webview, "b.bml", { html: "<form b2>", update: update("b2") });
  assert.equal(webview.html, "<form b2>");
  assert.deepEqual(webview.posted, []);
});
