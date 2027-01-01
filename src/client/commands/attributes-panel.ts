// "BML: Open Attributes Panel" - User Descriptions, order and Wrong marks of an environment's commerce attributes (ADR 0013).

import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { attributeRows, copyAttributeNotes, describeAttribute, markAttribute, moveAttribute } from "../../shared/attribute-notes.ts";
import type { AttributeLevel, AttributeNotes, CopiedNotes, Move } from "../../shared/attribute-notes.ts";
import type { AttributeInPanelArg } from "../../shared/features/hover-commands.ts";
import { counted } from "../../shared/counted.ts";
import { environmentLabel, placeFor } from "../../shared/environment-tags.ts";
import { commerceProcessesOf, defaultCommerceProcess } from "../../shared/environments.ts";
import type { Environment } from "../../shared/environments.ts";
import { kindWords } from "../../shared/read-only.ts";
import { isSameProcess, selectedProcessesOf } from "../../shared/selected-processes.ts";
import { onPage } from "../action-scope.ts";
import { loadAttributeNotes, updateAttributeNotes } from "../attribute-notes-store.ts";
import type { LoadedNotes, NotesScope } from "../attribute-notes-store.ts";
import { showErrorMessage, showQuickPick } from "../dialogs.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, onShownAgain } from "../files.ts";
import { attributeRowsHtml, attributesHtml, SYSTEM_LIST } from "../webviews/attributes-html.ts";
import type { AttributeSection } from "../webviews/attributes-html.ts";
import { resolveSelectedEnvironment } from "../choose-environment.ts";
import { PAGE_OPTIONS } from "../webviews/options.ts";

/** What an Explorer row, or the link in a hover, says about the list to open. */
interface AttributesNode extends Partial<AttributeInPanelArg> {
  kind?: string;
  customerName?: string;
  environmentName?: string;
}

interface Target {
  customer: string;
  environment: Environment;
  /** A process, or `SYSTEM_LIST`. */
  list: string;
}

interface Message {
  type?: unknown;
  key?: unknown;
  level?: unknown;
  name?: unknown;
  text?: unknown;
  wrong?: unknown;
  move?: unknown;
  list?: unknown;
}

const isLevel = (value: unknown): value is AttributeLevel => value === "header" || value === "line" || value === "system";
const isMove = (value: unknown): value is Move => value === "top" || value === "up" || value === "down";
const keyOf = ({ customer, environment, list }: Target): string => JSON.stringify([customer, environment.name, list]);
const textOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Null when the environment has no folder on this PC. */
function scopeOf(service: EnvironmentService, { customer, environment, list }: Target): NotesScope | null {
  const envRoot = service.environmentFolder(customer, environment.name);
  return envRoot === null ? null : { envRoot, process: list === SYSTEM_LIST ? null : list, selected: selectedProcessesOf(environment) };
}

const sectionsOf = ({ lists, notes }: LoadedNotes): AttributeSection[] => lists.map((list) => ({ level: list.level, rows: attributeRows(list, notes), counted: notes[list.level]?.uses !== undefined }));

class AttributesPanel {
  readonly panel: vscode.WebviewPanel;
  private readonly service: EnvironmentService;
  private readonly output: vscode.OutputChannel;
  private target: Target;
  /** The attribute to search for. The page does that once for each `id`, however often it is drawn, and then keeps its own search. */
  private find: { name: string; id: number } | undefined;
  private finds = 0;
  /** Every list shown so far: a change typed just before the user opened another list still belongs to the old one. */
  private readonly shown = new Map<string, Target>();

  constructor(panel: vscode.WebviewPanel, service: EnvironmentService, output: vscode.OutputChannel, target: Target) {
    this.panel = panel;
    this.service = service;
    this.output = output;
    this.target = target;
    panel.webview.onDidReceiveMessage(onPage("attributes", (message: Message) => this.handle(message)));
    onShownAgain(panel, () => this.render());
  }

