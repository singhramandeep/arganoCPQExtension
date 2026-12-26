# Only the selected commerce processes are used, and a download offers to delete the rest

CPQ's download always returns the code of every **Commerce process** on the site. An **Environment** often needs only one of them, and code or attributes of the others gave wrong usage counts, wrong libraries and wrong attribute names in generated BML.

Only a **Selected process** counts. `src/shared/selected-processes.ts` decides it from the environment's saved `commerceProcesses`, and the Explorer, the language server, Analyze Code, the library commands, the server commands and the AI tools all ask that module. An environment whose processes were never saved uses every process, so an update never hides code that nobody chose to leave out.

A download skips the files of unselected processes. If folders of such processes are already on disk (code, `metadata/<process>/`, or since ADR 0012 `bml-developer-docs/<process>/`), the download then names them in a warning and deletes them only when the user agrees. They go to the Recycle Bin, because they can hold undeployed changes and typed User Descriptions. This replaces the earlier rule that unticking a process never deletes files. We do not delete when a process is unticked: a tick is easy to change by mistake.

Processes are also never combined: usage counts, `common-variables.md`, the Explorer and AI lookups are per process. When a script belongs to no process and the environment has several, the AI tools ask for one instead of merging their attributes.

**Exception since 0.1.107:** **All Code** holds the code of the whole **Environment**, also of processes that are not selected, because it is there to read everything a site has. **BML Search** (since 0.1.108) covers the whole **Environment** for the same reason. Since 0.1.109 the usage counts include the rules of All Code and the **Open Workspace**, but only those of a **Selected process**, and never add two processes together. No library lookup, AI tool or server command uses these files.

**Changed in 0.1.110:** All Code still downloads and keeps the scripts of every process, but the Explorer and BML Search hide those of a process that is not selected, and say how many. A process whose variable name is not known is shown. Copies in the Open Workspace are always shown, so that the user never loses sight of their own work.
