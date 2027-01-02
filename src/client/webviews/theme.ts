// The look of every extension page. The only file with CSS or colours: see docs/UI-GUIDE.md.
// Colours come from the user's VS Code theme. The two fixed ones are the band: blue, and red for production.

export const THEME = `
:root {
  --band: #0467bd; --band-prod: #a1260d; --band-text: #ffffff;
  --text: var(--vscode-foreground); --soft: var(--vscode-descriptionForeground, var(--vscode-foreground));
  --back: var(--vscode-editor-background); --raised: var(--vscode-textCodeBlock-background);
  --line: var(--vscode-contrastBorder, var(--vscode-input-border, var(--vscode-panel-border)));
  --link: var(--vscode-textLink-foreground); --focus: var(--vscode-focusBorder);
  --error: var(--vscode-list-errorForeground, var(--vscode-errorForeground));
  --warning: var(--vscode-list-warningForeground, var(--vscode-editorWarning-foreground, var(--vscode-foreground)));
  --ok: var(--vscode-gitDecoration-addedResourceForeground, var(--vscode-charts-green));
  --radius: 4px;
}
* { box-sizing: border-box; min-width: 0; }
[hidden] { display: none !important; }
body { margin: 0; padding: 0; color: var(--text); background: var(--back); line-height: 1.5; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size, 13px); }
body[inert] { opacity: 0.6; }
button, input, select, textarea { font: inherit; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
main { max-width: 920px; padding: 24px; } main.wide { max-width: none; }
h1 { font-size: 20px; line-height: 1.3; font-weight: 600; margin: 0; overflow-wrap: anywhere; }
h2 { font-size: 14px; font-weight: 600; margin: 0 0 12px; }
p { margin: 0 0 8px; max-width: 72ch; }
ul, ol { margin: 0 0 8px; padding-left: 20px; } li { margin: 4px 0; max-width: 80ch; }
a { color: var(--link); text-decoration: none; } a:hover { text-decoration: underline; }
code, pre { font-family: var(--vscode-editor-font-family); color: inherit; background: none; padding: 0; }
pre { background: var(--raised); border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: var(--radius); padding: 12px; margin: 0 0 12px; overflow-x: auto; }
summary { cursor: pointer; }
.soft { color: var(--soft); } .error { color: var(--error); } .warning { color: var(--warning); }

/* Buttons: plain by default, one .primary in a section, .danger only to delete. */
button { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); border: 1px solid var(--vscode-button-border, var(--vscode-contrastBorder, transparent)); border-radius: var(--radius); padding: 4px 12px; min-height: 28px; cursor: pointer; }
button:hover:enabled { background: var(--vscode-button-secondaryHoverBackground); }
button.primary { color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
button.primary:hover:enabled { background: var(--vscode-button-hoverBackground); }
button.danger { color: var(--error); background: none; border-color: var(--error); }
button:disabled, input:disabled, select:disabled { opacity: 0.5; cursor: default; }

/* Fields */
input, select, textarea { width: 100%; min-height: 28px; padding: 4px 8px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--line); border-radius: var(--radius); }
select { color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background); }
textarea { min-height: 64px; resize: vertical; } textarea.short { min-height: 0; }
input::placeholder { color: var(--vscode-input-placeholderForeground); }
input[type="checkbox"], input[type="radio"] { width: auto; min-height: 0; margin: 0; accent-color: var(--vscode-button-background); }
input[readonly] { background: none; }
.field { display: grid; gap: 4px; align-content: start; }
.fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 16px; }
.fields.tight { grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px 12px; margin-bottom: 0; } .within { display: contents; } .whole { grid-column: 1 / -1; }
.fields.group { padding-bottom: 16px; border-bottom: 1px solid var(--line); }
.choices { display: grid; gap: 6px; max-height: 240px; overflow-y: auto; padding: 8px; margin-bottom: 12px; border: 1px solid var(--line); border-radius: var(--radius); }
.choice { display: flex; gap: 8px; align-items: center; }
.add { display: flex; gap: 8px; max-width: 420px; margin-bottom: 12px; } .add button { flex: none; }
.param { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) auto; gap: 8px; margin-bottom: 8px; }

/* Layout */
.part { padding: 24px 0; border-top: 1px solid var(--line); }
main > .part:first-child, main > div:first-child > .part:first-child, main > form:first-child > .part:first-child, .lead + .part, [role="tabpanel"] > .part:first-child { border-top: 0; padding-top: 0; }
.part.close { padding-top: 12px; margin-top: 12px; }
p + .part, .facts + .part, ul + .part { margin-top: 16px; }
.head { display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: space-between; margin-bottom: 16px; }
.head h2, .head p { margin: 0; }
.bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.bar + p { margin-top: 8px; } .between { margin: 12px 0 16px; }
/* Numbers that set a filter: several groups in a line, to leave room for the list below. */
.numbers { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 0; } .numbers > div { display: flex; gap: 8px; align-items: baseline; }
.numbers dt { color: var(--soft); white-space: nowrap; } .numbers dd { margin: 0; } .numbers .bar { gap: 4px; } .numbers .bar button { min-height: 24px; padding: 0 8px; }
.facts { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 6px 24px; margin: 0; }
.facts dt { color: var(--soft); } .facts dd { margin: 0; overflow-wrap: anywhere; }
.tag { display: inline-block; padding: 0 8px; border-radius: 10px; font-size: 12px; white-space: nowrap; color: var(--vscode-badge-foreground); background: var(--vscode-badge-background); border: 1px solid var(--vscode-contrastBorder, transparent); }
.note { background: var(--raised); border: 1px solid var(--vscode-contrastBorder, transparent); border-radius: var(--radius); padding: 12px; margin: 0 0 16px; }
.note > :last-child { margin-bottom: 0; }
.note.ok strong { color: var(--ok); } .note.warning { color: inherit; } .note.warning strong { color: var(--warning); } .note.error { color: inherit; } .note.error strong { color: var(--error); }
.scroll { overflow-x: auto; }
.swatch { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: currentColor; vertical-align: -1px; }
.swatch.orange { color: var(--vscode-charts-orange); } .swatch.red { color: var(--vscode-charts-red); } .swatch.blue { color: var(--vscode-charts-blue); }
.swatch.purple { color: var(--vscode-charts-purple); } .swatch.green { color: var(--vscode-charts-green); } .swatch.grey { color: var(--vscode-disabledForeground); }
.swatch.alert { color: var(--vscode-errorForeground); } .swatch.caution { color: var(--vscode-list-warningForeground); }
table { border-collapse: collapse; width: 100%; }
th, td { text-align: left; vertical-align: top; padding: 8px 16px 8px 0; border-bottom: 1px solid var(--line); }
th { font-weight: 600; color: var(--soft); }
tr[data-path] { cursor: pointer; }
td textarea { min-width: 220px; min-height: 0; } td .bar { flex-wrap: nowrap; } td .bar button { flex: none; }
.rows { list-style: none; margin: 0 0 12px; padding: 0; }
.rows > li { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: center; justify-content: space-between; min-height: 36px; margin: 0; padding: 4px 0; max-width: none; border-bottom: 1px solid var(--line); }
th .sort { padding: 0; min-height: 0; border: 0; background: none; color: inherit; font-weight: 600; text-align: left; } th .sort:hover { color: var(--text); text-decoration: underline; }
/* Code in a table wraps, so that a long line does not make the table wider than the page. */
td pre { white-space: pre-wrap; overflow-wrap: anywhere; }
/* The keyword of a search, in the colour that VS Code uses for a find. */
mark { color: inherit; background: var(--vscode-editor-findMatchHighlightBackground); outline: 1px solid var(--vscode-editor-findMatchHighlightBorder, transparent); }
tbody tr:last-child td, .rows > li:last-child { border-bottom: 0; }
pre.file { margin: 0; max-height: 420px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.rows details { flex-basis: 100%; } .rows details pre { margin: 8px 0; white-space: pre-wrap; }

/* Things inside things. A row without any below it starts where the text of the others does. */
.tree { list-style: none; margin: 0; padding-left: 0; } .tree .tree { padding-left: 20px; } .tree li { max-width: none; } .tree .leaf { padding-left: 16px; }

/* The band at the top of every page: where you are. */
.band { color: var(--band-text); background: var(--band); padding: 16px 24px; }
.band.prod { background: var(--band-prod); }
.band > div { max-width: 872px; display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: center; justify-content: space-between; }
.band:has(+ main.wide) > div { max-width: none; }
.band p { margin: 2px 0 0; } .band :focus-visible { outline-color: var(--band-text); }
.band select { width: auto; max-width: 100%; }
.band a { color: inherit; text-decoration: underline; }
.vscode-high-contrast .band, .vscode-high-contrast-light .band { color: var(--text); background: var(--back); border-bottom: 2px solid var(--vscode-contrastBorder); }
.vscode-high-contrast .band.prod, .vscode-high-contrast-light .band.prod { border-bottom: 6px double var(--error); }
.vscode-high-contrast .band :focus-visible, .vscode-high-contrast-light .band :focus-visible { outline-color: var(--focus); }

/* Setup steps, drawn as a track because their order matters. */
.steps { list-style: none; margin: 0; padding: 0; }
.steps li { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; gap: 0 12px; align-items: start; margin: 0; padding-bottom: 20px; max-width: none; position: relative; }
.steps li:not(:last-child)::before { content: ""; position: absolute; left: 11px; top: 24px; bottom: 0; width: 2px; background: var(--line); }
.steps .done:not(:last-child)::before { background: var(--ok); }
.steps strong { display: block; line-height: 24px; }
.dot { width: 24px; height: 24px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; font-weight: 600; border: 2px solid var(--line); }
.done .dot { color: var(--back); background: var(--ok); border-color: var(--ok); } .now .dot { border-color: var(--focus); }

/* The Script panel: tabs that wrap onto a second line, so that all of them stay visible. */
.stay { position: sticky; top: 0; z-index: 1; background: var(--back); margin-top: -12px; padding-top: 12px; } .stay > .bar:last-child { padding-bottom: 12px; } .stay details[open] { max-height: 40vh; overflow-y: auto; }
.tabs { display: flex; flex-wrap: wrap; gap: 0 4px; margin: 16px 0; border-bottom: 1px solid var(--line); }
.tabs.top { margin-top: 0; }
.tabs button { color: var(--soft); background: none; border: 0; border-bottom: 2px solid transparent; border-radius: 0; padding: 8px 12px; }
.tabs button:hover { color: var(--text); } .tabs [aria-selected="true"] { color: var(--text); font-weight: 600; border-bottom-color: var(--focus); }
.tabs .new { display: none; color: var(--link); } .tabs .ready .new { display: inline; }
.hidden-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
.more { margin-top: 8px; } .more .bar { margin-top: 8px; }
/* A panel that the user opens when it is needed. */
.fold { margin: 12px 0; } .fold[open] > summary { margin-bottom: 12px; } .fold .bar { margin-top: 12px; }
.bar > .fold { margin: 0; } .bar > .fold[open] { flex: 1 0 100%; }
.pick { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 16px; } .pick select { width: auto; max-width: 100%; margin-left: 8px; }
.options li > span { flex: 1 1 200px; }

/* Stored versions of a script. The date comes first and stands out. */
.versions .when { flex: 0 0 auto; font-size: 1.15em; } .versions li > span:not(.when) { flex: 1 1 180px; }
.versions .opened { flex-basis: 100%; }
button[aria-pressed="true"] { border-color: var(--focus); font-weight: 600; }
.diff { max-height: 480px; overflow: auto; margin-top: 8px; } .diff table { width: 100%; }
.diff td { border: 0; padding: 0 8px; vertical-align: top; } .diff td:not(:last-child) { width: 1%; color: var(--soft); text-align: right; user-select: none; }
.diff td code { white-space: pre-wrap; overflow-wrap: anywhere; } .diff .gap td { text-align: center; color: var(--soft); }
.diff .added { background: var(--vscode-diffEditor-insertedTextBackground); } .diff .removed { background: var(--vscode-diffEditor-removedTextBackground); }

/* A developer document inside a page. */
.doc { margin-top: 16px; line-height: 1.6; } .doc h1 { font-size: 1.4em; margin: 0 0 12px; } .doc h2 { font-size: 1.2em; margin: 28px 0 8px; } .doc h3 { font-size: 1.05em; margin: 20px 0 8px; }
.doc pre { white-space: pre-wrap; overflow-wrap: anywhere; } .doc img { display: none; }

/* Review findings */
.finds { list-style: none; margin: 0; padding: 0; }
.finds li { display: grid; grid-template-columns: 72px minmax(0, 1fr) auto; gap: 4px 16px; margin: 0; padding: 14px 0; max-width: none; border-top: 1px solid var(--line); }
.finds p { margin: 2px 0 0; }
.severity { font-weight: 600; color: var(--soft); } .severity.high { color: var(--error); } .severity.medium { color: var(--warning); }

/* The guides: contents on the left, a page of text on the right. */
.guide { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 32px; align-items: start; }
.guide > nav { position: sticky; top: 16px; max-height: calc(100vh - 32px); overflow-y: auto; }
.guide nav details { margin: 8px 0; } .guide nav h3 { font-size: 12px; color: var(--soft); margin: 12px 0 4px; }
.guide nav ul { list-style: none; padding-left: 12px; } .guide nav input { margin: 8px 0; }
.guide article { max-width: 860px; font-size: 1.05em; line-height: 1.6; }
.guide article h2 { font-size: 1.3em; margin: 32px 0 12px; } .guide article h3 { font-size: 1.1em; margin: 24px 0 8px; }
.guide article .part h2 { margin-top: 0; }
.guide article li > p { margin-bottom: 8px; }
.guide article :not(pre) > code { background: var(--raised); border-radius: 3px; padding: 1px 4px; }
.guide article blockquote { background: var(--raised); border-left: 3px solid var(--focus); margin: 0 0 16px; padding: 8px 16px; } .guide blockquote > :last-child { margin-bottom: 0; }
.guide img { display: block; max-width: 100%; height: auto; margin: 12px 0 20px; border: 1px solid var(--line); border-radius: var(--radius); }

@media (max-width: 800px) {
  .guide { grid-template-columns: minmax(0, 1fr); gap: 16px; } .guide > nav { position: static; max-height: none; }
}
@media (max-width: 600px) {
  main, .band { padding-left: 16px; padding-right: 16px; }
  .numbers > div { display: block; }
  .facts { grid-template-columns: 1fr; gap: 0; } .facts dd { margin-bottom: 8px; }
  .finds li { grid-template-columns: minmax(0, 1fr) auto; } .severity { grid-column: 1 / -1; }
}
`;