  async show(target: Target, find?: string): Promise<void> {
    this.target = target;
    if (find !== undefined) this.find = { name: find, id: ++this.finds };
    await this.render();
  }

  private async render(): Promise<void> {
    const { target } = this;
    let sections: AttributeSection[] | null = null;
    let error: string | null = null;
    try {
      const loaded = await this.load(target);
      sections = loaded === null ? null : sectionsOf(loaded);
    } catch (reason) {
      log(this.output, "Could not read the attribute notes", reason);
      error = textOf(reason);
    }
    // VS Code throws when a closed page is drawn.
    if (target !== this.target || open !== this) return;
    this.shown.set(keyOf(target), target);
    this.panel.webview.html = attributesHtml({
      place: placeFor(target.customer, target.environment),
      processes: commerceProcessesOf(target.environment).map(({ processVarName: name }) => ({ name, title: this.service.processTitle(target.customer, target.environment.name, name) })),
      list: target.list,
      sections,
      key: keyOf(target),
      find: this.find,
      error,
      canCopy: this.otherEnvironments().length > 0,
      nonce: randomBytes(16).toString("hex"),
      cspSource: this.panel.webview.cspSource,
    });
  }

  private async load(target: Target): Promise<LoadedNotes | null> {
    const scope = scopeOf(this.service, target);
    return scope === null ? null : loadAttributeNotes(scope);
  }

  /** Null when there is nothing to change, because the folder or the attributes are gone. */
  private async update(target: Target, change: (loaded: LoadedNotes) => AttributeNotes): Promise<LoadedNotes | null> {
    const scope = scopeOf(this.service, target);
    return scope === null ? null : updateAttributeNotes(scope, change);
  }

  private async handle(message: Message): Promise<void> {
    const { type, level, name, move } = message;
    if (type === "list") {
      const list = [SYSTEM_LIST, ...commerceProcessesOf(this.target.environment).map((p) => p.processVarName)].find((name) => name === message.list);
      return list === undefined ? undefined : this.show({ ...this.target, list });
    }
    if (type === "setup") return vscode.commands.executeCommand("argano.bml.manageEnvironments", { customerName: this.target.customer, environmentName: this.target.environment.name });
    if (type === "copy") return this.copy();
    if (type === "refresh") return this.render();
    const target = this.shown.get(String(message.key));
    if (target === undefined || !isLevel(level) || typeof name !== "string") return;
    if (type === "describe") await this.change(target, (notes) => describeAttribute(notes, level, name, String(message.text ?? "")));
    else if (type === "mark") await this.change(target, (notes) => markAttribute(notes, level, name, message.wrong === true));
    else if (type === "move" && isMove(move)) {
      const loaded = await this.change(target, (notes, { lists }) => lists.filter((l) => l.level === level).reduce((n, list) => moveAttribute(n, list, name, move), notes));
      const section = loaded === null ? undefined : sectionsOf(loaded).find((s) => s.level === level);
      if (section !== undefined && keyOf(target) === keyOf(this.target) && open === this) await this.panel.webview.postMessage({ type: "rows", level, html: attributeRowsHtml(section), name, move });
    }
  }

  /** Saves a change. After a failure the page is drawn again, so it never shows something that is not saved. */
  private async change(target: Target, apply: (notes: AttributeNotes, loaded: LoadedNotes) => AttributeNotes): Promise<LoadedNotes | null> {
    try {
      return await this.update(target, (loaded) => apply(loaded.notes, loaded));
    } catch (error) {
      log(this.output, "Could not save the attribute notes", error);
      void showErrorMessage(`The change was not saved: ${textOf(error)}`);
      await this.render();
      return null;
    }
  }

