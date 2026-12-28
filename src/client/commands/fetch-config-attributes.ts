// "Get Configuration Attributes" - reads the attributes and array sets of product families, lines and models into
// `metadata/configuration-attributes.json`.

import { join } from "node:path";
import * as vscode from "vscode";
import { allProductsLink, CONFIG_ATTRIBUTES_JSON, mergeAttributes, parseArraySet, parseConfigAttribute, parseConfigAttributesFile, parseProduct, withAllProducts, withoutInherited } from "../../shared/config-attributes.ts";
import type { ArraySet, ConfigAttribute, ConfigAttributesFile, Product, ProductAttributes } from "../../shared/config-attributes.ts";
import { counted } from "../../shared/counted.ts";
import { withVariableName } from "../../shared/cpq-names.ts";
import { CpqHttpError, fetchArraySetAttributes, fetchArraySets, fetchConfigAttributes, fetchLinkedConfigAttributes, fetchProducts } from "../cpq-api.ts";
import type { CpqEnvRef } from "../cpq-api.ts";
import type { EnvironmentService } from "../environment-service.ts";
import { log, readTextFile, writeTextFile } from "../files.ts";
import { withElapsed } from "../progress.ts";
import { tookText } from "../../shared/elapsed.ts";
import type { StepOptions } from "../step-lock.ts";
import { forEachRequest } from "../request-pool.ts";
import { resolvePassword, resolveSelectedEnvironment } from "./download.ts";
import type { SelectedEnvironment } from "./download.ts";
import { environmentArgument, rootFor } from "./get-all-code.ts";

/** These say something about the site or the user, not about one product, so there is no use in going on. */
const STOPS_EVERYTHING = new Set([401, 403, 407, 429, 502, 503, 504]);

const isAttribute = (a: ConfigAttribute | null): a is ConfigAttribute => a !== null;
const attributesOf = (items: readonly unknown[], arraySet: string | null = null): ConfigAttribute[] => items.map((item) => parseConfigAttribute(item, arraySet)).filter(isAttribute);
const productsFrom = (items: readonly unknown[]): Product[] => items.map(parseProduct).filter((p): p is Product => p !== null);

interface Reading {
  env: CpqEnvRef;
  password: string;
  signal: AbortSignal;
  report: (message: string) => void;
  onFailure: (what: string, error: unknown) => void;
  /** Requests without an HTTP answer, such as a time limit. */
  lost: number;
  /** False when an attribute of an array set is missing in the plain list of its product. */
  areSetsListed: boolean;
}

/** One lost answer says nothing; more of them mean that the site cannot be reached. */
const MAX_LOST = 5;

/** Null when CPQ has no answer for this one product. */
async function attempt<T>(reading: Reading, what: string, run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch (error) {
    if (reading.signal.aborted) throw error;
    if (error instanceof CpqHttpError ? STOPS_EVERYTHING.has(error.status) : ++reading.lost > MAX_LOST) throw error;
    reading.onFailure(what, error);
    return null;
  }
}

async function productsBelow(reading: Reading, parents: readonly ProductAttributes[], what: string): Promise<ProductAttributes[]> {
  const found: ProductAttributes[] = [];
  let done = 0;
  await forEachRequest(parents, reading.signal, async ({ path }) => {
    const answer = await attempt(reading, `The ${what} of ${path.join(" > ")}`, () => fetchProducts(reading.env, reading.password, path, reading.signal));
    found.push(...productsFrom(answer?.items ?? []).map((product) => emptyProduct([...path, product.variableName], product.label)));
    reading.report(`${what} ${++done}/${parents.length}`);
  });
  return found;
}

const emptyProduct = (path: string[], label: string): ProductAttributes => ({ path, label, attributes: [], arraySets: [], isComplete: true });

async function readProduct(reading: Reading, { path, label }: ProductAttributes): Promise<ProductAttributes> {
  const { env, password, signal } = reading;
  const title = path.join(" > ");
  const own = await attempt(reading, `The attributes of ${title}`, () => fetchConfigAttributes(env, password, path, false, signal));
  const sets = await attempt(reading, `The array sets of ${title}`, () => fetchArraySets(env, password, path, signal));
  const arraySets = (sets ?? []).map(parseArraySet).filter((s): s is ArraySet => s !== null);
  const inSets: ConfigAttribute[] = [];
  let isComplete = own !== null && sets !== null;
  for (const { variableName } of arraySets) {
    signal.throwIfAborted();
    const items = await attempt(reading, `The array set ${variableName} of ${title}`, () => fetchArraySetAttributes(env, password, path, variableName, signal));
    if (items === null) isComplete = false;
    inSets.push(...attributesOf(items ?? [], variableName));
  }
  const listed = new Set(attributesOf(own ?? []).map((a) => a.variableName));
  if (own !== null && inSets.some((a) => !listed.has(a.variableName))) reading.areSetsListed = false;
  return { path, label, attributes: mergeAttributes(attributesOf(own ?? []), inSets), arraySets, isComplete };
}

