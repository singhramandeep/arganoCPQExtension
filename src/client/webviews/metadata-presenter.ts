// Puts a metadata view on a webview. Setting `html` reloads the page and loses focus and typing, so a form already shown is updated in place.

import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { FormFields } from "../../shared/meta-panel-model.ts";

export interface MetadataFormUpdate {
  type: "update";
  /** The details of a copy in the Open Workspace, above the form; empty for a library. */
  details: string;
  /** Replaces the page's `#lists` container. */
  lists: string;
  /** Replaces the page's `#server-link` container. The Script panel has none. */
  link?: string;
  /** Replaces the page's `#checks` container. The Script panel has none. */
  checks?: string;
  /** Applied to the fields the user is not editing. */
  fields: FormFields;
}

export interface MetadataView {
  html: string;
  /** The environment in the band; a change of it draws the page again. */
  place?: EnvironmentPlace | null;
  /** Present only when the view is the form. */
  update?: MetadataFormUpdate;
}

interface WebviewLike {
  html: string;
  postMessage(message: unknown): PromiseLike<boolean>;
}

/** The script a message is about: the one its page showed, which may not be the panel's current one any more. */
export function messageTarget<T>(message: unknown, shown: ReadonlyMap<string, T>, current: T | undefined): T | undefined {
  const script = typeof message === "object" && message !== null && "script" in message ? message.script : undefined;
  return (typeof script === "string" ? shown.get(script) : undefined) ?? current;
}

export class MetadataFormPresenter {
  private formShownFor: string | undefined;

  async present(webview: WebviewLike, codePath: string, view: MetadataView): Promise<void> {
    const form = JSON.stringify([codePath, view.place ?? null]);
    if (view.update !== undefined && this.formShownFor === form) {
      await webview.postMessage(view.update);
      return;
    }
    webview.html = view.html;
    this.formShownFor = view.update === undefined ? undefined : form;
  }
}
