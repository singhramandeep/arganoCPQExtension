// "Open Configuration Attributes" - one page for each environment, with the attributes that a script of a product can use.

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { usableAttributes } from "../../shared/config-attributes.ts";
import { placeFor, placeLabel, placeTitle } from "../../shared/environment-tags.ts";
import { environmentKey } from "../../shared/environments.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { readConfigAttributes, readConfigUses } from "../config-attributes.ts";
import { fetchConfigMenuItems } from "../cpq-api.ts";
import { showErrorMessage } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log } from "../files.ts";
import { configAttributesHtml, menuOptionsHtml } from "../webviews/config-attributes-html.ts";
import { resolvePassword, resolveSelectedEnvironment } from "../choose-environment.ts";
import { environmentArgument } from "./get-all-code.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

interface Row {
  customerName?: string;
  environmentName?: string;
  /** The product: family, line and model. */
  configPath?: string[];
}

interface PageMessage {
  type?: unknown;
  path?: unknown;
  name?: unknown;
}

const isPath = (value: unknown): value is string[] => Array.isArray(value) && value.every((name) => typeof name === "string");
/** Oracle's pages name the text `displayValue` for configuration and `displayText` for commerce. */
function optionOf(raw: unknown): { displayValue: string; value: string } {
  const { displayValue, displayText, value } = (raw ?? {}) as Record<string, unknown>;
  const shown = displayValue ?? displayText ?? value ?? "";
  return { displayValue: String(shown), value: String(value ?? shown) };
}

export class ConfigAttributesPages implements vscode.Disposable {
  private readonly pages = new Map<string, { panel: vscode.WebviewPanel; show: (path?: string[]) => void }>();
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;

  constructor(service: EnvironmentService, output: vscode.OutputChannel) {
    this.service = service;
    this.output = output;
  }

  async open(row?: Row): Promise<boolean> {
    const selected = await resolveSelectedEnvironment(this.service, this.output, environmentArgument(row));
    if (selected === null) return false;
    const place: EnvironmentPlace = placeFor(selected.customer, selected.environment);
    const key = environmentKey(place.customer, place.environment);
    if (this.read(place) === null) {
      void vscode.window.showInformationMessage(`The configuration attributes of ${placeLabel(place)} are not fetched yet.`);
      return false;
    }
    const page = this.pages.get(key) ?? this.create(key, place);
    page.show(row?.configPath);
    page.panel.reveal();
    return true;
  }

  /** After a fetch or Analyze Code. */
  refresh(): void {
    for (const page of this.pages.values()) page.show();
  }

  private read(place: EnvironmentPlace): { root: string; file: NonNullable<ReturnType<typeof readConfigAttributes>> } | null {
    const root = this.service.environmentFolder(place.customer, place.environment);
    const file = root === null ? null : readConfigAttributes(root);
    return root === null || file === null ? null : { root, file };
  }

  private create(key: string, place: EnvironmentPlace): { panel: vscode.WebviewPanel; show: (path?: string[]) => void } {
    const panel = vscode.window.createWebviewPanel("argano.bml.configAttributes", `Configuration Attributes: ${placeTitle(place)}`, vscode.ViewColumn.Active, PAGE_OPTIONS);
    let current: string[] = [];
    const show = (path?: string[]): void => {
      const known = this.read(place);
      if (known === null) return;
      current = path ?? current;
      const now = this.service.placeNow(place);
      panel.title = `Configuration Attributes: ${placeTitle(now)}`;
      panel.webview.html = configAttributesHtml({ place: now, file: known.file, path: current, usable: usableAttributes(known.file, current, readConfigUses(known.root)), nonce: randomBytes(16).toString("hex"), cspSource: panel.webview.cspSource });
    };
    panel.onDidDispose(() => this.pages.delete(key));
    panel.webview.onDidReceiveMessage(async ({ type, path, name }: PageMessage) => {
      if (!isPath(path)) return;
      if (type === "product") show(path);
      if (type === "options" && typeof name === "string") await panel.webview.postMessage({ type: "options", path, name, html: await this.optionsOf(place, path, name) });
    });
    const page = { panel, show };
    this.pages.set(key, page);
    return page;
  }

  /** Null when they could not be read; the user can then try again. */
  private async optionsOf(place: EnvironmentPlace, path: string[], name: string): Promise<string | null> {
    const file = this.read(place)?.file;
    const attribute = file?.products.find((p) => JSON.stringify(p.path) === JSON.stringify(path))?.attributes.find((a) => a.variableName === name);
    const selected = this.service.findEnvironment(place.customer, place.environment);
    // CPQ has no address for All Products; every family has its attributes too.
    const source = path.length > 0 ? path : file?.products.find((p) => p.path.length === 1)?.path;
    if (attribute === undefined || source === undefined || selected === null) return null;
    const password = await resolvePassword(this.service, selected);
    if (password === null) return null;
    try {
      const items = await fetchConfigMenuItems(selected.environment, password, source, attribute);
      return menuOptionsHtml(items.map(optionOf));
    } catch (error) {
      log(this.output, `The options of ${name} could not be read`, error);
      void showErrorMessage(`The options of ${name} could not be read: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  dispose(): void {
    for (const { panel } of [...this.pages.values()]) panel.dispose();
  }
}
