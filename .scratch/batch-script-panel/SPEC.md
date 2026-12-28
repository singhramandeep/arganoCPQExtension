# Script panel: every option of a script, in tabs

Branch `batch/script-panel`. One release, 0.1.123, after the guides (0.1.122). Build only when the guides are on `main`: they change this panel, its pages and the guide texts. All decisions are the user's (2026-12-28).

## Facts
- The Metadata panel has 6 of about 25 script options: Generate / Update Metadata, Revert to Last Fetched, Get Latest from CPQ, the CPQ link, Leave Out of Checks, Include in Checks.
- `src/client/metadata-panel.ts` holds one panel that follows the active editor; `script-review-panel.ts` opens one panel per script; the developer document opens with VS Code's Markdown preview.
- Stored versions (`script-versions.ts`): the last Fetched version (one per script), the user's versions that something replaced (30 days), CPQ's versions that a Save or Deploy replaced (90 days). There is no history of fetches, and none is added: the user wants the versions that are already kept.

## Rules for every ticket
- Every option runs the command that the menus run. The panel holds no logic of its own, and no check, question or warning before Save, Deploy, Revert or Restore is skipped.
- Whether an option applies, and the reason when it does not, is decided in one pure module, for every tab.
- Old versions, reviews and documents are customer code: only in the page and in the storage they have now, never in a log or an AI tool.
- Follow `docs/UI-GUIDE.md`; CSS only in `theme.ts`.

## Tickets
1. **Name and frame.** Metadata panel becomes **Script panel** (command **Open Script Panel**, same command ID). Always visible above the tabs: script name, status, CPQ link, **Validate**, **Save**, **Deploy**, and **More** (Copy Variable Name, Reveal in File Explorer, Export as Zip). Tabs: Metadata, CPQ, Code, Review, Document, Versions. They wrap onto a second line; arrow keys move between them. The same tab stays open when another script becomes active. Text that is being typed survives a change of tab.
2. **Which options apply.** An option that does not apply is grey, stays in its place and shows a short reason ("No unused variables").
3. **CPQ tab.** Validate, Pre-Publish Check, Save, Deploy, Get Latest, Open on CPQ Server, Move to CPQ Library. The last result of Validate and Pre-Publish Check with its time; a click on an error goes to its line. The Problems list stays.
4. **Code tab.** Convert to stringbuilder (one, all), Comment All print Statements, Comment Out Unused Variables, Regenerate Code, Select All Occurrences, Mark Variable as Verified, Leave Out of / Include in Checks. Options that need the cursor use its last position in the script and name the variable; grey without one.
5. **Review tab.** Review Script and its result, with everything the review page has now. The separate review panel goes away. Each script keeps its own review.
6. **Document tab.** The developer document as a formatted page with its date, **Open in VS Code Tab**, **Open Preview**, **Create Again**. Without one: **Create Developer Document**. It says so when the script changed after the document was made.
7. **Versions tab.** One list, newest first, the current file at the top. Each row: the date and time, prominent and first; where it came from (**Last fetched from CPQ**, **CPQ before your Save**, **Your version**); lines; the difference from the current file (`+12 -3`). Open conflicts above it with **Resolve**.
   - A row opens below itself: **Changes** (only the lines that differ, in colour, with a few lines around them) or **Full Script**. **Compare Side by Side**, **Open Read-Only**, **Copy Code**, **Restore**.
   - Restore asks, keeps the current version first, and changes only this computer; the Meta file too when it was stored.
   - Tick two rows and **Compare Selected**.
   - The menu commands **Restore My Version** and **Restore CPQ's Earlier Version** open this tab in place of a list to pick from. The list to pick a deleted script's version stays, because such a script has no panel.
8. **All Code and Open Workspace.** Details (today's Script details), Code and Review. No CPQ, Document or Versions tab, and no Validate, Save or Deploy at the top. In All Code, options that change code are grey. The comparison with CPQ stays in Details.
9. **When something is ready.** A review or document that ends while another tab or script is shown puts a dot on its tab, and the VS Code message has **Show**. The panel changes tab by itself only when it was started from the panel and the same script is still shown.

Comparisons side by side stay outside the panel. The right-click menus stay as they are.

## Proof
- Unit tests: which options apply and why, the rows and differences of versions, tab and message handling, every option runs its command, a test that each script option of the menus is in the panel or on a list with the reason.
- VS Code checks: tabs and the way back, a review in its tab, a version previewed and restored, typing kept across tabs.

## By hand
- Look in a light and a dark theme, and with a narrow panel.
- A real review and document with a language model.
- Validate, Save and Deploy from the top on a test site.
