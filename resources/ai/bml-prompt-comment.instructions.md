---
name: argano-bml-prompt-comment
description: Record the user's verbatim prompt with timestamps inside generated or edited .bml files.
applyTo: "**/*.bml"
---

# Record User Prompt in `.bml` Header Comments

Whenever you create a new `.bml` file or edit an existing `.bml` file:

- Record the user's **exact verbatim prompt** in its own comment block (`/* ... */`) under a `Prompt History:` line, with a timestamp (`YYYY-MM-DD HH:MM`).
- Place this block directly below the library header (`Library:`, `Author:`, `Log:`) and below an Oracle CPQ auto-generated header, when the file has them. Leave both as they are. The `Log:` lines say what changed; this block holds the prompts.
- On follow-up edits to the same `.bml` file, **keep all previous prompts** and append the new prompt with its timestamp:
  ```bml
  /*
   * Prompt History:
   *   [2026-12-08 17:45] <initial verbatim user prompt>
   *   [2026-12-08 18:10] <follow-up verbatim user prompt>
   */
  ```
- Escape any literal `*/` inside the prompt text (for example as `* /`) so it cannot close the comment block early.
- **Never save pasted passwords, tokens, or secrets** — replace any credential in the prompt text with `[REDACTED]`.
