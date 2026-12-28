# Set up Claude Code

Claude Code can use the same BML tools as the chat of VS Code: it finds attributes, libraries and tables, knows the BML rules, and validates on a test site.

1. Install Claude Code, if you do not have it.
2. Run **BML: Set Up Claude Code**.
3. Start a **new** conversation in Claude Code.
4. Keep the folder open in VS Code, because the tools run there.

Then ask, for example: "Write a Util library that rounds a price to the next 0.05."

## Your customers' code stays closed

Claude Code may read only scripts that you name, open or ask it to change. It cannot look through other scripts for names or patterns. The setting `argano.bml.ai.claudeBlockCustomerCode` turns this off.

## What the setup writes

Only files in your home folder, none in the workspace: `~/.claude.json`, `~/.claude/skills/argano-bml/SKILL.md`, `~/.claude/agents/bml-developer.md`, a hook in `~/.claude/settings.json`, and the small program that the hook runs, in `~/.argano-bml/`.

## Cursor and Antigravity

They get the rules by themselves. When the assistant seems to use old rules after an upgrade, run **BML: Sync AI Rules**.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
