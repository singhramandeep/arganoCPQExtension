// The Configuration Attributes page: what a script of one product can use, by level and array set. It only shows the saved
// file; the options of a menu are read from CPQ after a click.

import { productLevelOf } from "../../shared/script-types.ts";
import type { ConfigAttributesFile, ProductAttributes, UsableAttribute, UsableAttributes } from "../../shared/config-attributes.ts";
import { attributeCounts, isMenu, productNamesIn } from "../../shared/config-attributes.ts";
import { productPathTitle, withVariableName } from "../../shared/cpq-names.ts";
import { counted } from "../../shared/counted.ts";
import { setupStepTitle } from "../../shared/environment-setup.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import { HELP } from "../../shared/guides.ts";
import { escapeHtml, lead, note, page, part, table } from "./html.ts";

export interface ConfigAttributesPageInput {
  place: EnvironmentPlace;
  file: ConfigAttributesFile;
  path: readonly string[];
  usable: UsableAttributes;
  nonce: string;
  cspSource: string;
}

const COLUMNS = ["Label", "Variable name", "Type", "Shown as", "Required", "Status", "Used in", "Options"];

function rowHtml({ attribute, product, uses }: UsableAttribute): string {
  const options = isMenu(attribute) ? `<button type="button" data-options="${escapeHtml(attribute.variableName)}" data-product="${escapeHtml(JSON.stringify(product.path))}">Show Options</button>` : "";
  const cells = [escapeHtml(attribute.label), `<code>${escapeHtml(attribute.variableName)}</code>`, escapeHtml(`${attribute.type}${attribute.isArray ? "[]" : ""}`), escapeHtml(attribute.displayType), attribute.required ? "Yes" : "", escapeHtml(attribute.status), uses === undefined ? "" : String(uses), options];
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
}

function levelHtml(product: ProductAttributes, entries: readonly UsableAttribute[]): string {
  const level = productLevelOf(product.path.length) ?? "Model";
  const group = (title: string, rows: readonly UsableAttribute[]): string => (rows.length === 0 ? "" : `<div data-group>${title === "" ? "" : `<h3>${escapeHtml(title)}</h3>`}${table(COLUMNS, rows.map(rowHtml))}</div>`);
  const sets = product.arraySets.map((set) => group(`Array set: ${set.label} (${set.variableName})`, entries.filter((e) => e.attribute.arraySet === set.variableName)));
  const incomplete = product.isComplete ? "" : note("<p>CPQ did not answer every request for this product, so this list can be incomplete.</p>", "warning");
  return part(product.path.length === 0 ? level : `${level}: ${withVariableName(product.label, product.path[product.path.length - 1])}`, `${incomplete}${group("", entries.filter((e) => e.attribute.arraySet === null))}${sets.join("")}`);
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const search = document.getElementById('search');
function filter() {
  const words = search.value.toLowerCase().split(' ').filter(Boolean);
  vscode.setState({ search: search.value });
  let shown = 0;
  for (const group of document.querySelectorAll('[data-group]')) {
    let inGroup = 0;
    for (const row of group.querySelectorAll('tbody tr')) {
      row.hidden = !words.every((word) => row.textContent.toLowerCase().includes(word));
      if (!row.hidden) inGroup++;
    }
    group.hidden = inGroup === 0;
    shown += inGroup;
  }
  document.getElementById('shown').textContent = shown + ' of ' + document.querySelectorAll('[data-group] tbody tr').length + ' shown.';
}
search.addEventListener('input', filter);
document.getElementById('product').addEventListener('change', (e) => vscode.postMessage({ type: 'product', path: JSON.parse(e.target.value) }));
document.addEventListener('click', (e) => {
  const { options, product } = e.target.dataset;
  if (options === undefined) return;
  e.target.disabled = true;
  vscode.postMessage({ type: 'options', name: options, path: JSON.parse(product) });
});
window.addEventListener('message', ({ data }) => {
  if (data.type !== 'options') return;
  const button = [...document.querySelectorAll('[data-options]')].find((b) => b.dataset.options === data.name && b.dataset.product === JSON.stringify(data.path));
  if (!button) return;
  if (data.html === null) button.disabled = false;
  else button.closest('td').innerHTML = data.html;
});
search.value = (vscode.getState() || {}).search || '';
filter();
`;

/** The options of one menu, for its cell. */
export function menuOptionsHtml(items: readonly { displayValue: string; value: string }[]): string {
  if (items.length === 0) return "No options";
  return `<ul>${items.map(({ displayValue, value }) => `<li><code>${escapeHtml(value)}</code>${displayValue === "" || displayValue === value ? "" : ` ${escapeHtml(displayValue)}`}</li>`).join("")}</ul>`;
}

export function configAttributesHtml(input: ConfigAttributesPageInput): string {
  const { file, path, usable } = input;
  const products = file.products.some((p) => p.path.length === 0) ? file.products : [{ path: [] as string[] }, ...file.products];
  const names = productNamesIn(file);
  const options = products.map((p) => `<option value="${escapeHtml(JSON.stringify(p.path))}"${JSON.stringify(p.path) === JSON.stringify(path) ? " selected" : ""}>${escapeHtml(productPathTitle(p.path, names))}</option>`).join("");
  const byProduct = new Map<string, { product: ProductAttributes; entries: UsableAttribute[] }>();
  // A product that CPQ did not answer for has no attributes, but its note must show.
  for (const product of file.products) if (!product.isComplete && product.path.length > 0 && product.path.every((name, i) => name === path[i])) byProduct.set(JSON.stringify(product.path), { product, entries: [] });
  for (const entry of usable.attributes) {
    const key = JSON.stringify(entry.product.path);
    const known = byProduct.get(key) ?? { product: entry.product, entries: [] };
    known.entries.push(entry);
    byProduct.set(key, known);
  }
  // Its own attributes first, then level by level up.
  const levels = [...byProduct.values()].sort((a, b) => b.product.path.length - a.product.path.length);
  const { own } = attributeCounts(file, path);
  const isCounted = usable.attributes.some((e) => e.uses !== undefined);
  const notes = [
    file.isAllProductsKnown ? "" : note("<p>CPQ did not give a complete list of the attributes of All Products, so some can be missing here.</p>"),
    isCounted || usable.attributes.length === 0 ? "" : note(`<p>Nothing is known about use yet. Run <b>${setupStepTitle("getAllCode")}</b> and then <b>${setupStepTitle("analyzeCode")}</b> to see the most used attributes first.</p>`),
    usable.attributes.length === 0 ? note("<p>This product has no attributes.</p>") : own === 0 && path.length > 0 ? note("<p>CPQ has no attributes of its own for this product. These come from the levels above it.</p>") : "",
  ].join("");
  const about = path.length === 0 ? "A rule for all products. The attributes of the families are suggestions." : "What a script of this product can use: its own attributes and those of every level above it.";
  const body = `${lead(`<p>${about}</p>`)}
<label for="product">Product</label><select id="product">${options}</select>
<label for="search">Search</label><input id="search" type="text" placeholder="Label, name or type">
<p id="shown" class="soft">${counted(usable.attributes.length, "attribute")}</p>${notes}${levels.map((l) => levelHtml(l.product, l.entries)).join("")}`;
  return page({ help: HELP.configAttributes, title: "Configuration Attributes", band: { title: "Configuration attributes", place: input.place }, body, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource, wide: true });
}
