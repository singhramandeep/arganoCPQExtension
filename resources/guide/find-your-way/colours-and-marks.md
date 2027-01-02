# Colours and marks

The first button in the title of the CPQ Explorer, **Show Legend**, opens this legend in the extension.

![Legend](../images/legend.webp)

## Scripts

The CPQ Explorer says the status in words. The File Explorer and the tabs of the editor show the mark.

| New script | Changed script | Colour | Meaning |
| --- | --- | --- | --- |
| `N` | `M` | Orange | Not validated |
| `N!` | `M!` | Red | Validate, Save or Deploy failed |
| `NV` | `MV` | Blue | Validated, not saved to CPQ |
| `NS` | `MS` | Purple | Saved to CPQ, not deployed |
| `✓` | `✓` | Green | The same as CPQ, or deployed from here |
| `?` | `?` | Grey | Not known: run Step 1: Download Code |

In the File Explorer, Git can show its own `M` beside these. [Script status](../user-guide/script-status.md) has the details.

## Indexes of data tables

| Colour | Meaning |
| --- | --- |
| Green | Used by a query |
| Red | Not used by any query |
| Grey | Not certain |
| Orange | Missing: queries filter on this column and it has no index |

A table with more than 5,000 records has a database icon.

## CPQ users

A user in grey is inactive and cannot log in.

## Pages

A blue band is a test site. A red band is production.

**All guides:** [Getting Started](../getting-started/requirements.md) · [Find Your Way Around](../find-your-way/window.md) · [How-to](../how-to/create-library.md) · [User Guide](../user-guide/environments.md)
