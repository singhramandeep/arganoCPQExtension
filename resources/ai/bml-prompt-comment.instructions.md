---
name: argano-bml-prompt-comment
description: Record the user's verbatim prompt with timestamps inside generated or edited .bml files.
applyTo: "**/*.bml"
---

# Record User Prompt in `.bml` Header Comments

Whenever you create a new `.bml` file or edit an existing `.bml` file:

- Record the user's **exact verbatim prompt** inside the top header comment block (`/* ... */`) under a `Prompt History:` section with a timestamp (`YYYY-MM-DD HH:MM`). If `authorName` is configured in `#bmlSettings`, also include `* Author: <authorName>` at the top of that comment block.
- If the file already has an Oracle CPQ auto-generated header comment at the very top, leave that auto-generated header intact and place or update the `Prompt History:` block immediately below it.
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