/** Oracle describes no list of these. A site can send a link to them, or send them with a family when asked for its parents. */
async function readAllProducts(reading: Reading, link: string | null, family: ProductAttributes): Promise<ConfigAttribute[] | null> {
  const { env, password, signal } = reading;
  const what = "The attributes of All Products";
  if (link !== null) {
    const items = await attempt(reading, what, () => fetchLinkedConfigAttributes(env, password, link, signal));
    if (items !== null && items.length > 0) return attributesOf(items);
  }
  const withParents = await attempt(reading, what, () => fetchConfigAttributes(env, password, family.path, true, signal));
  const own = new Set(family.attributes.map((a) => a.variableName));
  const more = attributesOf(withParents ?? []).filter((a) => !own.has(a.variableName));
  // Nothing more can also mean that this site does not know the question, so then they are not known.
  return more.length === 0 ? null : more;
}

/** Before Run All Steps: "last" when there is an answer of the last time, else the choice of the user, null after a cancel. */
export async function askFamilies(service: EnvironmentService, output: vscode.OutputChannel, selected: SelectedEnvironment): Promise<ReadonlySet<string> | "last" | "failed" | null> {
  const label = `${selected.customer} / ${selected.environment.name}`;
  const root = service.environmentFolder(selected.customer, selected.environment.name);
  const earlier = root === null ? null : parseConfigAttributesFile((await readTextFile(join(root, "metadata", CONFIG_ATTRIBUTES_JSON))) ?? "");
  if (earlier !== null && earlier.families.some((f) => f.isChosen)) return "last";
  const password = await resolvePassword(service, selected);
  if (password === null) return null;
  const controller = new AbortController();
  try {
    const { items } = await withElapsed({ location: vscode.ProgressLocation.Notification, title: `Reading the product families of ${label}...`, cancellable: true }, (_progress, token) => {
      token.onCancellationRequested(() => controller.abort());
      return fetchProducts(selected.environment, password, [], controller.signal);
    });
    const families = productsFrom(items);
    if (families.length > 0) return await chooseFamilies(families, earlier, label);
    log(output, `${label} has no product families, so there are no configuration attributes to read`);
    return "failed";
  } catch (error) {
    if (controller.signal.aborted) return null;
    log(output, `The product families of ${label} could not be read`, error);
    return "failed";
  }
}

/** The families of the last time, and those that are new since then. */
const lastFamilies = (families: readonly Product[], earlier: ConfigAttributesFile | null): ReadonlySet<string> => {
  const before = new Map(earlier?.families.map((f) => [f.variableName, f.isChosen]));
  return new Set(families.map((f) => f.variableName).filter((name) => before.get(name) ?? true));
};

async function chooseFamilies(families: readonly Product[], earlier: ConfigAttributesFile | null, label: string): Promise<ReadonlySet<string> | null> {
  const last = lastFamilies(families, earlier);
  const items = families.map((f) => ({ label: withVariableName(f.label, f.variableName), variableName: f.variableName, picked: last.has(f.variableName) }));
  const chosen = await vscode.window.showQuickPick(items, { canPickMany: true, title: `Configuration Attributes of ${label}`, placeHolder: "Product families to read, with their lines and models", ignoreFocusOut: true });
  return chosen === undefined || chosen.length === 0 ? null : new Set(chosen.map((item) => item.variableName));
}

async function readChosen(reading: Reading, link: string | null, families: readonly Product[]): Promise<Pick<ConfigAttributesFile, "products" | "isAllProductsKnown">> {
  const tops = families.map((f) => emptyProduct([f.variableName], f.label));
  const lines = await productsBelow(reading, tops, "Product lines");
  const models = await productsBelow(reading, lines, "Models");
  const all = [...tops, ...lines, ...models];
  const products: ProductAttributes[] = [];
  await forEachRequest(all, reading.signal, async (product) => {
    products.push(await readProduct(reading, product));
    reading.report(`Attributes ${products.length}/${all.length}: ${withVariableName(product.label, product.path[product.path.length - 1])}`);
  });
  // A cancel can end the workers between two requests; then the list is not complete.
  reading.signal.throwIfAborted();
  if (!products.some((p) => p.isComplete)) throw new Error("CPQ did not give the attributes of any product. See Output > Oracle CPQ BML Workbench.");
  const family = products.find((p) => p.path.length === 1 && p.isComplete);
  // The array sets of All Products cannot be asked for, so its list is certain only on a site that lists set members too.
  const allProducts = family === undefined ? null : await readAllProducts(reading, link, family);
  if (allProducts !== null) products.push({ ...emptyProduct([], "All Products"), attributes: allProducts });
  products.sort((a, b) => a.path.join("/").localeCompare(b.path.join("/")));
  return withAllProducts({ products: withoutInherited(products), isAllProductsKnown: allProducts !== null && reading.areSetsListed });
}

