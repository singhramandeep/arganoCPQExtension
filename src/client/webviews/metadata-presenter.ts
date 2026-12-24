// Puts a metadata view on a webview. Setting `html` reloads the page and loses focus and typing, so a form already shown is updated in place.

import type { FormFields } from "../../shared/meta-panel-model.ts";

export interface MetadataFormUpdate {
  type: "update";
  /** Replaces the page's `#lists` container. */
  lists: string;
  /** Replaces the page's `#server-link` container. */
  link: string;
  /** Applied to the fields the user is not editing. */
  fields: FormFields;
}

export interface MetadataView {
  html: string;
  /** Present only when the view is the form. */
  update?: MetadataFormUpdate;
}

interface WebviewLike {
  html: string;
  postMessage(message: unknown): PromiseLike<boolean>;
}

export class MetadataFormPresenter {
  private formShownFor: string | undefined;

  async present(webview: WebviewLike, codePath: string, view: MetadataView): Promise<void> {
    if (view.update !== undefined && this.formShownFor === codePath) {
      await webview.postMessage(view.update);
      return;
    }
    webview.html = view.html;
    this.formShownFor = view.update === undefined ? undefined : codePath;
  }
}
