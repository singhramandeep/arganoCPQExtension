// The Compare Libraries page: why the number of downloaded libraries and the number in All Code differ, with the names.

import { counted } from "../../shared/counted.ts";
import type { EnvironmentPlace } from "../../shared/environments.ts";
import type { LibraryState } from "../../shared/library-match.ts";
import { HELP } from "../../shared/guides.ts";
import { escapeHtml, lead, note, page, part, table } from "./html.ts";

export interface ComparedLibrary {
  state: LibraryState;
  cpqName: string;
  /** Null for a library that only All Code has, because All Code does not know it. */
  variableName: string | null;
  /** Script status in words; empty when there is no downloaded library. */
  status: string;
  /** When it was changed in CPQ, as CPQ sent it to All Code. */
  modified: string;
}

export interface ComparedPlace {
  /** "Util Libraries", or the commerce process. */
  title: string;
  libraries: readonly ComparedLibrary[];
}

export interface CompareLibrariesInput {
  place: EnvironmentPlace;
  places: readonly ComparedPlace[];
  /** CPQ names of the processes whose libraries of All Code are not in the numbers. */
  unknownProcesses: readonly string[];
  /** When each download was made, in words. */
  downloaded: string;
  gotAllCode: string;
  nonce: string;
  cspSource: string;
}

/** In the order of the page: what needs attention first. */
const STATES: readonly { state: LibraryState; title: string; about: string }[] = [
  { state: "onlyAllCode", title: "Only in All Code", about: "The download does not have these. If All Code hid its libraries, you would not see them anywhere." },
  { state: "onlyLocal", title: "Only on this computer", about: "All Code does not have these. The status shows whether a library was saved or deployed from this computer." },
  { state: "different", title: "Different code", about: "Both have the library, but not with the same code: it was changed here, or on the CPQ server after one of the downloads." },
  { state: "notCertain", title: "Not certain", about: "Several libraries have the same CPQ name and their code differs, so they cannot be paired." },
  { state: "same", title: "The same", about: "" },
];

const SCRIPT = `
const vscode = acquireVsCodeApi();
document.addEventListener('click', (event) => {
  const { open, compare } = event.target.closest('button')?.dataset ?? {};
  if (open) vscode.postMessage({ type: 'open', key: open });
  if (compare) vscode.postMessage({ type: 'compare', key: compare });
});
`;

const countOf = ({ libraries }: ComparedPlace, ...states: LibraryState[]): number => libraries.filter((l) => states.includes(l.state)).length;
const isLocal = (l: ComparedLibrary): boolean => l.variableName !== null;
const isInAllCode = (l: ComparedLibrary): boolean => l.state === "same" || l.state === "different" || l.variableName === null;

function summary(places: readonly ComparedPlace[]): string {
  const rows = places.map((place) => {
    const numbers = [
      place.libraries.filter(isLocal).length,
      place.libraries.filter(isInAllCode).length,
      countOf(place, "same"),
      countOf(place, "different"),
      countOf(place, "onlyLocal"),
      countOf(place, "onlyAllCode"),
      countOf(place, "notCertain"),
    ];
    return `<tr><td>${escapeHtml(place.title)}</td>${numbers.map((n) => `<td>${n}</td>`).join("")}</tr>`;
  });
  return table(["Libraries", "On this computer", "In All Code", "The same", "Different code", "Only on this computer", "Only in All Code", "Not certain"], rows);
}

function libraryRow(place: ComparedPlace, library: ComparedLibrary, key: string): string {
  const { cpqName, variableName, status, modified, state } = library;
  const button = (action: "open" | "compare", label: string): string => `<button type="button" data-${action}="${key}" aria-label="${escapeHtml(`${label} ${cpqName}`)}">${label}</button>`;
  const name = variableName === null ? "" : `<code>${escapeHtml(variableName)}</code>`;
  const cells = [escapeHtml(cpqName), name, escapeHtml(place.title), escapeHtml(status), escapeHtml(modified), `<div class="bar">${button("open", "Open")}${state === "different" ? button("compare", "Compare") : ""}</div>`];
  return `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`;
}

export function compareLibrariesHtml({ place, places, unknownProcesses, downloaded, gotAllCode, nonce, cspSource }: CompareLibrariesInput): string {
  const groups = STATES.map(({ state, title, about }) => {
    const rows = places.flatMap((one, p) => one.libraries.flatMap((library, l) => (library.state === state ? [libraryRow(one, library, `${p}/${l}`)] : [])));
    if (rows.length === 0) return "";
    const list = table(["CPQ name", "Variable name", "Libraries", "Status", "Modified in CPQ", ""], rows);
    const body = state === "same" ? `<details><summary>Show ${counted(rows.length, "library", "libraries")}</summary>${list}</details>` : `<p class="soft">${about}</p>${list}`;
    return part(`${title} (${rows.length})`, body);
  });
  // Without this, all their downloaded libraries look as if All Code did not have them.
  const unknown = unknownProcesses.length === 0 ? "" : note(`<strong>The variable name of ${escapeHtml(unknownProcesses.join(", "))} is not known, so its libraries in All Code are not compared.</strong> Get All Code again to read the names.`, "warning");
  const isEqual = unknown === "" && places.every((one) => one.libraries.every((l) => l.state === "same"));
  const result = isEqual ? note("<strong>Every library is in both, with the same code.</strong>", "ok") : "";
  const about = `<p>Compares the downloaded libraries with those of All Code, by CPQ name. It reads only files on this computer and changes nothing.</p>
<p class="soft">Code downloaded: ${escapeHtml(downloaded)}. All Code: ${escapeHtml(gotAllCode)}. If one is older, get both again before you trust a difference.</p>`;
  return page({ help: HELP.compareLibraries, band: { title: "Compare Libraries", place }, body: `${lead(about)}${unknown}${result}${part("Counts", summary(places))}${groups.join("")}`, script: SCRIPT, nonce, cspSource });
}
