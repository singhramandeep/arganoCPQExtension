# Spec: safe updates from and to CPQ

Status: design confirmed by the user on 2026-12-27. Version 1 is in 0.1.116, the check before Save and Deploy in 0.1.117. Terms are in `GLOSSARY.md`, the main decision is in ADR 0014. Q numbers are the questions of the design session.

**Goal:** neither the user's changes nor a colleague's changes on CPQ are replaced without a decision for that script. Where this cannot be guaranteed, the replaced version can be restored.

## Tests on a non-production site, before version 2

1. **Saved but not deployed.** Passed on 2026-12-28 on a non-production site: Download Code brought a saved, not deployed change of a Util and of a Commerce library. The check can see saved work of a colleague.
2. **One Commerce library.** Answered on 2026-12-28 on a non-production site: yes, for 236 of 236 scripts, but the list takes 25 seconds and the download 15, so the check uses the download. Question: does `GET /bml/scripts` (used by Get All Code) return the current code of one Commerce library, with a `dateModified` that changes at each save? If so, use it in place of the full download.
3. **One Util library.** Answered on the same site: the code was the same for 20 of 20, `libraryFunctions` for only 13 of 20, and `lastModified` in the list of libraries changes at each save. So the answer can prove "the same", and any difference is judged with the full download. Question: does `GET /bml/library/functions/{namespace.variableName}` return the same code as the download, and enough to notice a change of the Meta file (TODO #37)? If not, a Util check uses the full download.

## Version 1: safety

- **Fetched version (Q1).** Each download, Get Latest and accepted Save or Deploy stores the script and its Meta file. It is customer code: hidden from the Explorer, search, checks and AI tools, with the same protection as saved reviews.
- **Download (Q2).** Per script:

  | Local changed | CPQ changed | Result |
  | --- | --- | --- |
  | no | no | nothing |
  | no | yes | updated |
  | yes | no | local kept |
  | yes | yes | Conflict; same text on both sides is not one |

  "Changed" counts the code and the Meta file, and ignores line endings. Unsaved editor text counts as a local change. This replaces the "Overwrite" question, also in Get Latest.
- **Conflict.** Stays until resolved, also after a restart. Until then the fetched version does not move, and CPQ's version is kept beside it. If CPQ changes again, the Conflict is shown again with the new version.
- **Resolve.** **Use CPQ's** or **Keep Mine**. Keep Mine works only after the comparison was opened (Q30). It accepts exactly the CPQ version that was shown.
- **Deleted on CPQ (Q8).** Listed with **Keep** and **Delete**. Never deleted automatically.
- **New script with a name that CPQ already has.** A Conflict.
- **Revert to Last Fetched (Q6, Q10).** On changed downloaded scripts, in the Explorer and the Metadata panel, for several scripts at once. Restores code and Meta file, asks once, does not call CPQ. **Revert All Changes** on a folder shows a list to tick. **Compare with Last Fetched** opens the comparison.
- **Delete Modifications (Q7, Q10).** On a copy in the Open Workspace: moves the copy and its saved CPQ version to the Recycle Bin and leaves All Code alone. Asks only when the copy was edited. A script without a CPQ version gets **Delete**. Reset stays. Get All Code compares the copies and never changes them (Q20).
- **Where it is stored.** Fetched versions, conflicts and backups are in VS Code's storage for the workspace (`bml-versions/`), so no search, git or AI index sees them. The Claude hook denies reading them.
- **Save and Deploy stop on an open conflict (Q16).** Moved here from version 2, because without it a blocked download could be followed by a Save over CPQ's change.
- **Backup (Q9).** The user's version is stored for 30 days before a revert, a delete or Use CPQ's replaces it. A download never replaces it. **Restore My Version** brings it back.
- **First run (Q17).** Without a fetched version, a script whose fingerprint equals the last download is unchanged. Any other script that differs from CPQ is a Conflict.
- **Run All Steps (Q25).** Drops the question about unsaved changes, continues when there are Conflicts and shows them at the end. The question about folders stays. This replaces the decision of 2026-12-27 for unsaved changes.

## Version 2: review, merge and the check

- **Review Changes from CPQ (Q13).** Conflicts, Deleted on CPQ, then updated and kept (collapsed). Opens when something needs a decision; otherwise a message links to it. Conflicts are marked in the Explorer.
- **Merge (Q14).** Changes in different places are combined; the user decides on the same lines. VS Code's merge editor if it opens reliably, otherwise conflict markers. The Meta file is merged by field. A merged script is a Modified script.
- **Check before Save and Deploy (Q5, Q15, Q27).** Always runs, without a question. A setting turns it off for non-production only. It is the last thing before the upload, and exactly the compared text is sent. Util: one library if test 3 passes. Commerce: one script if test 2 passes, otherwise the full download.
  - CPQ unchanged: continue. Changed: stop, with **Compare** and **Resolve**.
  - Check failed: say so, and continue only after a warning. Never skip silently.
  - A full download also updates the other scripts by the rules above and the fetch times (Q21). Conflicts in other scripts do not stop the upload.
- **Open Conflict (Q16).** Save and Deploy are blocked, with **Resolve Conflict**.
- **CPQ's version kept (Q28).** Stored for 90 days before each Save or Deploy, with **Restore CPQ's Earlier Version**. It changes the local script only; the user saves it to CPQ.
- **After an accepted Save or Deploy (Q22).** The sent version becomes the fetched version.
- **Read back (Q29).** Util libraries, if test 3 passes: warn when CPQ does not have what was sent.
- **No answer from CPQ.** After a timeout the script is "not certain", and the next Save compares with the sent version as well as the fetched one.
- **Check for Updates (Q18).** Shows what changed on CPQ without changing a script.

## Version 3: reminders

- **Age (Q11).** "fetched 2 days ago", with the exact time on hover, on Commerce Libraries, Util Libraries, All Code, the attribute folders and Data Tables. A script shows its own time on hover and in the Metadata panel. Older than the setting: warning colour. Unknown: "date not known". Setup steps show the same time.
- **Settings (Q12, Q23).** Days per environment, 0 = off: libraries 2, All Code 2, attributes 7, data tables 7. Only for what was fetched before.
- **Reminder (Q3, Q4).** Reads local dates only and never calls CPQ. One message for everything that is old, with **Update**, **Snooze** and **Turn Off**. It says that changed files will not be lost.
- **Snooze (Q24).** 1, 2, 5 or a custom number of days, for the items in that message and that environment. A fetch ends it. A setting holds the choices.

## Known limits

- A library that is deleted and then made again with the same name outside VS Code (a terminal, git) is taken for a change of the old one.
- Conflicts belong to the path and the VS Code workspace: after the environment folder is renamed, or opened through another workspace file, a script is blocked again only after the next download.
- After two Saves without an answer from CPQ, the second one sent without a check, the text of the first can still be shown as somebody's change.
- The read back compares only the code. A different Meta file is found by the next check.
- A change made on CPQ between the check and the upload can be lost; the stored CPQ version is the way back only if the check saw it.
- People who use CPQ's own editor or an older version of the extension are not checked.

## Proof

Unit tests for every row of the tables, resolve, first run and "not certain". E2e against the fake CPQ server, one each: a colleague's change stops Save; **a second Save after a stopped one is stopped too**; a change during the prompts is found; a download keeps local changes; a failed check does not send. By hand: tests 1-3 and how the pages look.
