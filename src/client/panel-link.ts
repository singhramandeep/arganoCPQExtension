// How other parts of the extension reach the Script panel, without knowing it: the panel knows them.

import type * as vscode from "vscode";
import type { PanelTab } from "../shared/script-options.ts";

export interface PanelLink {
  /** Opens the panel for the script, on this tab. */
  open: (uri: vscode.Uri, tab: PanelTab) => Promise<void>;
  /** Something for this tab is ready. Shows it when the user waits for it there; otherwise marks the tab and tells the user, with Show. */
  ready: (uri: vscode.Uri, tab: PanelTab, message: string) => Promise<void>;
}

let link: PanelLink | undefined;

export function connectPanel(panel: PanelLink): void {
  link = panel;
}

export const openPanelTab = async (uri: vscode.Uri, tab: PanelTab): Promise<void> => link?.open(uri, tab);
export const panelTabReady = async (uri: vscode.Uri, tab: PanelTab, message: string): Promise<void> => link?.ready(uri, tab, message);