export async function fetchConfigAttributesCommand(service: EnvironmentService, output: vscode.OutputChannel, source?: unknown, options?: StepOptions): Promise<boolean> {
  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (workspace === undefined) {
    void vscode.window.showErrorMessage("Open a workspace folder first; the attributes are saved inside it.");
    return false;
  }
  const selected = await resolveSelectedEnvironment(service, output, environmentArgument(source));
  if (selected === null) return false;
  const password = await resolvePassword(service, selected);
  if (password === null) return false;
  const label = `${selected.customer} / ${selected.environment.name}`;
  const path = join(rootFor(service, workspace, selected.customer, selected.environment.name), "metadata", CONFIG_ATTRIBUTES_JSON);
  const controller = new AbortController();
  const run = <T>(title: string, read: (reading: Reading) => Promise<T>): Promise<T> =>
    Promise.resolve(
      withElapsed({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (progress, token) => {
        token.onCancellationRequested(() => {
          controller.abort();
          options?.onCancel?.();
        });
        return read({ env: selected.environment, password, signal: controller.signal, report: (message) => progress.report({ message }), onFailure, lost: 0, areSetsListed: true });
      }),
    );
  const startedAt = Date.now();
  let failures = 0;
  const onFailure = (what: string, error: unknown): void => {
    failures++;
    log(output, `${what} could not be read`, error);
  };

  try {
    const { items, first } = await run(`Reading the product families of ${label}...`, ({ env, signal }) => fetchProducts(env, password, [], signal));
    const families = productsFrom(items);
    if (families.length === 0) {
      void vscode.window.showWarningMessage(`${label} has no product families, so there are no configuration attributes to read.`);
      return false;
    }
    const earlier = parseConfigAttributesFile((await readTextFile(path)) ?? "");
    const wanted = options?.families;
    const chosen = wanted === undefined ? await chooseFamilies(families, earlier, label) : wanted === "last" ? lastFamilies(families, earlier) : wanted;
    if (chosen === null) return false;
    const added = wanted === "last" && earlier !== null ? families.filter((f) => !earlier.families.some((e) => e.variableName === f.variableName)) : [];
    const { products, isAllProductsKnown } = await run(`Getting the configuration attributes of ${label}...`, (reading) => readChosen(reading, allProductsLink(first), families.filter((f) => chosen.has(f.variableName))));
    const file: ConfigAttributesFile = { fetchedAt: new Date().toISOString(), environment: selected.environment.name, families: families.map((f) => ({ ...f, isChosen: chosen.has(f.variableName) })), isAllProductsKnown, products };
    await writeTextFile(path, `${JSON.stringify(file)}\n`);
    const total = products.reduce((sum, p) => sum + p.attributes.length, 0);
    const addedNote = added.length === 0 ? "" : `New product families, read too: ${added.map((f) => withVariableName(f.label, f.variableName)).join(", ")}.`;
    if (addedNote !== "") options?.onNote?.(addedNote);
    const notes = [addedNote, failures > 0 ? `${counted(failures, "list")} could not be read, see Output > Oracle CPQ BML Workbench.` : "", isAllProductsKnown ? "" : "The attributes of All Products are not known. They can be recognised only from three or more product families."].filter((note) => note !== "");
    const message = [`Saved ${counted(total, "configuration attribute")} of ${counted(products.length, "product")} for ${label}.`, ...notes, tookText(startedAt)].join(" ").trimEnd();
    log(output, message);
    void vscode.window.showInformationMessage(message);
    return true;
  } catch (error) {
    if (controller.signal.aborted) {
      void vscode.window.showInformationMessage("Get Configuration Attributes was cancelled. No files were changed.");
      return false;
    }
    log(output, `Get Configuration Attributes from ${label} failed`, error);
    void vscode.window.showErrorMessage(`Get Configuration Attributes failed: ${error instanceof Error ? error.message : String(error)} No files were changed.`);
    return false;
  }
}
