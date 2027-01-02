# UI guide

How the extension's pages look, so a new page fits the others. `test/client/webview-theme.test.ts` fails when a page adds its own style.

## Rules

1. **CSS and colours live only in `src/client/webviews/theme.ts`.** A page has no `<style>`, no `style="…"`, no `.style` in its script and no colour of its own.
2. **Build every page with `page()` from `src/client/webviews/html.ts`.** It draws the band, sets the security policy and adds the theme.
3. **Colours come from the user's VS Code theme.** The only fixed ones are the band: blue `#0467bd`, and red `#a1260d` for production. High contrast themes use their own colours there too.
4. **Pass `place` to the band when a page belongs to an environment** (`service.placeOf(path)`), so production is always red.
5. **One `primary` button in a section**: the thing most people do next. Other buttons are plain. `danger` is only for deleting, in a last section named **Remove**.
6. **Saved settings are plain text.** Show fields only while the user edits them. A form that saves each change at once (Metadata) keeps its fields and says so.
7. **Problems and main actions come first**, details after them.
8. **Nothing needs a mouse.** Put extra detail in `<details>`, not in a hover popup, and say in visible text why a button is off. Every field has a label or an `aria-label`.
9. **To hide something, set `hidden`.**

## Pieces

From `html.ts`:

| Piece | Use it for |
|---|---|
| `page({ band, body, script, … })` | The whole page. `wide: true` uses the whole window, for a table with many columns. `help: HELP.<page>` (`src/shared/guides.ts`) puts a **Help** link in the band; every page has one, except the guides themselves and the Welcome page (`null`). `hasImages: true` allows pictures of the extension |
| `lead(text, actions)` | First line: what the page is about, and its main buttons |
| `part(title, body, actions)` | A section |
| `note(body, "ok" \| "warning" \| "error")` | A message that needs attention; put what matters in `<strong>` |
| `facts(rows)` | Label and value pairs |
| `table(columns, rows)` | A table that scrolls sideways when narrow. A row with `data-path` opens that file: it gets a hand pointer, and needs a link in it for the keyboard |
| `bullets(items)` | A list of plain text |
| `colourDot(themeColor)` | The same dot without the name, for a text that already says it, such as a status |
| `swatch(themeColor)` | A dot in a VS Code theme colour, with the name of the colour beside it |

Classes from `theme.ts`: `fold` (a closed panel that the user opens when it is needed), `pick` (a small row to choose something at the top of a page), `stay` (stays in view while the page scrolls), `tabs` (tab buttons; `ready` on one shows its dot, `top` without room above), `diff` (lines of code with what changed), `doc` (a Markdown document inside a page), `fields`, `group` and `field` (form; `group` is one of several alike), `add` (one field with a button), `choices` and `choice` (tick list), `rows` (list with an action on the right), `tight` on `fields` (narrow columns, for filters above a list) with `whole` (a line over all columns) and `within` (a part that is drawn again inside the columns), `close` on a `part` (less room above), `numbers` (a `dl` of numbers that set a filter, several groups in a line), `between` (lines between the filters and the table), `param` (name, type and button in a line), `steps` with `dot`, `done` and `now` (ordered track), `finds` with `severity` (review findings), `bar` (buttons in a line), `tag`, `soft`, `error`, `warning`, `tree` with `leaf` (things inside things, with `<details>`), `short` (a `textarea` as high as its rows), `sort` (a button in a table head that sorts the column). `<mark>` is for the keywords of a search.

If a piece is missing, add it to `html.ts` or `theme.ts` with a general name, and list it here.

## Words

- Sentence case. A button says what it does: **Save connection**, not **Submit**.
- An error says what went wrong and what to do next.
- Plain text goes through `escapeHtml`. Parameters that take HTML say so in `html.ts`.

## Check a change

Look at the page in a dark, a light and a high contrast theme, in a narrow panel, and with a production environment. Then take the guide's pictures again (see `DEVELOPMENT.md`).
