// The guide page: the contents of all guides on the left, one page or the start page on the right.

import { Marked } from "marked";
import { guideFooter, guideLink, headingsOf, neighbours, slug } from "../../shared/guides.ts";
import type { GuideHit, GuideInfo, GuidePage } from "../../shared/guides.ts";
import { escapeHtml, lead, page, part } from "./html.ts";

export interface GuideHtmlInput {
  guides: readonly GuideInfo[];
  pages: readonly GuidePage[];
  /** The page to show; the start page when it does not exist. */
  ref: string;
  /** The heading to scroll to. */
  anchor: string;
  canGoBack: boolean;
  /** The folder of the pictures, as an address for the page. */
  images: string;
  /** Commands that can start from here, by the way the guides write them: `BML: <title>`. */
  commands: ReadonlyMap<string, string>;
  nonce: string;
  cspSource: string;
}

const HOME_TITLE = "Oracle CPQ BML Workbench guides";

const linkTo = (ref: string, html: string, anchor = ""): string => `<a href="#" data-ref="${escapeHtml(ref)}" data-anchor="${escapeHtml(anchor)}">${html}</a>`;
const link = (ref: string, label: string, anchor = ""): string => linkTo(ref, escapeHtml(label), anchor);

/** Markdown of our own files as HTML. HTML in a page is left out, and a link that leads nowhere becomes text. */
export function guideMarkdown(markdown: string, from: string, images: string, commands: ReadonlyMap<string, string>): string {
  const marked = new Marked({
    renderer: {
      html: () => "",
      heading({ tokens, depth, text }) {
        return `<h${depth} id="${escapeHtml(slug(text))}">${this.parser.parseInline(tokens)}</h${depth}>`;
      },
      link({ href, tokens }) {
        const label = this.parser.parseInline(tokens);
        if (href.startsWith("https://")) return `<a href="${escapeHtml(href)}">${label}</a>`;
        const target = guideLink(href, from);
        return target === null ? label : linkTo(target.ref, label, target.anchor);
      },
      image: ({ href, text }) => `<img src="${escapeHtml(`${images}/${href.split("/").at(-1) ?? ""}`)}" alt="${escapeHtml(text)}">`,
      strong({ tokens, text }) {
        const command = commands.get(text);
        const label = this.parser.parseInline(tokens);
        return command === undefined ? `<strong>${label}</strong>` : `<a href="#" data-command="${escapeHtml(command)}"><strong>${label}</strong></a>`;
      },
      table({ header, rows }) {
        const cells = (tag: "th" | "td", row: typeof header): string => `<tr>${row.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join("")}</tr>`;
        return `<div class="scroll"><table><thead>${cells("th", header)}</thead><tbody>${rows.map((row) => cells("td", row)).join("")}</tbody></table></div>`;
      },
    },
  });
  return marked.parse(markdown, { async: false });
}

/** The commands a page names that can start from here, each once and in the order of the page. */
function runButtons(text: string, commands: ReadonlyMap<string, string>): string {
  const named = [...new Set([...text.matchAll(/\*\*(BML: [^*]+)\*\*/g)].map((m) => m[1]))].filter((title) => commands.has(title) && commands.get(title) !== "argano.bml.openUserGuide");
  return named.slice(0, 3).map((title) => `<button type="button" data-command="${escapeHtml(commands.get(title) ?? "")}">${escapeHtml(title.replace("BML: ", ""))}</button>`).join("");
}

function contentsHtml(input: GuideHtmlInput, shown: GuidePage | undefined): string {
  const titles = new Map(input.pages.map((p) => [p.ref, p.title]));
  const entry = (ref: string): string => {
    if (ref !== shown?.ref) return `<li>${link(ref, titles.get(ref) ?? ref)}</li>`;
    const headings = headingsOf(shown.text).map(({ title, id }) => `<li><a href="#${escapeHtml(id)}">${escapeHtml(title)}</a></li>`);
    return `<li><strong aria-current="page">${escapeHtml(shown.title)}</strong>${headings.length === 0 ? "" : `<ul>${headings.join("")}</ul>`}</li>`;
  };
  return input.guides
    .map((guide) => {
      const sections = guide.sections.map((section) => `<h3>${escapeHtml(section.title)}</h3><ul>${section.pages.map((name) => entry(`${guide.id}/${name}`)).join("")}</ul>`);
      return `<details${shown === undefined || shown.guide !== guide.title ? "" : " open"}><summary><strong>${escapeHtml(guide.title)}</strong></summary>${sections.join("")}</details>`;
    })
    .join("");
}

