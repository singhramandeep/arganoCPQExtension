# AI and your code

## When code leaves your computer

| Feature | What is sent | Setting |
| --- | --- | --- |
| Review Script, Regenerate Code, Developer Document, description of a library | This script, its metadata and BML guidance | `argano.bml.ai.scriptReview` |
| Library summaries, in Step 1, Step 8 and **Get Latest from CPQ** | Up to 6,000 characters of each changed library | `argano.bml.ai.librarySummaries` |
| Chat with an assistant | What the assistant reads. That is up to the assistant. | The settings of the assistant |

Nothing else sends code to a model.

## Ask, always or never

Both settings have three values:

- `ask`: each time you choose a model, or send nothing. This is the default.
- `always`: the model you chose last is used.
- `never`: nothing is sent.

Only your own settings count, so a folder that you open cannot turn them on.

## What assistants may not read

The extension tells every assistant not to read existing scripts for names or patterns, because they are customer code. It gives them the names in another way.

For Claude Code this is enforced: a hook blocks reading of scripts that you did not name, saved reviews, developer documents and stored versions. For other assistants it is an instruction, which a model can fail to follow.

Files that you copy elsewhere, such as an exported zip, are not protected.