  /** The customer's other environments that have a folder and, for a process list, the same process. */
  private otherEnvironments(): Target[] {
    const { customer, environment, list } = this.target;
    const others = this.service.customers().find((c) => c.name === customer)?.environments.filter((e) => e.name !== environment.name) ?? [];
    return others
      .filter((e) => list === SYSTEM_LIST || commerceProcessesOf(e).some((p) => isSameProcess(p.processVarName, list)))
      .map((e) => ({ customer, environment: e, list }))
      .filter((t) => scopeOf(this.service, t) !== null);
  }

  private async copy(): Promise<void> {
    const { target } = this;
    const items = this.otherEnvironments().map((from) => ({ label: environmentLabel(from.customer, from.environment), description: kindWords(from.environment), from }));
    const picked = await showQuickPick(items, { title: "Copy the attribute notes from", placeHolder: "Only what is empty here is filled" });
    if (picked === undefined) return;
    try {
      const theirs = await this.load(picked.from);
      const mine = await this.load(target);
      if (theirs === null || mine === null) return void vscode.window.showInformationMessage(`The attributes of ${picked.label} are not fetched, so there is nothing to copy.`);
      const copied = copyAttributeNotes(mine.notes, theirs.notes, mine.lists);
      const what = this.summary(copied);
      if (what === "") return void vscode.window.showInformationMessage(`${picked.label} has nothing that is still empty here.`);
      const answer = await vscode.window.showInformationMessage(`Copy ${what} from ${picked.label}?`, { modal: true, detail: "Your own User Descriptions, marks and order stay as they are." }, "Copy");
      if (answer !== "Copy") return;
      await this.update(target, ({ lists, notes }) => copyAttributeNotes(notes, theirs.notes, lists).notes);
      await this.render();
    } catch (error) {
      log(this.output, `Could not copy the attribute notes from ${picked.label}`, error);
      void showErrorMessage(`Nothing was copied: ${textOf(error)}`);
    }
  }

  private summary({ descriptions, marks, orders }: CopiedNotes): string {
    return [
      ...(descriptions > 0 ? [counted(descriptions, "User Description")] : []),
      ...(marks > 0 ? [counted(marks, "Wrong mark")] : []),
      ...(orders > 0 ? [`the order of ${counted(orders, "list")}`] : []),
    ].join(", ");
  }
}

let open: AttributesPanel | undefined;

export async function openAttributesPanel(service: EnvironmentService, output: vscode.OutputChannel, node?: AttributesNode): Promise<void> {
  const fromNode = node?.customerName !== undefined && node.environmentName !== undefined ? service.findEnvironment(node.customerName, node.environmentName) : null;
  const selected = fromNode ?? (await resolveSelectedEnvironment(service, output, node?.scriptPath === undefined ? undefined : { scriptPath: node.scriptPath }));
  if (selected === null) return;
  const list = node?.kind === "attributeSystem" || node?.scope === "systemAttributes" ? SYSTEM_LIST : (node?.processVarName ?? defaultCommerceProcess(selected.environment).processVarName);
  if (open === undefined) {
    const panel = vscode.window.createWebviewPanel("argano.bml.attributes", "Attributes", vscode.ViewColumn.Active, PAGE_OPTIONS);
    panel.onDidDispose(() => {
      open = undefined;
    });
    open = new AttributesPanel(panel, service, output, { ...selected, list });
  } else open.panel.reveal();
  await open.show({ ...selected, list }, node?.name);
}

/** Shows new use counts after Analyze Code. The page first sends what is being typed, then asks to be drawn again; a hidden page is drawn when it is shown. */
export async function refreshAttributesPanel(): Promise<void> {
  await open?.panel.webview.postMessage({ type: "stale" });
}

/** Opens a file that the attribute notes write again after every change, so typing in it would be lost. */
export async function openForReading(path: string): Promise<void> {
  await vscode.commands.executeCommand("vscode.openWith", vscode.Uri.file(path), "default");
  await vscode.commands.executeCommand("workbench.action.files.setActiveEditorReadonlyInSession");
}
