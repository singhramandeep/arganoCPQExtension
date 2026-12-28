# Write a script with AI

You need an AI assistant in VS Code, such as GitHub Copilot, or [Claude Code](claude-code.md). The extension gives it the BML rules and the names of your environment.

1. Open the chat (`Ctrl+Alt+I`) and choose the agent **BML Developer**.
2. Describe what the script must do: the process, what goes in, what comes out, and the special cases.

   ```text
   Write a Commerce library for Quote (oraclecpqo) that spreads the lot price
   over the lines. Input: lotPrice_t. Change extendedPrice_l of every line in
   the same ratio. When the total of the lines is zero, stop with an error.
   ```

3. The assistant finds the attributes and tables, writes the script and its metadata, and checks them. Before it validates on CPQ, it asks you.
4. Read the script. Lines with `//VERIFY_VARIABLE` have a name that the assistant was not certain of: check it, then press `Ctrl+.` and choose **Mark variable as verified**.
5. [Validate, save and deploy](send-to-cpq.md) it yourself. The assistant never does the last two.

## A better answer

- Write a [User Description](../find-your-way/attributes-panel.md) for the attributes that matter. The assistant reads it.
- Name the library to change, or open it first.
- Say which values can be empty.

## Debug prints

New scripts get prints behind a switch that is off. For an existing script, ask: "add debug print statements to this script". See [Remove debug prints](remove-prints.md).

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
