# Access and activity

Your administrator can decide what each person does with the extension, and sees how it is used. Everything is allowed until they set a rule. You can protect a site yourself with its [mode](environments.md#mode).

This works only in a version that has an access service. Without one, the Command Palette has no **BML: Show My Access**, everything is allowed and nothing is recorded.

## My Access

Run **BML: Show My Access**, or open it from the `...` menu of the CPQ Explorer. It shows:

- messages from your administrator
- your access to each environment: **Read and write**, **Read-only** or **No access**
- which features you can use, and why not
- your AI use and its limits
- the name, email and computers that are known about you, with a button to change your name and email
- your own activity of the last 30 days

The page also works without a connection. It then says how old your access is, and leaves out the activity.

## When something is refused

The message names the reason. Nothing was sent to CPQ or to an AI model.

| Reason | What to do |
| --- | --- |
| No access, read-only, or not allowed for you | Ask your administrator |
| Switched off by the administrator | Read the reason in the message |
| Please update | Install the [newest version](../getting-started/upgrade.md) |
| Your AI limit is reached | Wait until the next day or month in India time (IST), or ask your administrator |
| Changes on production have stopped | Connect to the network. The access service could not be reached for 24 hours |

Local work always goes on: you can open, edit and save every script on your computer.

These rules prevent mistakes. Only the rights of your CPQ user really forbid a change on a site.

## Messages

A message is a row at the top of the CPQ Explorer until you open it. An important one also shows a notification, once.

## What is recorded

| About | What |
| --- | --- |
| You | The name and work email that you enter, and your Windows user name |
| Your computer | Its name, IP address, system, editor and version of the extension, with earlier ones |
| Commands, buttons and AI tools | Which one, when, how long it took, the environment, the script name, and whether it was done, failed, cancelled or refused |
| Scripts | Lines added and deleted in each hour, and whether you typed them, AI wrote them, or they came as one large insert or a download; scripts created, edited and deleted |
| AI | The feature, the model and the number of generations |
| Time | The minutes in which you used the extension |

Never recorded: code, search texts, prompts, attribute values, file paths, passwords, and your CPQ user name. When you look at or change [CPQ users](users-and-groups.md), the action is recorded like any other, without the name, login or email of that user.

Details are kept for 90 days, and totals for each day for 2 years. Only the administrators of the access service see them, and you see your own on My Access.

The setting of VS Code that turns off telemetry does not change this. Without a connection, the activity waits on your computer for up to 7 days.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
