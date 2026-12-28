# AI assistants

The extension gives AI assistants the BML rules, Oracle's functions, and the names of your environment. It is not an assistant itself: you need Copilot, Claude Code, Cursor or another one.

## What each assistant gets

| Assistant | What it gets | Setup |
| --- | --- | --- |
| Chat in VS Code | BML rules, the tools below, and the **BML Developer** agent | None |
| Claude Code | The same tools, a skill and a subagent | [Set up Claude Code](../how-to/claude-code.md) |
| Cursor, Antigravity | BML rules, in a file in your home folder | None. **BML: Sync AI Rules** writes it again. |

## Tools

Type a tool in the chat to be sure that it is used.

| Tool | What it does |
| --- | --- |
| `#bmlRules` | Reads the rules for BML code |
| `#bmlMetadata` | Finds the metadata of the environment |
| `#bmlAttribute` | Finds the attribute for a business term |
| `#bmlLibraries` | Finds an existing library with its parameters |
| `#bmlDataTable` | Shows the columns of a table |
| `#bmlFunction` | Looks up a built-in function |
| `#bmlDocs` | Searches the BML topics and these guides |
| `#bmlDiagnostics` | Reads the problems of a script |
| `#bmlValidate` | Validates on a test site, after asking you. Never saves or deploys. |
| `#bmlSettings` | Reads your AI settings |

## Ask about the extension

The assistant can also answer questions about the extension from these guides. Ask for example: "How do I resolve a conflict with CPQ?" It names the page it used.

## What an assistant writes

- The metadata with the script.
- Your request with the date in the header, a comment for every few lines, and debug prints behind a switch that is off. The [settings](settings.md#ai) change this.
- `//VERIFY_VARIABLE` on a line with a name it is not certain of.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
