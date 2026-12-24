# Developer documents take their code from the script and live outside `metadata/`

**BML: Create Developer Document** writes a Markdown explanation of one script. The user's rules are that the code is exact and that every line appears in exactly one segment. A model that returns the code can change or drop lines, so it returns only JSON: where each segment starts, and the explanations. The extension cuts the code at those lines and builds the links and the dependencies table itself (`src/shared/developer-document.ts`).

A document holds the full code of a customer script. It is saved in `<environment folder>/bml-developer-docs/<process>/<script>.md`, not in `metadata/`, because AI assistants search `metadata/**/*.md` for names. Also:

- The Claude Code hook blocks reads and searches of the folder, except the document of a script the user named or opened.
- The AI rule text says never to read it for names or patterns, and a test checks that sentence.
- The folders of unselected processes are offered for deletion with their code (ADR 0011).

The command uses the setting `argano.bml.ai.scriptReview`, because it sends the same files to the same kind of model as a **Script review**. The cost: a user cannot allow one and forbid the other.