export function hitsHtml(hits: readonly GuideHit[]): string {
  if (hits.length === 0) return `<p>No page has all of these words.</p>`;
  return `<ul>${hits.map(({ page: { ref, title, guide }, line }) => `<li>${link(ref, title)} <span class="soft">${escapeHtml(guide)}</span><br>${escapeHtml(line)}</li>`).join("")}</ul>`;
}

function homeBody({ guides, pages }: GuideHtmlInput): string {
  const titles = new Map(pages.map((p) => [p.ref, p.title]));
  return guides
    .map((guide) => {
      const rows = guide.sections.map((section) => `<dt>${escapeHtml(section.title)}</dt><dd>${section.pages.map((name) => link(`${guide.id}/${name}`, titles.get(`${guide.id}/${name}`) ?? name)).join(" · ")}</dd>`);
      return part(guide.title, `<p>${escapeHtml(guide.summary)}</p><dl class="facts">${rows.join("")}</dl>`);
    })
    .join("");
}

function pageBody(input: GuideHtmlInput, shown: GuidePage): string {
  const { previous, next } = neighbours(input.pages, shown.ref);
  const buttons = runButtons(shown.text, input.commands);
  const text = guideMarkdown(shown.text.replace(/^#\s+.+$/m, ""), shown.ref, input.images, input.commands);
  const turn = (label: string, to: GuidePage | undefined): string => (to === undefined ? "<span></span>" : `<span>${label}: ${link(to.ref, to.title)}</span>`);
  return `${buttons === "" ? "" : lead(`<span class="soft">Start from here</span>`, buttons)}${text}${guideMarkdown(guideFooter(input.guides), shown.ref, input.images, input.commands)}<nav class="head part" aria-label="Pages">${turn("Previous", previous)}${turn("Next", next)}</nav>`;
}

const SCRIPT = `
const vscode = acquireVsCodeApi();
const find = document.getElementById('find');
const contents = document.getElementById('contents');
const found = document.getElementById('found');
const contentsBox = document.getElementById('contents-box');
if (window.innerWidth < 800) contentsBox.open = false;
document.addEventListener('click', (e) => {
  const target = e.target.closest('[data-ref], [data-command], [data-back]');
  if (!target) return;
  e.preventDefault();
  const { ref, anchor, command } = target.dataset;
  if (command) vscode.postMessage({ type: 'command', command });
  else if ('back' in target.dataset) vscode.postMessage({ type: 'back' });
  else vscode.postMessage({ type: 'page', ref, anchor });
});
find.addEventListener('input', () => {
  contents.hidden = find.value.trim() !== '';
  found.hidden = !contents.hidden;
  if (!found.hidden) vscode.postMessage({ type: 'search', text: find.value });
});
window.addEventListener('message', (e) => {
  if (e.data.type === 'found' && e.data.text === find.value) found.innerHTML = e.data.html;
});
const wanted = document.getElementById(document.querySelector('article').dataset.scrollTo);
if (wanted) wanted.scrollIntoView();
else window.scrollTo(0, 0);
`;

export function guideHtml(input: GuideHtmlInput): { title: string; html: string } {
  const shown = input.pages.find((p) => p.ref === input.ref);
  const title = shown?.title ?? HOME_TITLE;
  const controls = `${input.canGoBack ? `<button type="button" data-back>Back</button>` : ""}${shown === undefined ? "" : `<button type="button" data-ref="" data-anchor="">All guides</button>`}`;
  const body = `<div class="guide"><nav aria-label="Guides"><details id="contents-box" open><summary>Contents and search</summary>
<input id="find" type="search" placeholder="Search the guides" aria-label="Search the guides">
<div id="found" aria-live="polite" hidden></div><div id="contents">${contentsHtml(input, shown)}</div></details></nav>
<article data-scroll-to="${escapeHtml(input.anchor)}">${shown === undefined ? homeBody(input) : pageBody(input, shown)}</article></div>`;
  const note = shown === undefined ? "How to install, find, use and look up everything in the extension." : `${shown.guide} / ${shown.section}`;
  return { title, html: page({ help: null, band: { title, note, controls }, body, wide: true, hasImages: true, script: SCRIPT, nonce: input.nonce, cspSource: input.cspSource }) };
}
